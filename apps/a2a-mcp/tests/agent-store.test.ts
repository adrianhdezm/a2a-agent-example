import type { AgentCard } from '@a2a-js/sdk';
import { describe, expect, it } from 'vitest';
import { AgentStore, agentUrl } from '../src/agent-store.ts';
import { card } from './utils/fake-a2a.ts';

/** A resolver serving `cards` by URL, counting reads; a URL it does not know fails, as an unreachable agent does. */
function resolver(cards: Record<string, AgentCard>) {
  const reads: string[] = [];
  const resolveCard = (url: string) => {
    reads.push(url);
    const found = cards[url];
    return found === undefined ? Promise.reject(new Error(`unreachable: ${url}`)) : Promise.resolve(found);
  };
  return { reads, resolveCard };
}

describe('AgentStore', () => {
  it('stores URLs only, with the trailing slash an A2A card path resolves beneath', () => {
    const store = new AgentStore(['http://a/agents/weather', 'http://a/agents/weather/', 'http://b/'], {
      resolveCard: () => Promise.reject(new Error('no'))
    });

    expect(store.urls()).toEqual(['http://a/agents/weather/', 'http://b/']);
    expect(agentUrl('http://a/x')).toBe('http://a/x/');
  });

  it('reads each card for the agents, naming each tool from its card, in the order the URLs were added', async () => {
    const { resolveCard } = resolver({ 'http://w/': card('Weather Agent'), 'http://t/': card('Trip Planner') });
    const store = new AgentStore(['http://w/', 'http://t/'], { resolveCard });

    const agents = await store.agents();

    expect(agents.map(({ url, toolName, card: { name } }) => [url, name, toolName])).toEqual([
      ['http://w/', 'Weather Agent', 'ask_weather_agent'],
      ['http://t/', 'Trip Planner', 'ask_trip_planner']
    ]);
  });

  it('reads a card again only once it is older than the maximum age, so a changed card renames its tool', async () => {
    let now = 0;
    const cards: Record<string, AgentCard> = { 'http://w/': card('Weather Agent') };
    const { reads, resolveCard } = resolver(cards);
    const store = new AgentStore(['http://w/'], { resolveCard, maxAgeMs: 1000, now: () => now });

    await store.agents();
    now = 500;
    await store.agents();
    cards['http://w/'] = card('Forecast Agent');
    now = 1500;
    const agents = await store.agents();

    expect(reads).toHaveLength(2);
    expect(agents[0]?.toolName).toBe('ask_forecast_agent');
  });

  it('keeps the last good card of an agent that cannot be read now, and leaves out one never read', async () => {
    let now = 0;
    const cards: Record<string, AgentCard> = { 'http://w/': card('Weather Agent') };
    const { resolveCard } = resolver(cards);
    const store = new AgentStore(['http://w/', 'http://down/'], { resolveCard, maxAgeMs: 1000, now: () => now });

    await store.agents();
    delete cards['http://w/'];
    now = 5000;
    const agents = await store.agents();

    expect(agents.map(({ toolName }) => toolName)).toEqual(['ask_weather_agent']);
  });

  it('adds and removes agents by URL', async () => {
    const { resolveCard } = resolver({ 'http://w/': card('Weather Agent'), 'http://t/': card('Trip Planner') });
    const store = new AgentStore(['http://w/'], { resolveCard });

    store.add('http://t');
    store.remove('http://w/');

    expect((await store.agents()).map(({ toolName }) => toolName)).toEqual(['ask_trip_planner']);
  });
});
