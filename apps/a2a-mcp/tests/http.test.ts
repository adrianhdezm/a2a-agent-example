import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, describe, expect, it } from 'vitest';
import { AgentAsker } from '../src/ask-agent.ts';
import { AgentStore } from '../src/agent-store.ts';
import { a2aMcpListener } from '../src/http.ts';
import { TaskState, artifact, card, contextId, fakeAgents, status, task } from './utils/fake-a2a.ts';
import type { StreamResponse } from '@a2a-js/sdk';

const cards = { 'http://weather/': card('Weather Agent', 'Answers questions about the weather.'), 'http://trip/': card('Trip Planner') };

let server: Server | undefined;

afterEach(async () => {
  server?.closeAllConnections();
  await new Promise((resolve) => server?.close(resolve));
});

/** The gateway on an ephemeral port, for the agents at `urls`, whose A2A replies are `script`. */
async function serveGateway(urls: string[], script: StreamResponse[][] = []) {
  const agents = fakeAgents(script);
  const store = new AgentStore(urls, {
    resolveCard: (url) => {
      const found = cards[url as keyof typeof cards] as (typeof cards)[keyof typeof cards] | undefined;
      return found === undefined ? Promise.reject(new Error('unreachable')) : Promise.resolve(found);
    }
  });
  server = await new Promise<Server>((resolve) => {
    const listening = createServer(a2aMcpListener(store, new AgentAsker(agents.connect))).listen(0, '127.0.0.1', () => {
      resolve(listening);
    });
  });
  return { baseUrl: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`, agents };
}

/** An MCP client of the gateway, sending `headers` with every request, as a runner's SDK does. */
async function mcpClient(baseUrl: string, headers: Record<string, string> = {}): Promise<Client> {
  const client = new Client({ name: 'test', version: '0.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), { requestInit: { headers } }));
  return client;
}

function textOf(result: unknown): string {
  return (result as { content: { text?: string }[] }).content.map(({ text }) => text ?? '').join('');
}

const springfield = [
  [task('t1'), status('t1', TaskState.TASK_STATE_INPUT_REQUIRED, 'Which Springfield?')],
  [task('t1'), artifact('t1', 'Cold.'), status('t1', TaskState.TASK_STATE_COMPLETED)]
];

describe('a2aMcpListener', () => {
  it('offers one ask tool per agent whose card it can read, named and described from the card', async () => {
    const { baseUrl } = await serveGateway(['http://weather/', 'http://down/', 'http://trip/']);
    const client = await mcpClient(baseUrl);

    const { tools } = await client.listTools();
    await client.close();

    expect(tools.map(({ name }) => name)).toEqual(['ask_weather_agent', 'ask_trip_planner']);
    expect(tools[0]?.description).toContain('Answers questions about the weather.');
    expect(tools[0]?.inputSchema).toMatchObject({ properties: { question: { type: 'string' } }, required: ['question'] });
  });

  it('continues a conversation across MCP sessions that send the same context header', async () => {
    const { baseUrl, agents } = await serveGateway(['http://weather/'], springfield);

    const first = await mcpClient(baseUrl, { 'x-a2a-context-id': 'trip-1' });
    const asked = textOf(await first.callTool({ name: 'ask_weather_agent', arguments: { question: 'Springfield on Monday?' } }));
    await first.close();
    const second = await mcpClient(baseUrl, { 'x-a2a-context-id': 'trip-1' });
    const answered = textOf(await second.callTool({ name: 'ask_weather_agent', arguments: { question: 'Illinois' } }));
    await second.close();

    expect(asked).toMatch(/^Weather Agent asks: Which Springfield\?/);
    expect(answered).toBe('Cold.');
    expect(agents.sent[1]?.message).toMatchObject({ contextId, taskId: 't1' });
  });

  it('without the header, keeps one conversation per MCP session', async () => {
    const { baseUrl, agents } = await serveGateway(
      ['http://weather/'],
      [...springfield, [task('t2'), status('t2', TaskState.TASK_STATE_COMPLETED)]]
    );

    const client = await mcpClient(baseUrl);
    await client.callTool({ name: 'ask_weather_agent', arguments: { question: 'Springfield on Monday?' } });
    await client.callTool({ name: 'ask_weather_agent', arguments: { question: 'Illinois' } });
    await client.close();
    const other = await mcpClient(baseUrl);
    await other.callTool({ name: 'ask_weather_agent', arguments: { question: 'Lisbon?' } });
    await other.close();

    expect(agents.sent.map(({ message }) => [message?.contextId, message?.taskId])).toEqual([
      ['', ''],
      [contextId, 't1'],
      ['', '']
    ]);
  });

  it('answers another path, or an unknown session, with a 404', async () => {
    const { baseUrl } = await serveGateway(['http://weather/']);

    const elsewhere = await fetch(`${baseUrl}/elsewhere`);
    const unknown = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-session-id': 'nope' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
    });

    expect(elsewhere.status).toBe(404);
    expect(unknown.status).toBe(404);
  });
});
