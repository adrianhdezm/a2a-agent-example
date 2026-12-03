import { describe, expect, it } from 'vitest';
import { ConfigError, readPort } from '../src/config.ts';

describe('config', () => {
  it.each([undefined, ''])('throws a ConfigError when WEATHER_MCP_PORT is %j', (value) => {
    expect(() => readPort({ WEATHER_MCP_PORT: value })).toThrow(ConfigError);
  });

  it('reads the port as a number', () => {
    expect(readPort({ WEATHER_MCP_PORT: '41242' })).toBe(41242);
  });

  it.each(['forty', '0', '70000'])('rejects the port %j', (port) => {
    expect(() => readPort({ WEATHER_MCP_PORT: port })).toThrow(ConfigError);
  });
});
