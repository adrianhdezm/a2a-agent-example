import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DefaultRequestHandler } from '@a2a-js/sdk/server';

/** An A2A agent as the app mounts it: the SDK's request handler for it, and where its card and JSON-RPC endpoint go. */
export interface MountedAgent {
  requestHandler: DefaultRequestHandler;
  paths: { card: string; jsonRpc: string };
}

/** An MCP server as the app mounts it: where it goes, and its handler, on Node's own request and response. */
export interface MountedMcpServer {
  path: string;
  handler: (req: IncomingMessage, res: ServerResponse) => Promise<void>;
}

/** What the app's handlers use, built once by `server.ts` and stored on `app.locals.context`. */
export interface AppContext {
  /** The agents the app serves, each at its own paths. */
  agents: MountedAgent[];
  /** The MCP servers the agents use, each at its own path. */
  mcpServers: MountedMcpServer[];
}
