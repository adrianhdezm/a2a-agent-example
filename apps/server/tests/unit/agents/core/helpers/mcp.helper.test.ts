import { describe, expect, it } from 'vitest';
import { toolName } from '../../../../../src/agents/core/helpers/mcp.helper.ts';

describe('mcp.helper', () => {
  it("reads a tool's own name from the name an SDK gives it", () => {
    expect(toolName('mcp__weather__find_city')).toBe('find_city');
    expect(toolName('mcp__a2a__ask_weather_agent')).toBe('ask_weather_agent');
    expect(toolName('find_city')).toBe('find_city');
  });
});
