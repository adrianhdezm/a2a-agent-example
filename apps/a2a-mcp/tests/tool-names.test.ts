import { describe, expect, it } from 'vitest';
import { toolNameFor, uniqueToolNames } from '../src/tool-names.ts';

describe('tool names', () => {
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

  it('gives each agent a unique name, the first one listed keeping the plain name', () => {
    expect(uniqueToolNames(['Weather Agent', 'Weather agent', 'Trip Planner', 'Weather-Agent'])).toEqual([
      'ask_weather_agent',
      'ask_weather_agent_2',
      'ask_trip_planner',
      'ask_weather_agent_3'
    ]);
  });
});
