import { query as sdkQuery } from '@anthropic-ai/claude-agent-sdk';
import type { McpServerConfig, Options, OutputFormat, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { answerJsonSchema, readAnswer, toolCallProgress } from '../helpers/answer.helper.ts';
import { contextHeader, toolName } from '../helpers/mcp.helper.ts';
import type { AgentSpec, Runner } from '../models/runner.model.ts';
import type { TurnEvent, TurnRequest } from '../models/turn.model.ts';

/** The shape of the SDK's `query()` the turn uses, so tests can hand it recorded messages. */
export type ClaudeQuery = (params: { prompt: string; options: Options }) => AsyncIterable<SDKMessage>;

/**
 * What the Claude runner runs with: the model, or Claude Code's default, and the SDK's `query()` unless a test hands
 * in its own. Claude's credentials are not among them: the SDK signs in the way Claude Code does.
 */
export interface ClaudeRunnerOptions {
  model?: string;
  query?: ClaudeQuery;
}

const answerFormat: OutputFormat = { type: 'json_schema', schema: answerJsonSchema() };

// The SDK's own tool through which Claude delivers the answer in that format.
const structuredOutputTool = 'StructuredOutput';

/**
 * The turn events one SDK message stands for. An assistant message that calls the agent's tools reports its text
 * and its calls as progress. The answer arrives as a call to `StructuredOutput`, which the `result` message carries,
 * so a message that calls no other tool reports nothing.
 */
export function translateClaudeMessage(message: SDKMessage): TurnEvent[] {
  if (message.type === 'system' && message.subtype === 'init') {
    return [{ type: 'session', sessionId: message.session_id }];
  }
  if (message.type === 'assistant') {
    const blocks = message.message.content;
    const callsTools = blocks.some((block) => block.type === 'tool_use' && block.name !== structuredOutputTool);
    if (!callsTools) {
      return [];
    }
    return blocks.flatMap((block): TurnEvent[] => {
      if (block.type === 'text' && block.text.trim() !== '') {
        return [{ type: 'progress', text: block.text.trim() }];
      }
      if (block.type !== 'tool_use' || block.name === structuredOutputTool) {
        return [];
      }
      return [toolCallProgress(toolName(block.name), block.input)];
    });
  }
  if (message.type === 'result') {
    return message.subtype === 'success'
      ? [readAnswer(message.structured_output)]
      : [{ type: 'result', ok: false, error: message.errors.join('\n') || message.subtype }];
  }
  return [];
}

/**
 * The SDK options for one turn: the agent's MCP servers, reached over HTTP with the turn's A2A context in a header, and
 * only the tools the spec lists on them; no built-in tools, none of the machine's settings, and an answer in the
 * structured format.
 */
export function claudeOptions(agent: AgentSpec, request: TurnRequest, model?: string): Options {
  const headers = { [contextHeader]: request.contextId };
  const mcpServers = Object.fromEntries(
    agent.mcpServers.map(({ name, url }): [string, McpServerConfig] => [name, { type: 'http', url, headers }])
  );
  return {
    ...(model === undefined ? {} : { model }),
    systemPrompt: agent.instructions(new Date()),
    resume: request.sessionId,
    abortController: request.abortController,
    mcpServers,
    // No built-in tools (files, shell, web): the agent works only through its MCP servers' tools, as Claude names them.
    tools: [],
    allowedTools: agent.mcpServers.flatMap(({ name, tools }) => tools.map((tool) => `mcp__${name}__${tool}`)),
    // An agent served to others must not pick up the CLAUDE.md files or settings of whatever machine runs it.
    settingSources: [],
    maxTurns: agent.maxSteps,
    outputFormat: answerFormat
  };
}

/** The Claude Agent SDK as a runner: one `query()` per turn, its tools on the agent's MCP servers. */
export function claudeRunner({ model, query = sdkQuery }: ClaudeRunnerOptions = {}): Runner {
  return {
    name: 'claude',
    async *runTurn(agent, request) {
      const options = claudeOptions(agent, request, model);
      const messages = query({ prompt: request.prompt, options });
      for await (const message of messages) {
        yield* translateClaudeMessage(message);
      }
    }
  };
}
