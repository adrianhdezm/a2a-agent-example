import { createMcpServer } from '../core/mcp-server.ts';
import type { ServedMcpServer } from '../core/mcp-server.ts';
import { openMeteoClient } from './clients/open-meteo.client.ts';
import type { Fetch } from './clients/open-meteo.client.ts';
import { registerWeatherTools } from './tools/weather.tool.ts';

/** What the weather MCP server needs from the server that runs it. */
export interface WeatherMcpOptions {
  /** Where the server is reached, for the MCP server's URL. */
  baseUrl: string;
  /** The global `fetch`, unless a test hands in its own. */
  fetchUrl?: Fetch;
}

/** The weather MCP server, ready to serve at `/mcp/weather`: `find_city` and `get_forecast`, over Open-Meteo. */
export function weatherMcpServer({ baseUrl, fetchUrl }: WeatherMcpOptions): ServedMcpServer {
  const weather = openMeteoClient(fetchUrl);
  return createMcpServer(
    {
      id: 'weather',
      registerTools: (server) => {
        registerWeatherTools(server, weather);
      }
    },
    baseUrl
  );
}
