// MCP tool names are 1 to 64 letters, digits, underscores and hyphens.
const maxLength = 64;

/**
 * The tool name for asking an agent, from its card's name when it is registered: "Weather Agent" is `ask_weather_agent`.
 * It is fixed from then on, so the agents that list the tool keep finding it when the card's name changes.
 */
export function toolNameFor(agentName: string): string {
  const slug = agentName
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `ask_${slug === '' ? 'agent' : slug}`.slice(0, maxLength);
}
