import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

/** What a tool call gave back: its text, and whether it failed. */
export interface ToolCallResult {
  text: string;
  isError: boolean;
}

export interface McpTestClient {
  /** The tools the server lists, by name. */
  toolNames: () => Promise<string[]>;
  /** Calls a tool; aborting `signal` cancels the call, as a runner does when its turn is aborted. */
  call: (name: string, args: Record<string, unknown>, signal?: AbortSignal) => Promise<ToolCallResult>;
  close: () => Promise<void>;
}

/** The text of a tool result's content, as the model reads it. */
export function resultText(result: unknown): ToolCallResult {
  const { content, isError } = result as { content: { type: string; text?: string }[]; isError?: boolean };
  return { text: content.map(({ text }) => text ?? '').join(''), isError: isError === true };
}

/**
 * An MCP client connected in memory to a server that `register` fills with tools: the tools are listed and called the
 * way a runner's SDK lists and calls them, input checking and error handling included, without HTTP.
 */
export async function connectTools(register: (server: McpServer) => void): Promise<McpTestClient> {
  const server = new McpServer({ name: 'test', version: '0.0.0' });
  register(server);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await client.connect(clientSide);
  return {
    toolNames: async () => (await client.listTools()).tools.map(({ name }) => name),
    call: async (name, args, signal) => resultText(await client.callTool({ name, arguments: args }, undefined, { signal })),
    close: async () => {
      await client.close();
      await server.close();
    }
  };
}
