import type { RequestListener } from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';

/** One call the stub took: the question, and the A2A context its header named. */
export interface StubCall {
  question: string;
  contextId: string | undefined;
}

/**
 * A stand-in for the A2A MCP gateway (apps/a2a-mcp), which the server reaches only by URL: one `ask_weather_agent`
 * tool at `/mcp`, whose n-th call answers `answers[n]`. It records each call's question and context header, so a test
 * sees what the trip planner's runner sent. The gateway itself is tested in apps/a2a-mcp.
 */
export function stubAskWeatherListener(answers: string[], calls: StubCall[]): RequestListener {
  return (req, res) => {
    const server = new McpServer({ name: 'a2a-stub', version: '0.0.0' });
    server.registerTool('ask_weather_agent', { inputSchema: { question: z.string() } }, ({ question }, { requestInfo }) => {
      const header = requestInfo?.headers['x-a2a-context-id'];
      calls.push({ question, contextId: typeof header === 'string' ? header : undefined });
      const text = answers[calls.length - 1] ?? '';
      return Promise.resolve({ content: [{ type: 'text' as const, text }] });
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    void server.connect(transport).then(() => transport.handleRequest(req, res));
  };
}
