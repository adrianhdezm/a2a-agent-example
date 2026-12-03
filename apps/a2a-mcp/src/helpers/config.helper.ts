import { ConfigError } from '../models/config.model.ts';

type Environment = Record<string, string | undefined>;

/** Reads `A2A_MCP_PORT` as an integer from 1 to 65535. Configuration has no fallback values. */
export function readPort(env: Environment): number {
  const value = env.A2A_MCP_PORT;
  if (value === undefined || value === '') {
    throw new ConfigError('A2A_MCP_PORT', 'is not set');
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ConfigError('A2A_MCP_PORT', 'must be an integer from 1 to 65535');
  }
  return port;
}
