import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { CodexOptions, ThreadEvent, ThreadOptions, TurnOptions } from '@openai/codex-sdk';
import type { CodexClient, CodexFactory, CodexThread } from '../../src/agents/core/runners/codex.runner.ts';

/** One run Codex was asked for: its input, the thread it resumed, and what it was started with. */
export interface CodexRun {
  input: string;
  resumed: string | undefined;
  turnOptions: TurnOptions | undefined;
  options: CodexOptions;
  threadOptions: ThreadOptions | undefined;
}

export interface FakeCodex {
  factory: CodexFactory;
  /** Every run, in order. */
  runs: CodexRun[];
}

/**
 * A Codex SDK stand-in whose n-th run streams `script(run)[n]`, the last entry repeating. Like the SDK's, a run on an
 * aborted signal fails.
 */
export function fakeCodex(script: ThreadEvent[][] | ((run: CodexRun) => ThreadEvent[])): FakeCodex {
  const runs: CodexRun[] = [];
  const factory: CodexFactory = (options) => {
    const thread = (resumed: string | undefined, threadOptions: ThreadOptions | undefined): CodexThread => ({
      runStreamed: (input, turnOptions) => {
        turnOptions?.signal?.throwIfAborted();
        const run = { input, resumed, turnOptions, options, threadOptions };
        runs.push(run);
        const events = typeof script === 'function' ? script(run) : (script[Math.min(runs.length, script.length) - 1] ?? []);
        // eslint-disable-next-line @typescript-eslint/require-await -- an async stream over a fixed list
        async function* stream(): AsyncIterable<ThreadEvent> {
          yield* events;
        }
        return Promise.resolve({ events: stream() });
      }
    });
    const client: CodexClient = {
      startThread: (threadOptions) => thread(undefined, threadOptions),
      resumeThread: (id, threadOptions) => thread(id, threadOptions)
    };
    return client;
  };
  return { factory, runs };
}

/** One step of a scripted Codex run: call one of the agent's tools over its MCP endpoint, or answer. */
export type CodexStep = { call: string; arguments: Record<string, unknown> } | { answer: { outcome: string; text: string } };

/** An MCP server as the Codex runner configures it for Codex. */
export interface CodexMcpServer {
  url: string;
  enabled_tools: string[];
  http_headers: Record<string, string>;
}

/** One run of the MCP-calling fake: its input, the thread it resumed, the MCP servers it was given, what the tools said. */
export interface McpCodexRun {
  input: string;
  resumed: string | undefined;
  mcpServers: Record<string, CodexMcpServer>;
  toolResults: string[];
}

/** Calls one tool on the MCP server that enables it, with that server's headers, as the Codex CLI does. */
async function callOverMcp(servers: Record<string, CodexMcpServer>, name: string, args: Record<string, unknown>): Promise<string> {
  const server = Object.values(servers).find(({ enabled_tools }) => enabled_tools.includes(name));
  if (server === undefined) {
    throw new Error(`no MCP server enables ${name}`);
  }
  const client = new Client({ name: 'fake-codex', version: '0.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(server.url), { requestInit: { headers: server.http_headers } }));
  try {
    const result = await client.callTool({ name, arguments: args });
    const content = result.content as { type: string; text?: string }[];
    return content.map(({ text }) => text ?? '').join('');
  } finally {
    await client.close();
  }
}

/**
 * A Codex stand-in that behaves as the Codex CLI does towards our server: its n-th run plays `script[n]`, and each tool
 * call in it goes over MCP to the server the runner configured for that tool, with its headers, so the tools really run. Threads keep their
 * ids across runs, as the CLI keeps them.
 */
export function mcpCallingCodex(script: CodexStep[][]): { factory: CodexFactory; runs: McpCodexRun[] } {
  const runs: McpCodexRun[] = [];
  let threads = 0;
  const factory: CodexFactory = (options) => {
    const thread = (resumed: string | undefined): CodexThread => ({
      runStreamed: (input, turnOptions) => {
        turnOptions?.signal?.throwIfAborted();
        const mcpServers = (options.config?.mcp_servers ?? {}) as unknown as Record<string, CodexMcpServer>;
        const run: McpCodexRun = { input, resumed, mcpServers, toolResults: [] };
        runs.push(run);
        const steps = script[runs.length - 1] ?? [];
        const id = resumed ?? `thread-${String((threads += 1))}`;
        async function* stream(): AsyncIterable<ThreadEvent> {
          yield { type: 'thread.started', thread_id: id };
          for (const [index, step] of steps.entries()) {
            if ('answer' in step) {
              yield {
                type: 'item.completed',
                item: { id: `item_${String(index)}`, type: 'agent_message', text: JSON.stringify(step.answer) }
              };
              continue;
            }
            const item = {
              id: `item_${String(index)}`,
              type: 'mcp_tool_call' as const,
              server: 'agent',
              tool: step.call,
              arguments: step.arguments
            };
            yield { type: 'item.started', item: { ...item, status: 'in_progress' } };
            run.toolResults.push(await callOverMcp(mcpServers, step.call, step.arguments));
            yield { type: 'item.completed', item: { ...item, status: 'completed' } };
          }
          yield {
            type: 'turn.completed',
            usage: { input_tokens: 0, cached_input_tokens: 0, cache_write_input_tokens: 0, output_tokens: 0, reasoning_output_tokens: 0 }
          };
        }
        return Promise.resolve({ events: stream() });
      }
    });
    return { startThread: () => thread(undefined), resumeThread: (id) => thread(id) };
  };
  return { factory, runs };
}
