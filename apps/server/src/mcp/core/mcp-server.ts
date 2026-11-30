import type { IncomingMessage, ServerResponse } from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';

// mcp/core's entry point: what an MCP server needs from core, and nothing else.
export type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

/**
 * The header a runner sends with every request to an MCP server: the A2A context its turn runs in, so a tool can keep
 * state per conversation. The agents' runners send the same name; the two parts share no code, so it is spelled twice.
 */
export const contextHeader = 'x-a2a-context-id';

/**
 * What one MCP server supplies to be served: the id it is served under (`/mcp/<id>`), and how it registers its tools on
 * a fresh `McpServer`, told the A2A context of the request.
 */
export interface McpServerDefinition {
  id: string;
  registerTools: (server: McpServer, contextId: string) => void;
}

/** An MCP server ready to serve: the path to mount it at, its URL for the agents, and its handler for one request. */
export interface ServedMcpServer {
  path: string;
  url: string;
  handler: (req: IncomingMessage, res: ServerResponse) => Promise<void>;
}

/** A tool's text as an MCP result. A tool reports a failure by throwing: the MCP SDK hands its message to the model. */
export function textResult(text: string) {
  return { content: [{ type: 'text' as const, text }] };
}

/**
 * An MCP server ready to serve under `baseUrl`, at `/mcp/<id>`. Stateless: every request gets an `McpServer` and a
 * transport of its own, closed with the response, and its tools are told the A2A context the request's header names.
 * The MCP SDK checks every call's input against the tool's schema before the tool runs.
 */
export function createMcpServer({ id, registerTools }: McpServerDefinition, baseUrl: string): ServedMcpServer {
  const path = `/mcp/${id}`;
  return {
    path,
    url: `${baseUrl.replace(/\/+$/, '')}${path}`,
    handler: async (req, res) => {
      const header = req.headers[contextHeader];
      const server = new McpServer({ name: id, version: '0.1.0' });
      registerTools(server, typeof header === 'string' ? header : '');
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on('close', () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res);
    }
  };
}
