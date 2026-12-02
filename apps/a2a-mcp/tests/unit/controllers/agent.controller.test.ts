import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAgent, deleteAgent, getAgent, listAgents } from '../../../src/controllers/agent.controller.ts';
import { AgentDao } from '../../../src/daos/agent.dao.ts';
import type { McpGateway } from '../../../src/gateways/mcp.gateway.ts';
import type { AppContext } from '../../../src/models/app-context.model.ts';
import { NotFoundError } from '../../../src/models/not-found-error.model.ts';
import { card } from '../../utils/fake-a2a.ts';
import { mockNext, mockRequest, mockResponse } from '../../utils/http-mocks.ts';

const weatherUrl = 'http://weather/agents/weather/';
const weatherCard = card('Weather Agent', 'Answers questions about the weather.');

let context: AppContext;
let gateway: { addAgent: ReturnType<typeof vi.fn>; removeAgent: ReturnType<typeof vi.fn> };

beforeEach(() => {
  gateway = { addAgent: vi.fn(), removeAgent: vi.fn() };
  context = {
    agents: new AgentDao({ now: () => new Date('2026-12-01T10:00:00.000Z') }),
    readCard: vi.fn((url: string) => (url === weatherUrl ? Promise.resolve(weatherCard) : Promise.reject(new Error('unreachable')))),
    gateway: gateway as unknown as McpGateway
  };
});

const weatherView = {
  id: expect.any(String) as unknown,
  url: weatherUrl,
  name: 'Weather Agent',
  description: 'Answers questions about the weather.',
  toolName: 'ask_weather_agent',
  registeredAt: '2026-12-01T10:00:00.000Z',
  cardReadAt: '2026-12-01T10:00:00.000Z'
};

describe('agent.controller', () => {
  describe('createAgent', () => {
    it('registers the agent from its card, adds its tool to the gateway, and answers 201 with where it is', async () => {
      const { res, status, location, json } = mockResponse();

      await createAgent(mockRequest({ method: 'POST', body: { url: 'http://weather/agents/weather' }, context }), res, mockNext());

      const [agent] = (await context.agents.list({ filter: {}, sortField: 'registeredAt', sortDirection: 'ASC', page: 1, pageSize: 20 }))
        .items;
      expect(context.readCard).toHaveBeenCalledWith(weatherUrl);
      expect(gateway.addAgent).toHaveBeenCalledWith(agent);
      expect(status).toHaveBeenCalledWith(201);
      expect(location).toHaveBeenCalledWith(`/agents/${String(agent?.id)}`);
      expect(json).toHaveBeenCalledWith(weatherView);
    });

    it.each([
      ['no body', undefined],
      ['no URL', {}],
      ['a URL that is not http', { url: 'ftp://weather/' }],
      ['an unknown field', { url: weatherUrl, name: 'Weather' }]
    ])('answers %s with a 400, reading no card', async (_case, body) => {
      const next = mockNext();

      await createAgent(mockRequest({ method: 'POST', body, context }), mockResponse().res, next);

      expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 400, expose: true }));
      expect(context.readCard).not.toHaveBeenCalled();
    });

    it('answers a URL whose card cannot be read with a 422, storing nothing', async () => {
      const next = mockNext();

      await createAgent(mockRequest({ method: 'POST', body: { url: 'http://nowhere/' }, context }), mockResponse().res, next);

      expect(next).toHaveBeenCalledWith(
        expect.objectContaining({ status: 422, expose: true, message: 'No A2A agent card could be read at http://nowhere/' })
      );
      expect(gateway.addAgent).not.toHaveBeenCalled();
    });
  });

  describe('listAgents', () => {
    it('answers a page of agents in the list format', async () => {
      await context.agents.create({ url: weatherUrl, toolName: 'ask_weather_agent', card: weatherCard });
      const { res, json } = mockResponse();

      await listAgents(mockRequest({ query: { filter: '{"name":"Weather Agent"}', pageSize: '5' }, context }), res, mockNext());

      expect(json).toHaveBeenCalledWith({ items: [weatherView], total: 1, page: 1, pageSize: 5, totalPages: 1 });
    });

    it.each([
      ['a filter that is not JSON', { filter: '{name' }],
      ['a filter on an unknown field', { filter: '{"skills":"x"}' }],
      ['an unknown sort field', { sortField: 'card' }],
      ['a page size over 100', { pageSize: '101' }],
      ['an unknown parameter', { limit: '5' }]
    ])('answers %s with a 400', async (_case, query) => {
      const next = mockNext();

      await listAgents(mockRequest({ query, context }), mockResponse().res, next);

      expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 400, expose: true }));
    });
  });

  describe('getAgent', () => {
    it('answers the agent', async () => {
      const agent = await context.agents.create({ url: weatherUrl, toolName: 'ask_weather_agent', card: weatherCard });
      const { res, json } = mockResponse();

      await getAgent(mockRequest({ params: { id: agent.id }, context }), res, mockNext());

      expect(json).toHaveBeenCalledWith(weatherView);
    });

    it('answers an id that is not a UUID with a 400', async () => {
      const next = mockNext();

      await getAgent(mockRequest({ params: { id: 'weather' }, context }), mockResponse().res, next);

      expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 400, expose: true }));
    });

    it("hands on the store's NotFoundError for an unknown agent", async () => {
      const next = mockNext();

      await getAgent(mockRequest({ params: { id: crypto.randomUUID() }, context }), mockResponse().res, next);

      expect(next).toHaveBeenCalledWith(expect.any(NotFoundError));
    });
  });

  describe('deleteAgent', () => {
    it('removes the agent and its tool, and answers 204 with no body', async () => {
      const agent = await context.agents.create({ url: weatherUrl, toolName: 'ask_weather_agent', card: weatherCard });
      const { res, status, end } = mockResponse();

      await deleteAgent(mockRequest({ method: 'DELETE', params: { id: agent.id }, context }), res, mockNext());

      await expect(context.agents.get({ id: agent.id })).rejects.toThrow(NotFoundError);
      expect(gateway.removeAgent).toHaveBeenCalledWith(agent.id);
      expect(status).toHaveBeenCalledWith(204);
      expect(end).toHaveBeenCalledWith();
    });

    it('hands on a NotFoundError for an unknown agent, removing no tool', async () => {
      const next = mockNext();

      await deleteAgent(mockRequest({ method: 'DELETE', params: { id: crypto.randomUUID() }, context }), mockResponse().res, next);

      expect(next).toHaveBeenCalledWith(expect.any(NotFoundError));
      expect(gateway.removeAgent).not.toHaveBeenCalled();
    });
  });
});
