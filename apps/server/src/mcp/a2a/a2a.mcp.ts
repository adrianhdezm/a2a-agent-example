import { createMcpServer } from '../core/mcp-server.ts';
import type { ServedMcpServer } from '../core/mcp-server.ts';
import { askAgentTool } from './tools/ask-agent.tool.ts';
import type { AskableAgent, ConnectAgent } from './tools/ask-agent.tool.ts';

export type { AskableAgent } from './tools/ask-agent.tool.ts';

/** What the A2A MCP server needs from the server that runs it. */
export interface A2aMcpOptions {
  /** Where the server is reached, for the MCP server's URL. */
  baseUrl: string;
  /** The A2A agents it offers to ask, one `ask_<id>` tool each. */
  agents: AskableAgent[];
  /** The A2A SDK's client, unless a test hands in its own. */
  connect?: ConnectAgent;
}

/**
 * The A2A MCP server, ready to serve at `/mcp/a2a`: one `ask_<id>` tool per A2A agent it is given, which asks that
 * agent over A2A as any client would.
 */
export function a2aMcpServer({ baseUrl, agents, connect }: A2aMcpOptions): ServedMcpServer {
  const tools = agents.map((agent) => askAgentTool(agent, connect));
  return createMcpServer(
    {
      id: 'a2a',
      registerTools: (server, contextId) => {
        for (const tool of tools) {
          tool.register(server, contextId);
        }
      }
    },
    baseUrl
  );
}
