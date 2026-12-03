/** Thrown at start when an environment variable is missing or unusable; the message says what to fix in `.env`. */
export class ConfigError extends Error {
  constructor(variable: string, problem: string) {
    super(`${variable} ${problem}: set it in .env (see .env.example)`);
    this.name = 'ConfigError';
  }
}

/**
 * Reads `WEATHER_MCP_PORT` as an integer from 1 to 65535. Unset or empty throws a `ConfigError`: configuration has no
 * fallback values.
 */
export function readPort(env: Record<string, string | undefined>): number {
  const value = env.WEATHER_MCP_PORT;
  if (value === undefined || value === '') {
    throw new ConfigError('WEATHER_MCP_PORT', 'is not set');
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ConfigError('WEATHER_MCP_PORT', 'must be an integer from 1 to 65535');
  }
  return port;
}
