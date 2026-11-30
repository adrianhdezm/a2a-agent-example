import { TaskState } from '@a2a-js/sdk';
import type { SendMessageRequest, StreamResponse } from '@a2a-js/sdk';
import { describe, expect, it, vi } from 'vitest';
import { askAgentTool } from '../../../../../src/mcp/a2a/tools/ask-agent.tool.ts';
import type { AskAgentTool, ConnectAgent } from '../../../../../src/mcp/a2a/tools/ask-agent.tool.ts';
import { connectTools } from '../../../../utils/mcp-client.ts';
import type { ToolCallResult } from '../../../../utils/mcp-client.ts';

const contextId = 'weather-ctx';

function text(value: string) {
  return { content: { $case: 'text' as const, value }, metadata: undefined, filename: '', mediaType: 'text/plain' };
}

function task(id: string): StreamResponse {
  return { payload: { $case: 'task', value: { id, contextId } } } as unknown as StreamResponse;
}

function status(taskId: string, state: TaskState, message?: string): StreamResponse {
  return {
    payload: {
      $case: 'statusUpdate',
      value: { taskId, contextId, status: { state, message: message === undefined ? undefined : { parts: [text(message)] } } }
    }
  } as unknown as StreamResponse;
}

function artifact(taskId: string, value: string): StreamResponse {
  return {
    payload: { $case: 'artifactUpdate', value: { taskId, contextId, artifact: { parts: [text(value)] } } }
  } as unknown as StreamResponse;
}

/** An A2A agent whose n-th message streams `script[n]`; it records what it was sent, what was cancelled, and connections. */
function fakeAgent(script: StreamResponse[][]) {
  const sent: SendMessageRequest[] = [];
  const cancelled: string[] = [];
  const connected: string[] = [];
  const connect: ConnectAgent = (url) => {
    connected.push(url);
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

function weatherTool(connect: ConnectAgent): AskAgentTool {
  return askAgentTool(
    { id: 'weather_agent', name: 'Weather Agent', description: 'Answers questions about the weather.', url: 'http://weather/' },
    connect
  );
}

/** Asks one question through the tool, served for the A2A context `context`, as a runner's MCP request would. */
async function ask(tool: AskAgentTool, question: string, context = 'trip-1'): Promise<ToolCallResult> {
  const client = await connectTools((server) => {
    tool.register(server, context);
  });
  const result = await client.call(tool.name, { question });
  await client.close();
  return result;
}

describe('ask-agent.tool', () => {
  it('is named after the agent it asks, and described from its card', async () => {
    const tool = weatherTool(fakeAgent([]).connect);
    const client = await connectTools((server) => {
      tool.register(server, 'trip-1');
    });

    expect(tool.name).toBe('ask_weather_agent');
    expect(await client.toolNames()).toEqual(['ask_weather_agent']);
    await client.close();
  });

  it("connects on the first question, sends it, and answers with the other agent's artifact", async () => {
    const agent = fakeAgent([
      [
        task('t1'),
        status('t1', TaskState.TASK_STATE_WORKING, 'Calling find_city'),
        artifact('t1', 'Sunny.'),
        status('t1', TaskState.TASK_STATE_COMPLETED)
      ]
    ]);
    const tool = weatherTool(agent.connect);

    expect(agent.connected).toEqual([]);
    const result = await ask(tool, 'Lisbon this weekend?');

    expect(agent.connected).toEqual(['http://weather/']);
    expect(agent.sent[0]?.message).toMatchObject({ contextId: '', taskId: '', parts: [{ content: { value: 'Lisbon this weekend?' } }] });
    expect(result).toEqual({ text: 'Sunny.', isError: false });
  });

  it("hands back the other agent's question, with how to answer it", async () => {
    const agent = fakeAgent([[task('t1'), status('t1', TaskState.TASK_STATE_INPUT_REQUIRED, 'Which Springfield?')]]);

    const result = await ask(weatherTool(agent.connect), 'Springfield on Monday?');

    expect(result.text).toBe(
      'The Weather Agent asks: Which Springfield?\nIf you cannot answer from what you know, ask the user, then call ask_weather_agent again with their answer.'
    );
  });

  it('reports a failed task as a tool error', async () => {
    const agent = fakeAgent([[task('t1'), status('t1', TaskState.TASK_STATE_FAILED, 'Agent error: rate limited')]]);

    expect(await ask(weatherTool(agent.connect), 'Lisbon?')).toEqual({
      text: 'The Weather Agent could not answer: Agent error: rate limited',
      isError: true
    });
  });

  it('continues the task that waits for an answer, then asks the next question in the same context', async () => {
    const agent = fakeAgent([
      [task('t1'), status('t1', TaskState.TASK_STATE_INPUT_REQUIRED, 'Which Springfield?')],
      [task('t1'), artifact('t1', 'Cold.'), status('t1', TaskState.TASK_STATE_COMPLETED)],
      [task('t2'), artifact('t2', 'Warmer.'), status('t2', TaskState.TASK_STATE_COMPLETED)]
    ]);
    const tool = weatherTool(agent.connect);

    await ask(tool, 'Springfield on Monday?');
    await ask(tool, 'Springfield, Illinois');
    await ask(tool, 'And on Tuesday?');

    expect(agent.sent.map(({ message }) => [message?.contextId, message?.taskId])).toEqual([
      ['', ''],
      [contextId, 't1'],
      [contextId, '']
    ]);
  });

  it('keeps each A2A context in a conversation of its own', async () => {
    const agent = fakeAgent([
      [task('t1'), status('t1', TaskState.TASK_STATE_COMPLETED)],
      [task('t2'), status('t2', TaskState.TASK_STATE_COMPLETED)]
    ]);
    const tool = weatherTool(agent.connect);

    await ask(tool, 'Lisbon?', 'trip-1');
    await ask(tool, 'Rome?', 'trip-2');

    expect(agent.sent[1]?.message?.contextId).toBe('');
  });

  it("cancels the other agent's task when the call is cancelled", async () => {
    const agent = fakeAgent([[task('t1')]]);
    const caller = new AbortController();
    const connect: ConnectAgent = async (url) => {
      const client = await agent.connect(url);
      return {
        ...client,
        sendMessageStream: async function* (params, options) {
          yield* client.sendMessageStream(params, options);
          // The other agent is still working when the caller gives up; the stream ends with the call's signal.
          caller.abort();
          await new Promise((resolve) => options?.signal?.addEventListener('abort', resolve));
          options?.signal?.throwIfAborted();
        }
      };
    };
    const tool = weatherTool(connect);
    const client = await connectTools((server) => {
      tool.register(server, 'trip-1');
    });

    await expect(client.call(tool.name, { question: 'Lisbon?' }, caller.signal)).rejects.toThrow();
    await vi.waitFor(() => {
      expect(agent.cancelled).toEqual(['t1']);
    });
    await client.close();
  });
});
