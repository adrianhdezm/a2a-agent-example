import type { RequestListener } from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { registerWeatherTools } from './tools.ts';
import type { WeatherService } from './weather.ts';

/** Where the MCP endpoint is served. */
export const mcpPath = '/mcp';

/**
 * The weather tools over MCP at `/mcp`, as a Node request listener; any other path is a 404. Stateless: every request
 * gets an `McpServer` and a transport of its own, closed with the response. The tools keep no state per caller, so the
 * A2A context a runner sends in its header is not read.
 */
export function weatherMcpListener(weather: WeatherService): RequestListener {
  return (req, res) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    if (path !== mcpPath) {
      res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ error: `Not Found: ${path}` }));
      return;
    }
    const server = new McpServer({ name: 'weather', version: '0.1.0' });
    registerWeatherTools(server, weather);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    server
      .connect(transport)
      .then(() => transport.handleRequest(req, res))
      .catch((error: unknown) => {
        console.error('weather MCP request failed', error);
        if (!res.headersSent) {
          res.writeHead(500).end();
        }
      });
  };
}
