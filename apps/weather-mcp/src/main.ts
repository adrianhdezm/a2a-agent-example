import { createServer } from 'node:http';
import { readPort } from './config.ts';
import { mcpPath, weatherMcpListener } from './http.ts';
import { openMeteoClient } from './open-meteo.ts';

const port = readPort(process.env);
const server = createServer(weatherMcpListener(openMeteoClient())).listen(port, () => {
  console.log(`Weather MCP server listening at http://localhost:${String(port)}${mcpPath}`);
});

// Stop taking requests, let the open ones finish, then exit.
function shutdown(): void {
  server.close(() => process.exit(0));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
