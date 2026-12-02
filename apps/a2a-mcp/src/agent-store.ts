import type { AgentCard } from '@a2a-js/sdk';
import { DefaultAgentCardResolver } from '@a2a-js/sdk/client';
import { uniqueToolNames } from './tool-names.ts';

/** Reads an agent's card from its URL: the A2A SDK's resolver, unless a test hands in its own. */
export type ResolveCard = (url: string) => Promise<AgentCard>;

/** An agent the gateway can ask: its URL, its card as last read, and the tool name its card gives it. */
export interface KnownAgent {
  url: string;
  card: AgentCard;
  toolName: string;
}

export interface AgentStoreOptions {
  resolveCard?: ResolveCard;
  /** How long a card read stays fresh before the next use reads it again. */
  maxAgeMs?: number;
  now?: () => number;
}

/** A card as last read, and when; `card` stays undefined until a read succeeds. */
interface Entry {
  card?: AgentCard;
  readAt?: number;
}

const defaultResolveCard: ResolveCard = (url) => new DefaultAgentCardResolver().resolve(url);

/**
 * An agent URL with the trailing slash the A2A SDK resolves the card path beneath, so `…/agents/weather` and
 * `…/agents/weather/` are one agent.
 */
export function agentUrl(url: string): string {
  return url.endsWith('/') ? url : `${url}/`;
}

/**
 * The agents the gateway offers. It stores only their URLs: everything else (name, description, skills, endpoint) is
 * read from each agent's card, the source of truth, and read again once it is older than `maxAgeMs`. A card that cannot
 * be read keeps its last good read; an agent whose card was never read is left out until it can be.
 */
export class AgentStore {
  readonly #entries = new Map<string, Entry>();
  readonly #resolveCard: ResolveCard;
  readonly #maxAgeMs: number;
  readonly #now: () => number;

  constructor(urls: readonly string[], { resolveCard = defaultResolveCard, maxAgeMs = 60_000, now = Date.now }: AgentStoreOptions = {}) {
    this.#resolveCard = resolveCard;
    this.#maxAgeMs = maxAgeMs;
    this.#now = now;
    for (const url of urls) {
      this.add(url);
    }
  }

  add(url: string): void {
    const key = agentUrl(url);
    if (!this.#entries.has(key)) {
      this.#entries.set(key, {});
    }
  }

  remove(url: string): void {
    this.#entries.delete(agentUrl(url));
  }

  urls(): string[] {
    return [...this.#entries.keys()];
  }

  /** The agents whose cards could be read, in the order their URLs were added, with fresh cards and unique tool names. */
  async agents(): Promise<KnownAgent[]> {
    const entries = [...this.#entries];
    await Promise.all(entries.map(([url, entry]) => this.#refresh(url, entry)));
    const known = entries.flatMap(([url, { card }]) => (card === undefined ? [] : [{ url, card }]));
    const names = uniqueToolNames(known.map(({ card }) => card.name));
    return known.map((agent, index) => ({ ...agent, toolName: names[index] ?? '' }));
  }

  async #refresh(url: string, entry: Entry): Promise<void> {
    const now = this.#now();
    if (entry.readAt !== undefined && now - entry.readAt < this.#maxAgeMs) {
      return;
    }
    try {
      entry.card = await this.#resolveCard(url);
      entry.readAt = now;
    } catch {
      // Unreachable for now: keep the last good card, if any, and try again on the next use.
    }
  }
}
