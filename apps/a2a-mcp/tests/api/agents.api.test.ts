import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { card } from '../utils/fake-a2a.ts';
import { serveTestApp } from '../utils/test-app.ts';
import type { TestApp } from '../utils/test-app.ts';

const weatherUrl = 'http://weather/agents/weather/';

let app: TestApp;

beforeEach(async () => {
  app = await serveTestApp({ cards: { [weatherUrl]: card('Weather Agent', 'Answers questions about the weather.') } });
});

afterEach(async () => {
  await app.close();
});

const registered = {
  id: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown,
  url: weatherUrl,
  name: 'Weather Agent',
  description: 'Answers questions about the weather.',
  toolName: 'ask_weather_agent',
  registeredAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) as unknown,
  cardReadAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) as unknown
};

describe('/agents', () => {
  it('registers an agent from its URL, and answers it with where it is', async () => {
    const response = await fetch(`${app.baseUrl}/agents`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'http://weather/agents/weather' })
    });
    const body = (await response.json()) as { id: string };

    expect(response.status).toBe(201);
    expect(response.headers.get('location')).toBe(`/agents/${body.id}`);
    expect(body).toEqual(registered);
  });

  it('lists, reads and deletes a registered agent', async () => {
    const { body } = await app.register(weatherUrl);
    const id = String(body.id);

    const list = await fetch(`${app.baseUrl}/agents?pageSize=10`);
    const one = await fetch(`${app.baseUrl}/agents/${id}`);
    const deleted = await fetch(`${app.baseUrl}/agents/${id}`, { method: 'DELETE' });
    const gone = await fetch(`${app.baseUrl}/agents/${id}`);

    expect(await list.json()).toEqual({ items: [registered], total: 1, page: 1, pageSize: 10, totalPages: 1 });
    expect(await one.json()).toEqual(registered);
    expect(deleted.status).toBe(204);
    expect(await deleted.text()).toBe('');
    expect(gone.status).toBe(404);
  });

  it('refuses a URL already registered with a 409', async () => {
    await app.register(weatherUrl);

    const again = await app.register(weatherUrl);

    expect(again).toEqual({ status: 409, body: { status: 'error', message: `An agent is already registered at ${weatherUrl}` } });
  });

  it('refuses a URL without a readable card with a 422', async () => {
    const result = await app.register('http://nowhere/');

    expect(result).toEqual({ status: 422, body: { status: 'error', message: 'No A2A agent card could be read at http://nowhere/' } });
  });

  it('answers malformed JSON with a 400', async () => {
    const response = await fetch(`${app.baseUrl}/agents`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"url":'
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ status: 'error' });
  });

  it('answers a body over 100 kB with a 413', async () => {
    const response = await fetch(`${app.baseUrl}/agents`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: `http://weather/${'x'.repeat(110_000)}` })
    });

    expect(response.status).toBe(413);
  });

  it('answers a path the gateway does not serve with a 404 in the standard error shape', async () => {
    const response = await fetch(`${app.baseUrl}/agents`, { method: 'PUT' });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ status: 'error', message: 'Not Found: PUT /agents' });
  });
});
