import type { AgentCard, StreamResponse } from '@a2a-js/sdk';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createApp } from '../../src/app.ts';
import { AgentAsker } from '../../src/clients/agent-asker.client.ts';
import type { ReadAgentCard } from '../../src/clients/agent-card.client.ts';
import { AgentDao } from '../../src/daos/agent.dao.ts';
import { McpGateway } from '../../src/gateways/mcp.gateway.ts';
import { fakeAgents } from './fake-a2a.ts';
import { listen } from './test-server.ts';

export interface TestAppOptions {
  /** The cards of the agents that can be registered, by URL; change one to change what the next read sees. */
  cards?: Record<string, AgentCard>;
  /** What the A2A agents stream back to each message, in order across agents. */
  script?: StreamResponse[][];
  cardMaxAgeMs?: number;
  now?: () => number;
}

export type TestApp = Awaited<ReturnType<typeof serveTestApp>>;

/** The real app on an ephemeral port, with fake A2A agents behind the cards in `cards`. */
export async function serveTestApp({ cards = {}, script = [], cardMaxAgeMs, now }: TestAppOptions = {}) {
  const server = await listen();
  const agents = fakeAgents(script);
  // The store's clock is the gateway's, so a card's age reads the same to both.
  const dao = new AgentDao(now === undefined ? {} : { now: () => new Date(now()) });
  const readCard: ReadAgentCard = (url) => {
    const card = cards[url];
    return card === undefined ? Promise.reject(new Error(`unreachable: ${url}`)) : Promise.resolve(card);
  };
  const gateway = new McpGateway({ agents: dao, asker: new AgentAsker(agents.connect), readCard, cardMaxAgeMs, now });
  server.serve(createApp({ agents: dao, readCard, gateway }));
  const { baseUrl } = server;

  return {
    baseUrl,
    cards,
    agents,
    /** Registers the agent at `url` through the API, and answers what the API answered. */
    register: async (url: string) => {
      const response = await fetch(`${baseUrl}/agents`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url })
      });
      return { status: response.status, body: (await response.json()) as Record<string, unknown> };
    },
    /** An MCP client of the gateway, sending `headers` with every request, as a runner's SDK does. */
    mcpClient: async (headers: Record<string, string> = {}) => {
      const client = new Client({ name: 'test', version: '0.0.0' });
      await client.connect(new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), { requestInit: { headers } }));
      return client;
    },
    close: async () => {
      gateway.close();
      await server.close();
    }
  };
}

/** The text of an MCP tool result. */
export function textOf(result: unknown): string {
  return (result as { content: { text?: string }[] }).content.map(({ text }) => text ?? '').join('');
}
