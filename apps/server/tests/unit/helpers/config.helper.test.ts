import { describe, expect, it } from 'vitest';
import { readPort, readUrl } from '../../../src/helpers/config.helper.ts';
import { ConfigError } from '../../../src/models/config.model.ts';

describe('config.helper', () => {
  it.each([undefined, ''])('throws a ConfigError naming PORT when it is set to %j', (value) => {
    expect(() => readPort({ PORT: value })).toThrow(expect.objectContaining({ name: 'ConfigError', variable: 'PORT' }));
  });

  it('reads the port as a number', () => {
    expect(readPort({ PORT: '41241' })).toBe(41241);
  });

  it.each(['forty', '4.5', '0', '70000'])('rejects the port %j', (port) => {
    expect(() => readPort({ PORT: port })).toThrow(ConfigError);
  });

  describe('readUrl', () => {
    it('reads an http or https URL', () => {
      expect(readUrl({ WEATHER_MCP_URL: 'http://localhost:41242/mcp' }, 'WEATHER_MCP_URL')).toBe('http://localhost:41242/mcp');
    });

    it.each([undefined, '', 'localhost:41242/mcp', 'ftp://localhost/mcp'])('throws a ConfigError naming the variable for %j', (value) => {
      expect(() => readUrl({ WEATHER_MCP_URL: value }, 'WEATHER_MCP_URL')).toThrow(
        expect.objectContaining({ name: 'ConfigError', variable: 'WEATHER_MCP_URL' })
      );
    });
  });
});
