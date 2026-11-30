import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serveTestApp } from '../utils/test-app.ts';
import type { TestApp } from '../utils/test-app.ts';

/** An MCP client of `url`, sending `headers` with every request, as a runner's SDK does. */
async function mcpClient(url: string, headers: Record<string, string> = {}): Promise<Client> {
  const client = new Client({ name: 'api-test', version: '0.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } }));
  return client;
}

describe('POST /mcp/<id>', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await serveTestApp([[]]);
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves the weather tools at /mcp/weather, with the input schema the model reads', async () => {
    const client = await mcpClient(`${app.baseUrl}/mcp/weather`);

    const { tools } = await client.listTools();
    await client.close();

    expect(tools.map(({ name }) => name)).toEqual(['find_city', 'get_forecast']);
    expect(tools[0]?.inputSchema).toMatchObject({ type: 'object', properties: { name: { type: 'string' } }, required: ['name'] });
  });

  it("answers a tool's failure as a failed call the model can explain", async () => {
    const client = await mcpClient(`${app.baseUrl}/mcp/weather`);

    const result = await client.callTool({ name: 'find_city', arguments: { name: 'Lisbon' } });
    await client.close();

    // Open-Meteo is not reached in the API tests: the fake fetch fails, and the client reports it as Open-Meteo's error.
    expect(result).toMatchObject({ isError: true, content: [{ type: 'text', text: expect.stringContaining('Open-Meteo') as unknown }] });
  });

  it('serves one ask tool per A2A agent at /mcp/a2a, described from its card', async () => {
    const client = await mcpClient(`${app.baseUrl}/mcp/a2a`, { 'x-a2a-context-id': 'context-1' });

    const { tools } = await client.listTools();
    await client.close();

    expect(tools.map(({ name }) => name)).toEqual(['ask_weather_agent']);
    expect(tools[0]?.description).toContain('Answers questions about the weather');
  });
});
