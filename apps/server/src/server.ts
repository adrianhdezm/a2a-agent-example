import { tripPlannerAgent } from './agents/trip-planner/trip-planner.agent.ts';
import { weatherAgent } from './agents/weather/weather.agent.ts';
import { createApp } from './app.ts';
import { readPort, readUrl } from './helpers/config.helper.ts';
import { logger } from './logger.ts';

const port = readPort(process.env);
const baseUrl = `http://localhost:${String(port)}`;

// The agents' tools are in MCP servers that run in processes of their own, known here only by their URLs: the weather
// MCP server (apps/weather-mcp), and the A2A MCP gateway (apps/a2a-mcp), whose ask_<agent> tools ask the A2A agents
// registered with it, the weather agent among them. Each agent names its own runner: the weather agent runs on Claude, the trip planner on Codex.
const weather = weatherAgent({ baseUrl, weatherMcpUrl: readUrl(process.env, 'WEATHER_MCP_URL') });
const tripPlanner = tripPlannerAgent({ baseUrl, a2aMcpUrl: readUrl(process.env, 'A2A_MCP_URL') });
const agents = [weather, tripPlanner];

const server = createApp({ agents }).listen(port, (error) => {
  if (error) {
    throw error;
  }
  for (const agent of agents) {
    logger.info({ url: agent.url }, `${agent.card.name} listening`);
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
