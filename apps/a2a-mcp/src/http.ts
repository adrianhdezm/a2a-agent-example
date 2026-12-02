import { randomUUID } from 'node:crypto';
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import type { AgentAsker } from './ask-agent.ts';
import type { AgentStore, KnownAgent } from './agent-store.ts';
import { toolDescription } from './describe.ts';

/** Where the MCP endpoint is served. */
export const mcpPath = '/mcp';

/**
 * The header a caller sends with the A2A conversation its call belongs to, so follow-up questions continue the same
 * conversation with the asked agent. The server's runners send it; a client that does not gets one conversation per MCP
 * session instead.
 */
export const contextHeader = 'x-a2a-context-id';

// A session nobody used for this long is closed: clients normally close theirs, and this catches the ones that do not.
const idleMs = 30 * 60_000;

interface Session {
  transport: StreamableHTTPServerTransport;
  server: McpServer;
  lastUsed: number;
}

/** The caller conversation a call belongs to: the context header when it is sent, else the call's MCP session. */
function conversationOf(headers: Record<string, string | string[] | undefined> | undefined, sessionId: string | undefined): string {
  const header = headers?.[contextHeader];
  if (typeof header === 'string' && header !== '') {
    return `context:${header}`;
  }
  return `session:${sessionId ?? 'none'}`;
}

/** An MCP server with one `ask_<agent>` tool per agent the store can read a card for, as its cards are now. */
function askServer(agents: KnownAgent[], asker: AgentAsker): McpServer {
  const server = new McpServer({ name: 'a2a', version: '0.1.0' });
  for (const agent of agents) {
    server.registerTool(
      agent.toolName,
      {
        description: toolDescription(agent.card),
        inputSchema: { question: z.string().min(1).describe(`Your question for ${agent.card.name}`) }
      },
      async ({ question }, { signal, sessionId, requestInfo }) => {
        const conversation = conversationOf(requestInfo?.headers, sessionId);
        const answer = await asker.ask(agent, question, conversation, signal);
        return { content: [{ type: 'text' as const, text: answer }] };
      }
    );
  }
  return server;
}

function notFound(res: ServerResponse, message: string): void {
  res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ error: message }));
}

/**
 * The A2A agents in the store as MCP tools at `/mcp`, as a Node request listener; any other path is a 404. Each MCP
 * session gets a server of its own, with the tools of the agents as their cards read when the session starts.
 */
export function a2aMcpListener(store: AgentStore, asker: AgentAsker): RequestListener {
  const sessions = new Map<string, Session>();
  setInterval(() => {
    const now = Date.now();
    for (const [id, session] of sessions) {
      if (now - session.lastUsed > idleMs) {
        sessions.delete(id);
        void session.transport.close();
        void session.server.close();
      }
    }
  }, 60_000).unref();

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const header = req.headers['mcp-session-id'];
    const sessionId = typeof header === 'string' ? header : undefined;
    const existing = sessionId === undefined ? undefined : sessions.get(sessionId);
    if (existing !== undefined) {
      existing.lastUsed = Date.now();
      await existing.transport.handleRequest(req, res);
      return;
    }
    if (sessionId !== undefined) {
      notFound(res, `Session not found: ${sessionId}`);
      return;
    }
    // A request without a session starts one; the transport answers anything but an initialize request with an error.
    const agents = await store.agents();
    const server = askServer(agents, asker);
    const transport: StreamableHTTPServerTransport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      enableJsonResponse: true,
      onsessioninitialized: (id) => {
        sessions.set(id, { transport, server, lastUsed: Date.now() });
      },
      onsessionclosed: (id) => {
        sessions.delete(id);
        void server.close();
      }
    });
    await server.connect(transport);
    await transport.handleRequest(req, res);
  }

  return (req, res) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    if (path !== mcpPath) {
      notFound(res, `Not Found: ${path}`);
      return;
    }
    handle(req, res).catch((error: unknown) => {
      console.error('A2A MCP request failed', error);
      if (!res.headersSent) {
        res.writeHead(500).end();
      }
    });
  };
}
