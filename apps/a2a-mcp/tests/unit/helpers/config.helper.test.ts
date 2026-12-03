import { describe, expect, it } from 'vitest';
import { readPort } from '../../../src/helpers/config.helper.ts';
import { ConfigError } from '../../../src/models/config.model.ts';

describe('config.helper', () => {
  it('reads the port as a number', () => {
    expect(readPort({ A2A_MCP_PORT: '41243' })).toBe(41243);
  });

  it.each([undefined, ''])('throws a ConfigError naming A2A_MCP_PORT when it is set to %j', (value) => {
    expect(() => readPort({ A2A_MCP_PORT: value })).toThrow(expect.objectContaining({ name: 'ConfigError', variable: 'A2A_MCP_PORT' }));
  });

  it.each(['forty', '4.5', '0', '70000'])('rejects the port %j', (port) => {
    expect(() => readPort({ A2A_MCP_PORT: port })).toThrow(ConfigError);
  });
});
