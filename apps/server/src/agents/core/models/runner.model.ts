import type { TurnEvent, TurnRequest } from './turn.model.ts';

/**
 * An MCP server an agent uses: the name the model knows it by, its URL, and the tools on it the agent may call. Every
 * tool an agent has comes from one of these; agents define no tools of their own.
 */
export interface McpServerRef {
  name: string;
  url: string;
  tools: string[];
}

/** What an agent is, the same whichever runner runs it: its instructions, its MCP servers, and how far a turn may go. */
export interface AgentSpec {
  /** The instructions, built per turn so they can carry today's date. */
  instructions: (now: Date) => string;
  mcpServers: McpServerRef[];
  /** The most model round trips one turn may take. */
  maxSteps: number;
}

/**
 * The strategy every agent SDK is adapted to. A runner runs one turn of an agent and reports it as turn events: its
 * text before tool calls and the calls as progress, the session to resume, and a structured `{ outcome, text }` answer.
 * It connects the model to the agent's MCP servers, allowing only the tools the spec lists and no built-in ones, sends
 * the turn's A2A context to them in the `x-a2a-context-id` header, loads none of the machine's settings, and stops when
 * the request is aborted. It knows nothing of A2A.
 */
export interface Runner {
  readonly name: string;
  runTurn: (agent: AgentSpec, request: TurnRequest) => AsyncIterable<TurnEvent>;
}
