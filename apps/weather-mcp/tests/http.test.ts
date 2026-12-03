import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { weatherMcpListener } from '../src/http.ts';
import type { WeatherService } from '../src/weather.ts';

const weather: WeatherService = {
  findPlaces: () =>
    Promise.resolve([{ name: 'Lisbon', latitude: 38.72, longitude: -9.14, country: 'Portugal', timezone: 'Europe/Lisbon' }]),
  forecast: () => Promise.reject(new Error('not asked in this test'))
};

describe('weatherMcpListener', () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    server = await new Promise<Server>((resolve) => {
      const listening = createServer(weatherMcpListener(weather)).listen(0, '127.0.0.1', () => {
        resolve(listening);
      });
    });
    baseUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  it('serves find_city and get_forecast over MCP at /mcp, as any MCP client calls them', async () => {
    const client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`)));

    const { tools } = await client.listTools();
    const result = await client.callTool({ name: 'find_city', arguments: { name: 'Lisbon' } });
    await client.close();

    expect(tools.map(({ name }) => name)).toEqual(['find_city', 'get_forecast']);
    expect(result).toMatchObject({ content: [{ type: 'text', text: expect.stringContaining('Lisbon, Portugal') as unknown }] });
  });

  it('answers any other path with a 404', async () => {
    const response = await fetch(`${baseUrl}/elsewhere`);

    expect(response.status).toBe(404);
  });
});
