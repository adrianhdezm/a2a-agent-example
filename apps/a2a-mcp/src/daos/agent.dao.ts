import { randomUUID } from 'node:crypto';
import type { Agent, CreateAgentInput, ListAgentsInput, UpdateAgentInput } from '../models/agent.model.ts';
import { ConflictError } from '../models/conflict-error.model.ts';
import { NotFoundError } from '../models/not-found-error.model.ts';
import type { Page } from '../models/page.model.ts';

/** The value an agent is sorted by, for each sort field. */
const sortValue = {
  name: (agent: Agent) => agent.card.name,
  toolName: (agent: Agent) => agent.toolName,
  url: (agent: Agent) => agent.url,
  registeredAt: (agent: Agent) => agent.registeredAt.toISOString()
};

/**
 * The registered agents, in memory: lost when the gateway restarts, like every other state in this project. A URL and a
 * tool name each belong to one agent. Records go out as copies, so a caller cannot change the store by accident.
 */
export class AgentDao {
  readonly #agents = new Map<string, Agent>();
  readonly #now: () => Date;

  constructor({ now = () => new Date() }: { now?: () => Date } = {}) {
    this.#now = now;
  }

  get({ id }: { id: string }): Promise<Agent> {
    const agent = this.#agents.get(id);
    if (agent === undefined) {
      return Promise.reject(new NotFoundError(`No agent with id ${id}`));
    }
    return Promise.resolve({ ...agent });
  }

  list({ filter, sortField, sortDirection, page, pageSize }: ListAgentsInput): Promise<Page<Agent>> {
    const direction = sortDirection === 'ASC' ? 1 : -1;
    const matching = [...this.#agents.values()]
      .filter(
        (agent) =>
          (filter.name === undefined || agent.card.name === filter.name) &&
          (filter.toolName === undefined || agent.toolName === filter.toolName) &&
          (filter.url === undefined || agent.url === filter.url)
      )
      .sort((a, b) => direction * sortValue[sortField](a).localeCompare(sortValue[sortField](b)) || a.id.localeCompare(b.id));
    const items = matching.slice((page - 1) * pageSize, page * pageSize).map((agent) => ({ ...agent }));
    return Promise.resolve({ items, total: matching.length, page, pageSize, totalPages: Math.ceil(matching.length / pageSize) });
  }

  create({ url, toolName, card }: CreateAgentInput): Promise<Agent> {
    for (const other of this.#agents.values()) {
      if (other.url === url) {
        return Promise.reject(new ConflictError(`An agent is already registered at ${url}`));
      }
      if (other.toolName === toolName) {
        return Promise.reject(new ConflictError(`The tool name ${toolName} is taken by the agent at ${other.url}`));
      }
    }
    const now = this.#now();
    const agent: Agent = { id: randomUUID(), url, toolName, card, registeredAt: now, cardReadAt: now };
    this.#agents.set(agent.id, agent);
    return Promise.resolve({ ...agent });
  }

  /** Stores a new read of the agent's card. Its URL and tool name never change. */
  update({ id, card }: UpdateAgentInput): Promise<Agent> {
    const agent = this.#agents.get(id);
    if (agent === undefined) {
      return Promise.reject(new NotFoundError(`No agent with id ${id}`));
    }
    agent.card = card;
    agent.cardReadAt = this.#now();
    return Promise.resolve({ ...agent });
  }

  delete({ id }: { id: string }): Promise<void> {
    if (!this.#agents.delete(id)) {
      return Promise.reject(new NotFoundError(`No agent with id ${id}`));
    }
    return Promise.resolve();
  }
}
