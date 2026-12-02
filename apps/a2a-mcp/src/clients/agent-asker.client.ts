import { Role, TaskState } from '@a2a-js/sdk';
import type { AgentCard, SendMessageRequest, StreamResponse } from '@a2a-js/sdk';
import { ClientFactory } from '@a2a-js/sdk/client';
import type { Client } from '@a2a-js/sdk/client';
import { partsText, textPart } from '../helpers/a2a-part.helper.ts';
import type { Agent } from '../models/agent.model.ts';

/** Connects to an A2A agent from its card: the A2A SDK's client, unless a test hands in its own. */
export type ConnectAgent = (card: AgentCard) => Promise<Pick<Client, 'sendMessageStream' | 'cancelTask'>>;

const connectFromCard: ConnectAgent = (card) => new ClientFactory().createFromAgentCard(card);

/** The other agent's conversation for one caller conversation: its context, and its task while it waits for an answer. */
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
 * Asks A2A agents questions on behalf of MCP callers. Each caller conversation keeps a conversation of its own with each
 * agent, so follow-up questions keep its context, and an answer to its question continues its task. Aborting a question
 * cancels the agent's task. The client for an agent is built from its card, and built again when the card changes.
 */
export class AgentAsker {
  readonly #connect: ConnectAgent;
  readonly #clients = new Map<string, { card: AgentCard; client: ReturnType<ConnectAgent> }>();
  readonly #conversations = new Map<string, Conversation>();

  constructor(connect: ConnectAgent = connectFromCard) {
    this.#connect = connect;
  }

  /**
   * Asks `agent` one question in the caller conversation `conversation`, and answers with the text the model reads: the
   * agent's answer, or its question and how to answer it. A failure is thrown, for the MCP SDK to report as a failed call.
   */
  async ask(agent: Agent, text: string, conversation: string, signal: AbortSignal): Promise<string> {
    const other = await this.#client(agent);
    const key = `${agent.id}\n${conversation}`;
    const waiting = this.#conversations.get(key);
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
    this.#conversations.set(key, { contextId: seen.contextId, taskId: waits ? seen.taskId : '' });

    if (end?.state === TaskState.TASK_STATE_COMPLETED) {
      return seen.answer || end.text;
    }
    if (waits) {
      return `${agent.card.name} asks: ${end.text}\nIf you cannot answer from what you know, ask the user, then call ${agent.toolName} again with their answer.`;
    }
    const why = end === undefined || end.text === '' ? 'it ended without an answer' : end.text;
    throw new Error(`${agent.card.name} could not answer: ${why}`);
  }

  /** Drops what is kept for an agent that was removed: its client and its conversations. */
  forget(agentId: string): void {
    this.#clients.delete(agentId);
    for (const key of this.#conversations.keys()) {
      if (key.startsWith(`${agentId}\n`)) {
        this.#conversations.delete(key);
      }
    }
  }

  // Connected on the first question, not before, and again when the card changed (a new endpoint, say).
  #client(agent: Agent): ReturnType<ConnectAgent> {
    let entry = this.#clients.get(agent.id);
    if (entry?.card !== agent.card) {
      entry = { card: agent.card, client: this.#connect(agent.card) };
      this.#clients.set(agent.id, entry);
    }
    return entry.client;
  }
}
