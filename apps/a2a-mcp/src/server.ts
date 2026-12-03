import { createApp } from './app.ts';
import { AgentAsker } from './clients/agent-asker.client.ts';
import { readAgentCard } from './clients/agent-card.client.ts';
import { AgentDao } from './daos/agent.dao.ts';
import { McpGateway } from './gateways/mcp.gateway.ts';
import { readPort } from './helpers/config.helper.ts';
import { logger } from './logger.ts';

const port = readPort(process.env);
const baseUrl = `http://localhost:${String(port)}`;

// No agent is registered at start: they are registered, and removed, through the API, and kept in memory.
const agents = new AgentDao();
const gateway = new McpGateway({ agents, asker: new AgentAsker(), readCard: readAgentCard });

const server = createApp({ agents, readCard: readAgentCard, gateway }).listen(port, (error) => {
  if (error) {
    throw error;
  }
  logger.info({ agents: `${baseUrl}/agents`, mcp: `${baseUrl}/mcp` }, 'A2A MCP gateway listening');
});

// Stop taking requests, close the MCP sessions, let the open requests finish, then exit.
function shutdown(signal: string): void {
  logger.info({ signal }, 'shutting down');
  gateway.close();
  server.close((error) => {
    if (error) {
      logger.error({ err: error }, 'the gateway did not close cleanly');
      process.exit(1);
    }
    process.exit(0);
  });
}

process.on('SIGINT', () => {
  shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  shutdown('SIGTERM');
});
