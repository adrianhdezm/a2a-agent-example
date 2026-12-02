import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { RegisteredTool } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import createError from 'http-errors';
import { z } from 'zod';
import type { AgentCard } from '@a2a-js/sdk';
import type { AgentAsker } from '../clients/agent-asker.client.ts';
import type { ReadAgentCard } from '../clients/agent-card.client.ts';
import type { AgentDao } from '../daos/agent.dao.ts';
import { toolDescription } from '../helpers/tool-description.helper.ts';
import type { Agent } from '../models/agent.model.ts';

/**
 * The header a caller sends with the A2A conversation its call belongs to, so follow-up questions continue the same
 * conversation with the asked agent. The server's runners send it; a client that does not gets one conversation per MCP
 * session instead.
 */
export const contextHeader = 'x-a2a-context-id';

// A session nobody used for this long is closed: clients normally close theirs, and this catches the ones that do not.
const idleMs = 30 * 60_000;

/** One MCP client's session: its transport and server, and the tool of each registered agent, by agent id. */
interface Session {
  transport: StreamableHTTPServerTransport;
  server: McpServer;
  tools: Map<string, RegisteredTool>;
  lastUsed: number;
}

export interface McpGatewayOptions {
  agents: AgentDao;
  asker: AgentAsker;
  readCard: ReadAgentCard;
  /** How long a card read stays fresh before the next use reads it again. */
  cardMaxAgeMs?: number;
  now?: () => number;
}

/** The caller conversation a call belongs to: the context header when it is sent, else the call's MCP session. */
function conversationOf(headers: Record<string, string | string[] | undefined> | undefined, sessionId: string | undefined): string {
  const header = headers?.[contextHeader];
  if (typeof header === 'string' && header !== '') {
    return `context:${header}`;
  }
  return `session:${sessionId ?? 'none'}`;
}

/**
 * The registered agents as MCP tools: one `ask_<agent>` tool per agent, in every MCP session. A session starts with the
 * tools of the agents registered then; an agent registered or removed later is added to or removed from every open
 * session, whose client is told its tool list changed. Each agent's card is read again once it is `cardMaxAgeMs` old,
 * when a session starts or its tool is called, and a new description reaches every session.
 */
export class McpGateway {
  /** Every open session, from the request that starts it; an initialized one is also found by its id. */
  readonly #open = new Set<Session>();
  readonly #sessions = new Map<string, Session>();
  readonly #agents: AgentDao;
  readonly #asker: AgentAsker;
  readonly #readCard: ReadAgentCard;
  readonly #cardMaxAgeMs: number;
  readonly #now: () => number;
  readonly #sweep: NodeJS.Timeout;

  constructor({ agents, asker, readCard, cardMaxAgeMs = 60_000, now = Date.now }: McpGatewayOptions) {
    this.#agents = agents;
    this.#asker = asker;
    this.#readCard = readCard;
    this.#cardMaxAgeMs = cardMaxAgeMs;
    this.#now = now;
    this.#sweep = setInterval(() => {
      for (const [id, session] of this.#sessions) {
        if (Date.now() - session.lastUsed > idleMs) {
          this.#close(id, session);
        }
      }
    }, 60_000).unref();
  }

  /** Answers one request to the MCP endpoint, in its session, or starting one. */
  async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const header = req.headers['mcp-session-id'];
    const sessionId = typeof header === 'string' ? header : undefined;
    const existing = sessionId === undefined ? undefined : this.#sessions.get(sessionId);
    if (existing !== undefined) {
      existing.lastUsed = Date.now();
      await existing.transport.handleRequest(req, res);
      return;
    }
    if (sessionId !== undefined) {
      throw createError(404, `MCP session not found: ${sessionId}`, { expose: true });
    }
    // A request without a session starts one; the transport answers anything but an initialize request with an error.
    // The tools capability is declared up front so tools can be added after the session starts.
    const server = new McpServer({ name: 'a2a', version: '0.1.0' }, { capabilities: { tools: { listChanged: true } } });
    const transport: StreamableHTTPServerTransport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      enableJsonResponse: true,
      onsessioninitialized: (id) => {
        this.#sessions.set(id, session);
      },
      onsessionclosed: (id) => {
        this.#close(id, session);
      }
    });
    const session: Session = { transport, server, tools: new Map(), lastUsed: Date.now() };
    // Open before the agents are read, so an agent registered meanwhile is added to it too.
    this.#open.add(session);
    const agents = await this.#registered();
    for (const agent of agents) {
      this.#addTool(session, agent);
    }
    await server.connect(transport);
    await transport.handleRequest(req, res);
    if (transport.sessionId === undefined) {
      // Not an initialize request: no session started.
      this.#open.delete(session);
      void server.close();
    }
  }

  /** Adds a newly registered agent's tool to every open session. */
  addAgent(agent: Agent): void {
    for (const session of this.#open) {
      this.#addTool(session, agent);
    }
  }

  /** Removes a removed agent's tool from every open session, and forgets its conversations. */
  removeAgent(agentId: string): void {
    for (const session of this.#open) {
      session.tools.get(agentId)?.remove();
      session.tools.delete(agentId);
    }
    this.#asker.forget(agentId);
  }

  /** Closes every session and stops sweeping idle ones. */
  close(): void {
    clearInterval(this.#sweep);
    for (const session of this.#open) {
      this.#close(session.transport.sessionId, session);
    }
  }

  #addTool(session: Session, agent: Agent): void {
    if (session.tools.has(agent.id)) {
      return;
    }
    const tool = session.server.registerTool(
      agent.toolName,
      {
        description: toolDescription(agent.card),
        inputSchema: { question: z.string().min(1).describe(`Your question for ${agent.card.name}`) }
      },
      async ({ question }, { signal, sessionId, requestInfo }) => {
        const fresh = await this.#fresh(agent.id);
        const answer = await this.#asker.ask(fresh, question, conversationOf(requestInfo?.headers, sessionId), signal);
        return { content: [{ type: 'text' as const, text: answer }] };
      }
    );
    session.tools.set(agent.id, tool);
  }

  /** Every registered agent, its card read again where it is old. */
  async #registered(): Promise<Agent[]> {
    const ids: string[] = [];
    for (let page = 1, totalPages = 1; page <= totalPages; page += 1) {
      const found = await this.#agents.list({ filter: {}, sortField: 'registeredAt', sortDirection: 'ASC', page, pageSize: 100 });
      ids.push(...found.items.map(({ id }) => id));
      totalPages = found.totalPages;
    }
    const agents = await Promise.all(ids.map((id) => this.#fresh(id).catch(() => undefined)));
    return agents.filter((agent) => agent !== undefined);
  }

  /**
   * The agent as stored, with its card read again when it is old. A card that cannot be read keeps the last good read; a
   * card that reads differently is stored, and its new description reaches every open session.
   */
  async #fresh(agentId: string): Promise<Agent> {
    const agent = await this.#agents.get({ id: agentId });
    if (this.#now() - agent.cardReadAt.getTime() < this.#cardMaxAgeMs) {
      return agent;
    }
    let card: AgentCard;
    try {
      card = await this.#readCard(agent.url);
    } catch {
      return agent;
    }
    const updated = await this.#agents.update({ id: agentId, card });
    const description = toolDescription(card);
    if (description !== toolDescription(agent.card)) {
      for (const session of this.#open) {
        session.tools.get(agentId)?.update({ description });
      }
    }
    return updated;
  }

  #close(id: string | undefined, session: Session): void {
    this.#open.delete(session);
    if (id !== undefined) {
      this.#sessions.delete(id);
    }
    void session.transport.close();
    void session.server.close();
  }
}
