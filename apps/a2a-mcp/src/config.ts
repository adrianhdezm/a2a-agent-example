/** Thrown at start when an environment variable is missing or unusable; the message says what to fix in `.env`. */
export class ConfigError extends Error {
  constructor(variable: string, problem: string) {
    super(`${variable} ${problem}: set it in .env (see .env.example)`);
    this.name = 'ConfigError';
  }
}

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

/** Reads `A2A_AGENT_URLS`: the A2A agents to offer, as http or https URLs separated by commas or spaces. */
export function readAgentUrls(env: Environment): string[] {
  const urls = (env.A2A_AGENT_URLS ?? '').split(/[\s,]+/).filter((url) => url !== '');
  if (urls.length === 0) {
    throw new ConfigError('A2A_AGENT_URLS', 'is not set');
  }
  for (const url of urls) {
    if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) {
      throw new ConfigError('A2A_AGENT_URLS', `has ${url}, which is not an http or https URL`);
    }
  }
  return urls;
}
