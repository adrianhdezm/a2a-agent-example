import type { ReadAgentCard } from '../clients/agent-card.client.ts';
import type { AgentDao } from '../daos/agent.dao.ts';
import type { McpGateway } from '../gateways/mcp.gateway.ts';

/** What the app's handlers use, built once by `server.ts` and stored on `app.locals.context`. */
export interface AppContext {
  /** The registered agents. */
  agents: AgentDao;
  /** Reads an agent's card, to register it. */
  readCard: ReadAgentCard;
  /** The registered agents as MCP tools, at `/mcp`. */
  gateway: McpGateway;
}
