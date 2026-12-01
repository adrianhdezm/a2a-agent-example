import { ConfigError } from '../models/config.model.ts';

type Environment = Record<string, string | undefined>;

/** Reads `PORT` as an integer from 1 to 65535. Unset or empty throws a `ConfigError`: configuration has no fallback values. */
export function readPort(env: Environment): number {
  const value = env.PORT;
  if (value === undefined || value === '') {
    throw new ConfigError('PORT', 'is not set');
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ConfigError('PORT', 'must be an integer from 1 to 65535');
  }
  return port;
}

/**
 * Reads `name` as an absolute http(s) URL, such as the URL of an MCP server that runs in a process of its own. Unset,
 * empty or not such a URL throws a `ConfigError`.
 */
export function readUrl(env: Environment, name: string): string {
  const value = env[name];
  if (value === undefined || value === '') {
    throw new ConfigError(name, 'is not set');
  }
  if (!URL.canParse(value) || !/^https?:$/.test(new URL(value).protocol)) {
    throw new ConfigError(name, 'must be an http or https URL');
  }
  return value;
}
