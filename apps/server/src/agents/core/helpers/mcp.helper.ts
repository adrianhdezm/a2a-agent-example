/**
 * The header a runner sends with every request to an MCP server: the A2A context its turn runs in, so a tool can keep
 * state per conversation. The MCP servers read the same name; the two parts share no code, so it is spelled twice.
 */
export const contextHeader = 'x-a2a-context-id';

/** A tool's own name, from the name an SDK gives it (`mcp__weather__find_city` is `find_city`). */
export function toolName(sdkName: string): string {
  return sdkName.replace(/^mcp__.+?__/, '');
}
