// MCP tool names are 1 to 64 letters, digits, underscores and hyphens.
const maxLength = 64;

/** The tool name for asking an agent, from its card's name: "Weather Agent" is `ask_weather_agent`. */
export function toolNameFor(agentName: string): string {
  const slug = agentName
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `ask_${slug === '' ? 'agent' : slug}`.slice(0, maxLength);
}

/**
 * One tool name per agent name, in order, unique: a name another agent already took gets `_2`, `_3`… So the agent listed
 * first keeps the plain name, and a name changes only when its agent's card does or an agent before it takes the name.
 */
export function uniqueToolNames(agentNames: readonly string[]): string[] {
  const taken = new Set<string>();
  return agentNames.map((agentName) => {
    const base = toolNameFor(agentName);
    let name = base;
    for (let n = 2; taken.has(name); n += 1) {
      const suffix = `_${String(n)}`;
      name = `${base.slice(0, maxLength - suffix.length)}${suffix}`;
    }
    taken.add(name);
    return name;
  });
}
