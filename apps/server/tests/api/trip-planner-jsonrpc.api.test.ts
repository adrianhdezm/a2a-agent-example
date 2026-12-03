import { Role, TaskState } from '@a2a-js/sdk';
import type { SendMessageRequest, Task } from '@a2a-js/sdk';
import { ClientFactory } from '@a2a-js/sdk/client';
import { afterEach, describe, expect, it } from 'vitest';
import type { CodexStep } from '../utils/fake-codex.ts';
import { serveTestApp } from '../utils/test-app.ts';
import type { TestApp } from '../utils/test-app.ts';

// What the A2A MCP gateway answers ask_weather_agent with: the weather agent's answer, or its question back.
const forecast = 'Sunny, 18 to 24 °C.';
const whichSpringfield =
  'Weather Agent asks: Which Springfield?\nIf you cannot answer from what you know, ask the user, then call ask_weather_agent again with their answer.';

// The trip planner's Codex runs: asking the weather agent through its tool, and answering.
function askWeather(question: string): CodexStep {
  return { call: 'ask_weather_agent', arguments: { question } };
}

function answer(outcome: 'completed' | 'input-required', text: string): CodexStep {
  return { answer: { outcome, text } };
}

function message(text: string, taskRef: { contextId?: string; taskId?: string } = {}): SendMessageRequest {
  return {
    tenant: '',
    message: {
      messageId: crypto.randomUUID(),
      contextId: taskRef.contextId ?? '',
      taskId: taskRef.taskId ?? '',
      role: Role.ROLE_USER,
      parts: [{ content: { $case: 'text', value: text }, metadata: undefined, filename: '', mediaType: 'text/plain' }],
      metadata: undefined,
      extensions: [],
      referenceTaskIds: []
    },
    configuration: undefined,
    metadata: undefined
  };
}

async function clientFor(app: TestApp) {
  return new ClientFactory().createFromUrl(`${app.baseUrl}/agents/trip-planner/`);
}

describe('POST /agents/trip-planner/a2a/jsonrpc', () => {
  let app: TestApp | undefined;

  afterEach(async () => {
    await app?.close();
  });

  it('asks the weather agent through the A2A MCP gateway, sending its context, then answers in a trip-plan artifact', async () => {
    app = await serveTestApp(
      [],
      [[askWeather('Lisbon this weekend?'), answer('completed', 'Pack sunscreen and a light jacket.')]],
      [forecast]
    );

    const task = (await (await clientFor(app)).sendMessage(message('What should I pack for Lisbon this weekend?'))) as Task;

    expect(task.status?.state).toBe(TaskState.TASK_STATE_COMPLETED);
    expect(task.artifacts[0]).toMatchObject({ name: 'trip-plan', parts: [{ content: { value: 'Pack sunscreen and a light jacket.' } }] });
    expect(app.codexRuns[0]?.toolResults).toEqual([forecast]);
    expect(app.codexRuns[0]?.mcpServers).toEqual({
      a2a: { url: app.a2aMcpUrl, enabled_tools: ['ask_weather_agent'], http_headers: { 'x-a2a-context-id': task.contextId } }
    });
    expect(app.askCalls).toEqual([{ question: 'Lisbon this weekend?', contextId: task.contextId }]);
  });

  it('streams its call to the weather agent as progress', async () => {
    app = await serveTestApp([], [[askWeather('Lisbon this weekend?'), answer('completed', 'Pack light.')]], [forecast]);
    const progress: string[] = [];

    for await (const event of (await clientFor(app)).sendMessageStream(message('Packing for Lisbon?'))) {
      if (event.payload?.$case === 'statusUpdate' && event.payload.value.status?.state === TaskState.TASK_STATE_WORKING) {
        const part = event.payload.value.status.message?.parts[0]?.content;
        progress.push(part?.$case === 'text' ? part.value : '');
      }
    }

    expect(progress).toEqual(['Looking into it…', 'Calling ask_weather_agent {"question":"Lisbon this weekend?"}']);
  });

  it("asks the user the weather agent's question, and sends the answer in the same context", async () => {
    // Arrange
    app = await serveTestApp(
      [],
      [
        [askWeather('Springfield on Monday?'), answer('input-required', 'Which Springfield are you going to?')],
        [askWeather('Springfield, Illinois'), answer('completed', 'Pack a warm coat.')]
      ],
      [whichSpringfield, forecast]
    );
    const client = await clientFor(app);

    // Act
    const asked = (await client.sendMessage(message("I'm in Springfield on Monday, what do I wear?"))) as Task;
    const answered = (await client.sendMessage(message('Illinois', { contextId: asked.contextId, taskId: asked.id }))) as Task;

    // Assert
    expect(asked.status).toMatchObject({
      state: TaskState.TASK_STATE_INPUT_REQUIRED,
      message: { parts: [{ content: { value: 'Which Springfield are you going to?' } }] }
    });
    expect(app.codexRuns[0]?.toolResults[0]).toBe(whichSpringfield);
    expect(answered).toMatchObject({ id: asked.id, status: { state: TaskState.TASK_STATE_COMPLETED } });
    // The trip planner's second turn resumed its Codex thread, and both questions to the gateway carried the same
    // context, which is how the gateway continues the weather agent's waiting task (tested in apps/a2a-mcp).
    expect(app.codexRuns.map(({ input, resumed }) => [input, resumed])).toEqual([
      ["I'm in Springfield on Monday, what do I wear?", undefined],
      ['Illinois', 'thread-1']
    ]);
    expect(app.askCalls).toEqual([
      { question: 'Springfield on Monday?', contextId: asked.contextId },
      { question: 'Springfield, Illinois', contextId: asked.contextId }
    ]);
  });
});
