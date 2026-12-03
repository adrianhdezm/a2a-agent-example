import type { AgentCard } from '@a2a-js/sdk';
import { DefaultAgentCardResolver } from '@a2a-js/sdk/client';

/** Reads an agent's card from its URL; a test hands in its own. */
export type ReadAgentCard = (url: string) => Promise<AgentCard>;

/** The A2A SDK's resolver: the card at `.well-known/agent-card.json` beneath the URL, checked as an A2A 1.0 card. */
export const readAgentCard: ReadAgentCard = (url) => new DefaultAgentCardResolver().resolve(url);
