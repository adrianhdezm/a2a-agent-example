import type { Options, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { claudeRunner } from '../../src/agents/core/runners/claude.runner.ts';
import { codexRunner } from '../../src/agents/core/runners/codex.runner.ts';
import { tripPlannerAgent } from '../../src/agents/trip-planner/trip-planner.agent.ts';
import { weatherAgent } from '../../src/agents/weather/weather.agent.ts';
import { createApp } from '../../src/app.ts';
import { mcpCallingCodex } from './fake-codex.ts';
import { stubAskWeatherListener } from './stub-mcp.ts';
import type { StubCall } from './stub-mcp.ts';
import type { CodexStep, McpCodexRun } from './fake-codex.ts';
import { listen } from './test-server.ts';
import type { TestServer } from './test-server.ts';

/** One turn the weather agent ran: the prompt, the Claude session it resumed, and the tools it allowed. */
export interface TestTurn {
  prompt: string;
  sessionId: string | undefined;
  allowedTools: string[] | undefined;
}

export interface TestApp extends TestServer {
  /** Every turn the weather agent was asked to run, in order. */
  readonly turns: TestTurn[];
  /** Every Codex run the trip planner made, in order, with what its tools answered. */
  readonly codexRuns: McpCodexRun[];
  /** The stand-in A2A MCP gateway's URL, and every call it took. */
  readonly a2aMcpUrl: string;
  readonly askCalls: StubCall[];
}

/**
 * The real app on an ephemeral port, with both agents built as `server.ts` builds them, but scripted. The weather agent
 * runs on Claude, its n-th turn streaming `claude[n]` (the last repeating). The trip planner runs on Codex, its n-th run
 * playing `codex[n]` through a fake that calls its tools over MCP, as the Codex CLI does, on a stand-in for the A2A MCP
 * gateway whose n-th `ask_weather_agent` call answers `answers[n]`. The weather MCP server is never called.
 */
export async function serveTestApp(claude: SDKMessage[][], codex: CodexStep[][] = [], answers: string[] = []): Promise<TestApp> {
  const server = await listen();
  const mcp = await listen();
  const askCalls: StubCall[] = [];
  mcp.serve(stubAskWeatherListener(answers, askCalls));
  const a2aMcpUrl = `${mcp.baseUrl}/mcp`;
  const turns: TestTurn[] = [];
  // eslint-disable-next-line @typescript-eslint/require-await -- an async stream over a fixed list
  async function* query({ prompt, options }: { prompt: string; options: Options }): AsyncIterable<SDKMessage> {
    turns.push({ prompt, sessionId: options.resume, allowedTools: options.allowedTools });
    yield* claude[Math.min(turns.length, claude.length) - 1] ?? [];
  }
  const { baseUrl } = server;
  const weather = weatherAgent({ baseUrl, weatherMcpUrl: 'http://127.0.0.1:1/mcp', runner: claudeRunner({ query }) });
  const fake = mcpCallingCodex(codex);
  const trip = tripPlannerAgent({ baseUrl, a2aMcpUrl, runner: codexRunner({ codex: fake.factory }) });
  server.serve(createApp({ agents: [weather, trip] }));
  return {
    ...server,
    turns,
    codexRuns: fake.runs,
    a2aMcpUrl,
    askCalls,
    close: async () => {
      await mcp.close();
      await server.close();
    }
  };
}
