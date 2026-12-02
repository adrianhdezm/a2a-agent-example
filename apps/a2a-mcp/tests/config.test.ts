import { describe, expect, it } from 'vitest';
import { ConfigError, readAgentUrls, readPort } from '../src/config.ts';

describe('config', () => {
  it('reads the port, and refuses a missing or bad one', () => {
    expect(readPort({ A2A_MCP_PORT: '41243' })).toBe(41243);
    expect(() => readPort({ A2A_MCP_PORT: '' })).toThrow(ConfigError);
    expect(() => readPort({ A2A_MCP_PORT: '70000' })).toThrow(ConfigError);
  });

  it('reads agent URLs separated by commas or spaces', () => {
    expect(readAgentUrls({ A2A_AGENT_URLS: 'http://a/agents/weather/, https://b/x  http://c/' })).toEqual([
      'http://a/agents/weather/',
      'https://b/x',
      'http://c/'
    ]);
  });

  it.each([undefined, '', ' , ', 'localhost:41241/agents/weather/', 'ftp://a/'])('refuses agent URLs %j', (value) => {
    expect(() => readAgentUrls({ A2A_AGENT_URLS: value })).toThrow(ConfigError);
  });
});
