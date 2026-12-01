import { tripPlannerAgent } from './agents/trip-planner/trip-planner.agent.ts';
import { weatherAgent } from './agents/weather/weather.agent.ts';
import { a2aMcpServer } from './mcp/a2a/a2a.mcp.ts';
import { createApp } from './app.ts';
import { readPort, readUrl } from './helpers/config.helper.ts';
import { logger } from './logger.ts';

const port = readPort(process.env);
const baseUrl = `http://localhost:${String(port)}`;

// The MCP servers hold the tools; the agents only name the ones they use. Each agent names its own runner: the weather
// agent runs on Claude, the trip planner on Codex. The trip planner reaches the weather agent through the A2A MCP
// server, which asks it the way any A2A client would: at its URL, over HTTP.
// The weather MCP server runs in a process of its own (apps/weather-mcp); only its URL is known here.
const weather = weatherAgent({ baseUrl, weatherMcpUrl: readUrl(process.env, 'WEATHER_MCP_URL') });
const a2aMcp = a2aMcpServer({
  baseUrl,
  agents: [{ id: 'weather_agent', name: weather.card.name, description: weather.card.description, url: weather.url }]
});
const tripPlanner = tripPlannerAgent({ baseUrl, a2aMcpUrl: a2aMcp.url });
const agents = [weather, tripPlanner];
const mcpServers = [a2aMcp];

const server = createApp({ agents, mcpServers }).listen(port, (error) => {
  if (error) {
    throw error;
  }
  for (const agent of agents) {
    logger.info({ url: agent.url }, `${agent.card.name} listening`);
  }
  for (const mcp of mcpServers) {
    logger.info({ url: mcp.url }, 'MCP server listening');
  }
});

// Stop taking requests, let the open ones (running turns among them) finish, then exit.
function shutdown(signal: string): void {
  logger.info({ signal }, 'shutting down');
  server.close((error) => {
    if (error) {
      logger.error({ err: error }, 'the server did not close cleanly');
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
