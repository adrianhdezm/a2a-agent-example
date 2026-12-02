import { describe, expect, it } from 'vitest';
import { AgentAsker } from '../../../src/clients/agent-asker.client.ts';
import type { ConnectAgent } from '../../../src/clients/agent-asker.client.ts';
import { TaskState, agent, artifact, card, contextId, fakeAgents, status, task } from '../../utils/fake-a2a.ts';

const weather = agent('Weather Agent');
const live = () => new AbortController().signal;

describe('AgentAsker', () => {
  it("builds a client from the agent's card on the first question, sends it, and answers with the artifact", async () => {
    const agents = fakeAgents([
      [
        task('t1'),
        status('t1', TaskState.TASK_STATE_WORKING, 'Calling find_city'),
        artifact('t1', 'Sunny.'),
        status('t1', TaskState.TASK_STATE_COMPLETED)
      ]
    ]);
    const asker = new AgentAsker(agents.connect);

    expect(agents.connected).toEqual([]);
    const answer = await asker.ask(weather, 'Lisbon this weekend?', 'trip-1', live());

    expect(agents.connected).toEqual([weather.card]);
    expect(agents.sent[0]?.message).toMatchObject({ contextId: '', taskId: '', parts: [{ content: { value: 'Lisbon this weekend?' } }] });
    expect(answer).toBe('Sunny.');
  });

  it("hands back the agent's question, with how to answer it, named as the card and the tool name it", async () => {
    const agents = fakeAgents([[task('t1'), status('t1', TaskState.TASK_STATE_INPUT_REQUIRED, 'Which Springfield?')]]);

    const answer = await new AgentAsker(agents.connect).ask(weather, 'Springfield on Monday?', 'trip-1', live());

    expect(answer).toBe(
      'Weather Agent asks: Which Springfield?\nIf you cannot answer from what you know, ask the user, then call ask_weather_agent again with their answer.'
    );
  });

  it('throws for a failed task, for the MCP SDK to report as a failed call', async () => {
    const agents = fakeAgents([[task('t1'), status('t1', TaskState.TASK_STATE_FAILED, 'Agent error: rate limited')]]);

    await expect(new AgentAsker(agents.connect).ask(weather, 'Lisbon?', 'trip-1', live())).rejects.toThrow(
      'Weather Agent could not answer: Agent error: rate limited'
    );
  });

  it('continues the task that waits for an answer, then asks the next question in the same context', async () => {
    const agents = fakeAgents([
      [task('t1'), status('t1', TaskState.TASK_STATE_INPUT_REQUIRED, 'Which Springfield?')],
      [task('t1'), artifact('t1', 'Cold.'), status('t1', TaskState.TASK_STATE_COMPLETED)],
      [task('t2'), artifact('t2', 'Warmer.'), status('t2', TaskState.TASK_STATE_COMPLETED)]
    ]);
    const asker = new AgentAsker(agents.connect);

    await asker.ask(weather, 'Springfield on Monday?', 'trip-1', live());
    await asker.ask(weather, 'Springfield, Illinois', 'trip-1', live());
    await asker.ask(weather, 'And on Tuesday?', 'trip-1', live());

    expect(agents.sent.map(({ message }) => [message?.contextId, message?.taskId])).toEqual([
      ['', ''],
      [contextId, 't1'],
      [contextId, '']
    ]);
  });

  it('keeps each caller conversation, and each agent, in a conversation of its own', async () => {
    const agents = fakeAgents([
      [task('t1'), status('t1', TaskState.TASK_STATE_COMPLETED)],
      [task('t2'), status('t2', TaskState.TASK_STATE_COMPLETED)],
      [task('t3'), status('t3', TaskState.TASK_STATE_COMPLETED)]
    ]);
    const asker = new AgentAsker(agents.connect);
    const other = agent('Other Agent');

    await asker.ask(weather, 'Lisbon?', 'trip-1', live());
    await asker.ask(weather, 'Rome?', 'trip-2', live());
    await asker.ask(other, 'Hello?', 'trip-1', live());

    expect(agents.sent.map(({ message }) => message?.contextId)).toEqual(['', '', '']);
  });

  it('builds a new client when the card changes', async () => {
    const agents = fakeAgents([
      [task('t1'), status('t1', TaskState.TASK_STATE_COMPLETED)],
      [task('t2'), status('t2', TaskState.TASK_STATE_COMPLETED)],
      [task('t3'), status('t3', TaskState.TASK_STATE_COMPLETED)]
    ]);
    const asker = new AgentAsker(agents.connect);
    const renamed = { ...weather, card: card('Weather Agent', 'Now with tides.') };

    await asker.ask(weather, 'Lisbon?', 'trip-1', live());
    await asker.ask(weather, 'Rome?', 'trip-1', live());
    await asker.ask(renamed, 'Porto?', 'trip-1', live());

    expect(agents.connected).toEqual([weather.card, renamed.card]);
  });

  it("cancels the agent's task when the question is aborted", async () => {
    const caller = new AbortController();
    const agents = fakeAgents([[task('t1'), status('t1', TaskState.TASK_STATE_WORKING, 'Calling find_city')]]);
    const connect: ConnectAgent = async (agentCard) => {
      const client = await agents.connect(agentCard);
      return {
        ...client,
        sendMessageStream: async function* (params, options) {
          for await (const event of client.sendMessageStream(params, options)) {
            yield event;
            caller.abort();
          }
        }
      };
    };

    await expect(new AgentAsker(connect).ask(weather, 'Lisbon?', 'trip-1', caller.signal)).rejects.toThrow();
    expect(agents.cancelled).toEqual(['t1']);
  });

  it('forgets a removed agent: its next question starts a conversation of its own', async () => {
    const agents = fakeAgents([
      [task('t1'), status('t1', TaskState.TASK_STATE_INPUT_REQUIRED, 'Which Springfield?')],
      [task('t2'), status('t2', TaskState.TASK_STATE_COMPLETED)]
    ]);
    const asker = new AgentAsker(agents.connect);

    await asker.ask(weather, 'Springfield on Monday?', 'trip-1', live());
    asker.forget(weather.id);
    await asker.ask(weather, 'Illinois', 'trip-1', live());

    expect(agents.sent[1]?.message).toMatchObject({ contextId: '', taskId: '' });
    expect(agents.connected).toHaveLength(2);
  });
});
