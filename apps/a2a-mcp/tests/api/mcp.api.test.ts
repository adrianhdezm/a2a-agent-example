import { ToolListChangedNotificationSchema } from '@modelcontextprotocol/sdk/types.js';
import { afterEach, describe, expect, it } from 'vitest';
import { TaskState, artifact, card, contextId, status, task } from '../utils/fake-a2a.ts';
import { serveTestApp, textOf } from '../utils/test-app.ts';
import type { TestApp, TestAppOptions } from '../utils/test-app.ts';

const weatherUrl = 'http://weather/agents/weather/';
const tripUrl = 'http://trip/agents/trip-planner/';

let app: TestApp | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function serve(options: TestAppOptions = {}): Promise<TestApp> {
  app = await serveTestApp({
    cards: { [weatherUrl]: card('Weather Agent', 'Answers questions about the weather.'), [tripUrl]: card('Trip Planner') },
    ...options
  });
  return app;
}

const springfield = [
  [task('t1'), status('t1', TaskState.TASK_STATE_INPUT_REQUIRED, 'Which Springfield?')],
  [task('t1'), artifact('t1', 'Cold.'), status('t1', TaskState.TASK_STATE_COMPLETED)]
];

describe('MCP at /mcp', () => {
  it('offers no tools before any agent is registered', async () => {
    const { mcpClient } = await serve();
    const client = await mcpClient();

    const { tools } = await client.listTools();
    await client.close();

    expect(tools).toEqual([]);
  });

  it('offers one ask tool per registered agent, named and described from its card', async () => {
    const { register, mcpClient } = await serve();
    await register(weatherUrl);
    await register(tripUrl);
    const client = await mcpClient();

    const { tools } = await client.listTools();
    await client.close();

    expect(tools.map(({ name }) => name)).toEqual(['ask_weather_agent', 'ask_trip_planner']);
    expect(tools[0]?.description).toContain('Answers questions about the weather.');
    expect(tools[0]?.inputSchema).toMatchObject({ properties: { question: { type: 'string' } }, required: ['question'] });
  });

  it('adds a newly registered agent to an open session, and tells its client the tool list changed', async () => {
    const { register, mcpClient } = await serve();
    const client = await mcpClient();
    await client.listTools();
    const changed = new Promise<void>((resolve) => {
      client.setNotificationHandler(ToolListChangedNotificationSchema, () => {
        resolve();
      });
    });

    await register(weatherUrl);
    await changed;
    const { tools } = await client.listTools();
    await client.close();

    expect(tools.map(({ name }) => name)).toEqual(['ask_weather_agent']);
  });

  it('removes a deleted agent from an open session', async () => {
    const { baseUrl, register, mcpClient } = await serve();
    const { body } = await register(weatherUrl);
    await register(tripUrl);
    const client = await mcpClient();

    await fetch(`${baseUrl}/agents/${String(body.id)}`, { method: 'DELETE' });
    const { tools } = await client.listTools();
    await client.close();

    expect(tools.map(({ name }) => name)).toEqual(['ask_trip_planner']);
  });

  it('continues a conversation across MCP sessions that send the same context header', async () => {
    const { register, mcpClient, agents } = await serve({ script: springfield });
    await register(weatherUrl);

    const first = await mcpClient({ 'x-a2a-context-id': 'trip-1' });
    const asked = textOf(await first.callTool({ name: 'ask_weather_agent', arguments: { question: 'Springfield on Monday?' } }));
    await first.close();
    const second = await mcpClient({ 'x-a2a-context-id': 'trip-1' });
    const answered = textOf(await second.callTool({ name: 'ask_weather_agent', arguments: { question: 'Illinois' } }));
    await second.close();

    expect(asked).toMatch(/^Weather Agent asks: Which Springfield\?/);
    expect(answered).toBe('Cold.');
    expect(agents.sent[1]?.message).toMatchObject({ contextId, taskId: 't1' });
  });

  it('without the header, keeps one conversation per MCP session', async () => {
    const { register, mcpClient, agents } = await serve({
      script: [...springfield, [task('t2'), status('t2', TaskState.TASK_STATE_COMPLETED)]]
    });
    await register(weatherUrl);

    const client = await mcpClient();
    await client.callTool({ name: 'ask_weather_agent', arguments: { question: 'Springfield on Monday?' } });
    await client.callTool({ name: 'ask_weather_agent', arguments: { question: 'Illinois' } });
    await client.close();
    const other = await mcpClient();
    await other.callTool({ name: 'ask_weather_agent', arguments: { question: 'Lisbon?' } });
    await other.close();

    expect(agents.sent.map(({ message }) => [message?.contextId, message?.taskId])).toEqual([
      ['', ''],
      [contextId, 't1'],
      ['', '']
    ]);
  });

  it('reads an old card again when its tool is called, and keeps the tool name it was registered with', async () => {
    let now = 0;
    const { register, mcpClient, cards, agents } = await serve({
      script: [[task('t1'), artifact('t1', 'Sunny.'), status('t1', TaskState.TASK_STATE_COMPLETED)]],
      cardMaxAgeMs: 60_000,
      now: () => now
    });
    await register(weatherUrl);
    const client = await mcpClient();

    cards[weatherUrl] = card('Weather & Tides Agent', 'Answers questions about the weather and the tides.');
    now = 61_000;
    await client.callTool({ name: 'ask_weather_agent', arguments: { question: 'Lisbon?' } });
    const { tools } = await client.listTools();
    await client.close();

    expect(agents.connected.map(({ name }) => name)).toEqual(['Weather & Tides Agent']);
    expect(tools.map(({ name }) => name)).toEqual(['ask_weather_agent']);
    expect(tools[0]?.description).toContain('the weather and the tides');
  });

  it('answers a request in an unknown session with a 404', async () => {
    const { baseUrl } = await serve();

    const response = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-session-id': 'nope' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
    });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ status: 'error', message: 'MCP session not found: nope' });
  });
});
