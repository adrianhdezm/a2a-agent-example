import { Role, TaskState } from '@a2a-js/sdk';
import type { SendMessageRequest, StreamResponse } from '@a2a-js/sdk';
import { ClientFactory } from '@a2a-js/sdk/client';
import type { Client } from '@a2a-js/sdk/client';
import { z } from 'zod';
import { textResult } from '../../core/mcp-server.ts';
import type { McpServer } from '../../core/mcp-server.ts';
import { partsText, textPart } from '../helpers/a2a-parts.helper.ts';

/** Connects to the A2A agent at `url`: the A2A SDK's client from its card, unless a test hands in its own. */
export type ConnectAgent = (url: string) => Promise<Pick<Client, 'sendMessageStream' | 'cancelTask'>>;

/** An A2A agent a tool can ask: its id (the tool is `ask_<id>`), its name and description from its card, and its URL. */
export interface AskableAgent {
  id: string;
  name: string;
  description: string;
  url: string;
}

/** The tool that asks one agent: its name, and how to register it on a request's `McpServer` for an A2A context. */
export interface AskAgentTool {
  name: string;
  register: (server: McpServer, contextId: string) => void;
}

/** The other agent's conversation for one A2A context: its context, and its task while it waits for an answer. */
interface Conversation {
  contextId: string;
  taskId: string;
}

/** What one question saw of the other agent's task: its ids, its answer so far, and how it ended. */
interface Seen {
  contextId: string;
  /** Empty until the other agent reports its task. */
  taskId: string;
  answer: string;
  end?: { state: TaskState; text: string };
}

const endStates = new Set([
  TaskState.TASK_STATE_COMPLETED,
  TaskState.TASK_STATE_INPUT_REQUIRED,
  TaskState.TASK_STATE_FAILED,
  TaskState.TASK_STATE_CANCELED,
  TaskState.TASK_STATE_REJECTED
]);

const connectFromCard: ConnectAgent = (url) => new ClientFactory().createFromUrl(url);

/** The question as an A2A message, in the conversation's context and waiting task when it has them. */
function question(text: string, conversation: Conversation | undefined): SendMessageRequest {
  return {
    tenant: '',
    message: {
      messageId: crypto.randomUUID(),
      contextId: conversation?.contextId ?? '',
      taskId: conversation?.taskId ?? '',
      role: Role.ROLE_USER,
      parts: [textPart(text)],
      metadata: undefined,
      extensions: [],
      referenceTaskIds: []
    },
    configuration: undefined,
    metadata: undefined
  };
}

/** Notes what one streamed event says of the task in `seen`. */
export function track(seen: Seen, event: StreamResponse): void {
  const { payload } = event;
  if (payload?.$case === 'task') {
    seen.contextId = payload.value.contextId;
    seen.taskId = payload.value.id;
  } else if (payload?.$case === 'artifactUpdate') {
    seen.answer += partsText(payload.value.artifact?.parts);
  } else if (payload?.$case === 'message') {
    seen.end = { state: TaskState.TASK_STATE_COMPLETED, text: partsText(payload.value.parts) };
  } else if (payload?.$case === 'statusUpdate') {
    const { status } = payload.value;
    const state = status?.state ?? TaskState.TASK_STATE_UNSPECIFIED;
    if (endStates.has(state)) {
      seen.end = { state, text: partsText(status?.message?.parts) };
    }
  }
}

/**
 * The tool that asks another A2A agent a question, `ask_<id>`. Each A2A context of the caller keeps a conversation of
 * its own with the other agent, so follow-up questions keep its context, and an answer to its question continues its
 * task. Aborting the call cancels the other agent's task. The conversations outlive any one MCP request, so they are
 * kept here, and each request registers the tool afresh for its own context.
 */
export function askAgentTool(agent: AskableAgent, connect: ConnectAgent = connectFromCard): AskAgentTool {
  const name = `ask_${agent.id}`;
  let client: ReturnType<ConnectAgent> | undefined;
  const conversations = new Map<string, Conversation>();

  async function ask(text: string, contextId: string, signal: AbortSignal): Promise<string> {
    // Connected on the first question, not before: the other agent may be served by the server that is starting.
    client ??= connect(agent.url);
    const other = await client;
    const waiting = conversations.get(contextId);
    const seen: Seen = { contextId: waiting?.contextId ?? '', taskId: '', answer: '' };
    const stream = other.sendMessageStream(question(text, waiting), { signal });
    try {
      for await (const event of stream) {
        track(seen, event);
      }
    } finally {
      if (signal.aborted && seen.taskId !== '') {
        await other.cancelTask({ tenant: '', id: seen.taskId, metadata: undefined }).catch(() => undefined);
      }
    }
    // Only a task that waits for an answer is continued; otherwise the next question starts one in the context.
    const { end } = seen;
    const waits = end?.state === TaskState.TASK_STATE_INPUT_REQUIRED;
    conversations.set(contextId, { contextId: seen.contextId, taskId: waits ? seen.taskId : '' });

    // The model is told the answer, or the other agent's question and how to answer it; a failure is thrown.
    if (end?.state === TaskState.TASK_STATE_COMPLETED) {
      return seen.answer || end.text;
    }
    if (waits) {
      return `The ${agent.name} asks: ${end.text}\nIf you cannot answer from what you know, ask the user, then call ${name} again with their answer.`;
    }
    const why = end === undefined || end.text === '' ? 'it ended without an answer' : end.text;
    throw new Error(`The ${agent.name} could not answer: ${why}`);
  }

  return {
    name,
    register: (server, contextId) => {
      server.registerTool(
        name,
        {
          description: `Asks the ${agent.name}, another agent, one question in plain words. It: ${agent.description}`,
          inputSchema: { question: z.string().min(1).describe(`Your question for the ${agent.name}`) }
        },
        async ({ question: text }, { signal }) => {
          const answer = await ask(text, contextId, signal);
          return textResult(answer);
        }
      );
    }
  };
}
