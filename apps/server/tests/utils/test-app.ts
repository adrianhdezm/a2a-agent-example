import type { Options, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { claudeRunner } from '../../src/agents/core/runners/claude.runner.ts';
import { codexRunner } from '../../src/agents/core/runners/codex.runner.ts';
import { tripPlannerAgent } from '../../src/agents/trip-planner/trip-planner.agent.ts';
import { weatherAgent } from '../../src/agents/weather/weather.agent.ts';
import { createApp } from '../../src/app.ts';
import { a2aMcpServer } from '../../src/mcp/a2a/a2a.mcp.ts';
import { weatherMcpServer } from '../../src/mcp/weather/weather.mcp.ts';
import { mcpCallingCodex } from './fake-codex.ts';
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
}

/**
 * The real app on an ephemeral port, with both agents and both MCP servers built as `server.ts` builds them, but
 * scripted. The weather agent runs on Claude, its n-th turn streaming `claude[n]` (the last repeating). The trip planner
 * runs on Codex, its n-th run playing `codex[n]` through a fake that calls its tools on the MCP servers, as the Codex CLI
 * does: so `ask_weather_agent` really runs on the A2A MCP server, and reaches the weather agent over HTTP. Open-Meteo is
 * never reached, since the scripted weather turns call no tool for real.
 */
export async function serveTestApp(claude: SDKMessage[][], codex: CodexStep[][] = []): Promise<TestApp> {
  const server = await listen();
  const turns: TestTurn[] = [];
  // eslint-disable-next-line @typescript-eslint/require-await -- an async stream over a fixed list
  async function* query({ prompt, options }: { prompt: string; options: Options }): AsyncIterable<SDKMessage> {
    turns.push({ prompt, sessionId: options.resume, allowedTools: options.allowedTools });
    yield* claude[Math.min(turns.length, claude.length) - 1] ?? [];
  }
  const { baseUrl } = server;
  const weatherMcp = weatherMcpServer({ baseUrl, fetchUrl: () => Promise.reject(new Error('Open-Meteo is not reached in the API tests')) });
  const weather = weatherAgent({ baseUrl, weatherMcpUrl: weatherMcp.url, runner: claudeRunner({ query }) });
  const a2aMcp = a2aMcpServer({
    baseUrl,
    agents: [{ id: 'weather_agent', name: weather.card.name, description: weather.card.description, url: weather.url }]
  });
  const fake = mcpCallingCodex(codex);
  const trip = tripPlannerAgent({ baseUrl, a2aMcpUrl: a2aMcp.url, runner: codexRunner({ codex: fake.factory }) });
  server.serve(createApp({ agents: [weather, trip], mcpServers: [weatherMcp, a2aMcp] }));
  return { ...server, turns, codexRuns: fake.runs };
}
