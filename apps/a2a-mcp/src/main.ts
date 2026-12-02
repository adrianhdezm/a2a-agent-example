import { createServer } from 'node:http';
import { AgentAsker } from './ask-agent.ts';
import { AgentStore } from './agent-store.ts';
import { readAgentUrls, readPort } from './config.ts';
import { a2aMcpListener, mcpPath } from './http.ts';

const port = readPort(process.env);
const store = new AgentStore(readAgentUrls(process.env));
const server = createServer(a2aMcpListener(store, new AgentAsker())).listen(port, () => {
  console.log(`A2A MCP server listening at http://localhost:${String(port)}${mcpPath}, for ${store.urls().join(', ')}`);
});

// Stop taking requests, let the open ones finish, then exit.
function shutdown(): void {
  server.close(() => process.exit(0));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
