import { TaskState } from '@a2a-js/sdk';
import type { AgentCard, SendMessageRequest, StreamResponse } from '@a2a-js/sdk';
import type { ConnectAgent } from '../../src/clients/agent-asker.client.ts';
import { toolNameFor } from '../../src/helpers/tool-name.helper.ts';
import type { Agent } from '../../src/models/agent.model.ts';

export { TaskState };

export const contextId = 'weather-ctx';

/** A card with what the gateway reads: a name, a description and skills. */
export function card(name: string, description = `${name} answers questions.`, skills: AgentCard['skills'] = []): AgentCard {
  return { name, description, skills } as unknown as AgentCard;
}

/** A registered agent with a card named `name`, as the store hands it out. */
export function agent(name: string, url = `http://${toolNameFor(name)}/`): Agent {
  const registeredAt = new Date('2026-12-01T10:00:00.000Z');
  return { id: crypto.randomUUID(), url, toolName: toolNameFor(name), card: card(name), registeredAt, cardReadAt: registeredAt };
}

function text(value: string) {
  return { content: { $case: 'text' as const, value }, metadata: undefined, filename: '', mediaType: 'text/plain' };
}

export function task(id: string): StreamResponse {
  return { payload: { $case: 'task', value: { id, contextId } } } as unknown as StreamResponse;
}

export function status(taskId: string, state: TaskState, message?: string): StreamResponse {
  return {
    payload: {
      $case: 'statusUpdate',
      value: { taskId, contextId, status: { state, message: message === undefined ? undefined : { parts: [text(message)] } } }
    }
  } as unknown as StreamResponse;
}

export function artifact(taskId: string, value: string): StreamResponse {
  return {
    payload: { $case: 'artifactUpdate', value: { taskId, contextId, artifact: { parts: [text(value)] } } }
  } as unknown as StreamResponse;
}

/**
 * A2A agents whose n-th message streams `script[n]` (across all agents, in order); records what was sent, what was
 * cancelled, and which cards a client was built from.
 */
export function fakeAgents(script: StreamResponse[][]) {
  const sent: SendMessageRequest[] = [];
  const cancelled: string[] = [];
  const connected: AgentCard[] = [];
  const connect: ConnectAgent = (agentCard) => {
    connected.push(agentCard);
    return Promise.resolve({
      // eslint-disable-next-line @typescript-eslint/require-await -- an async stream over a fixed list
      sendMessageStream: async function* (params, options) {
        sent.push(params);
        for (const event of script[sent.length - 1] ?? []) {
          options?.signal?.throwIfAborted();
          yield event;
        }
      },
      cancelTask: (params) => {
        cancelled.push(params.id);
        return Promise.resolve({} as never);
      }
    } as Awaited<ReturnType<ConnectAgent>>);
  };
  return { connect, sent, cancelled, connected };
}
