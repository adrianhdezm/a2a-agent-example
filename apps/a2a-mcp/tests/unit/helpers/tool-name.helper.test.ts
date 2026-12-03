import { describe, expect, it } from 'vitest';
import { toolNameFor } from '../../../src/helpers/tool-name.helper.ts';

describe('tool-name.helper', () => {
  it.each([
    ['Weather Agent', 'ask_weather_agent'],
    ['Trip Planner', 'ask_trip_planner'],
    ['  Café — Böse Grüße! ', 'ask_cafe_bose_gru_e'],
    ['???', 'ask_agent']
  ])('names the tool for %j %s', (name, tool) => {
    expect(toolNameFor(name)).toBe(tool);
  });

  it('keeps a name within the 64 characters MCP allows', () => {
    expect(toolNameFor('x'.repeat(100))).toHaveLength(64);
  });
});
