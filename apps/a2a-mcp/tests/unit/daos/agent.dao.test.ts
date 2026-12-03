import { beforeEach, describe, expect, it } from 'vitest';
import { AgentDao } from '../../../src/daos/agent.dao.ts';
import type { ListAgentsInput } from '../../../src/models/agent.model.ts';
import { ConflictError } from '../../../src/models/conflict-error.model.ts';
import { NotFoundError } from '../../../src/models/not-found-error.model.ts';
import { card } from '../../utils/fake-a2a.ts';

const firstListing: ListAgentsInput = { filter: {}, sortField: 'registeredAt', sortDirection: 'ASC', page: 1, pageSize: 20 };

let clock: number;
let dao: AgentDao;

beforeEach(() => {
  clock = Date.parse('2026-12-01T10:00:00.000Z');
  dao = new AgentDao({ now: () => new Date(clock) });
});

function register(name: string, url = `http://${name.toLowerCase()}/`) {
  clock += 1000;
  return dao.create({ url, toolName: `ask_${name.toLowerCase()}`, card: card(name) });
}

describe('AgentDao', () => {
  it('creates an agent with an id and both dates set to now, and gets it by id', async () => {
    const created = await register('Weather');

    expect(created).toMatchObject({
      url: 'http://weather/',
      toolName: 'ask_weather',
      registeredAt: new Date(clock),
      cardReadAt: new Date(clock)
    });
    expect(await dao.get({ id: created.id })).toEqual(created);
  });

  it.each([
    ['URL', 'http://weather/', 'Other', 'An agent is already registered at http://weather/'],
    ['tool name', 'http://elsewhere/', 'Weather', 'The tool name ask_weather is taken by the agent at http://weather/']
  ])('refuses a second agent with the same %s', async (_case, url, name, message) => {
    await register('Weather');

    await expect(dao.create({ url, toolName: `ask_${name.toLowerCase()}`, card: card(name) })).rejects.toThrow(new ConflictError(message));
  });

  it('stores a new card read with its time, keeping the URL and the tool name', async () => {
    const created = await register('Weather');
    clock += 60_000;

    const updated = await dao.update({ id: created.id, card: card('Weather & Tides') });

    expect(updated).toEqual({ ...created, card: card('Weather & Tides'), cardReadAt: new Date(clock) });
  });

  it('deletes an agent', async () => {
    const created = await register('Weather');

    await dao.delete({ id: created.id });

    await expect(dao.get({ id: created.id })).rejects.toThrow(NotFoundError);
  });

  it.each([
    ['get', () => dao.get({ id: 'missing' })],
    ['update', () => dao.update({ id: 'missing', card: card('X') })],
    ['delete', () => dao.delete({ id: 'missing' })]
  ])('throws a NotFoundError to %s an unknown id', async (_case, act) => {
    await expect(act()).rejects.toThrow(new NotFoundError('No agent with id missing'));
  });

  it('lists in registration order by default, a page at a time', async () => {
    await register('Weather');
    await register('Trip');
    await register('Alpha');

    const page = await dao.list({ ...firstListing, pageSize: 2, page: 2 });

    expect(page).toMatchObject({ total: 3, page: 2, pageSize: 2, totalPages: 2 });
    expect(page.items.map(({ toolName }) => toolName)).toEqual(['ask_alpha']);
  });

  it('sorts by a field in either direction, and filters by exact values', async () => {
    await register('Weather');
    await register('Trip');
    await register('Alpha');

    const sorted = await dao.list({ ...firstListing, sortField: 'name', sortDirection: 'DESC' });
    const filtered = await dao.list({ ...firstListing, filter: { name: 'Trip' } });

    expect(sorted.items.map(({ card: { name } }) => name)).toEqual(['Weather', 'Trip', 'Alpha']);
    expect(filtered.items.map(({ url }) => url)).toEqual(['http://trip/']);
  });

  it('hands out copies, so a caller cannot change what is stored', async () => {
    const created = await register('Weather');

    created.toolName = 'changed';

    expect((await dao.get({ id: created.id })).toolName).toBe('ask_weather');
  });
});
