import type { AgentCard } from '@a2a-js/sdk';
import { z } from 'zod';

/**
 * A registered agent: its URL, the tool name it was given when registered, and its card as last read. The card is the
 * source of truth for everything else (name, description, skills, endpoint), and is read again once it is old.
 */
export interface Agent {
  id: string;
  url: string;
  toolName: string;
  card: AgentCard;
  registeredAt: Date;
  cardReadAt: Date;
}

/** The fields an agent list can be sorted by. */
export const agentSortFields = ['name', 'toolName', 'url', 'registeredAt'] as const;

/** `POST /agents`: only the agent's URL, with the trailing slash the A2A SDK resolves the card path beneath. */
export const createAgentBodySchema = z.strictObject({
  url: z.url({ protocol: /^https?$/ }).transform((url) => (url.endsWith('/') ? url : `${url}/`))
});

/** `GET /agents/:id`, `DELETE /agents/:id`. */
export const agentParamsSchema = z.strictObject({ id: z.uuid() });

/** What an agent list can be filtered by: exact values. */
export const agentFilterSchema = z.strictObject({
  name: z.string().optional(),
  toolName: z.string().optional(),
  url: z.string().optional()
});

/** `GET /agents`: the list format every list speaks, with a JSON filter. */
export const listAgentsQuerySchema = z.strictObject({
  filter: z
    .string()
    .transform((text, context) => {
      try {
        const value: unknown = JSON.parse(text);
        return value;
      } catch {
        context.addIssue({ code: 'custom', message: 'filter must be JSON' });
        return z.NEVER;
      }
    })
    .pipe(agentFilterSchema)
    .default({}),
  sortField: z.enum(agentSortFields).default('registeredAt'),
  sortDirection: z.enum(['ASC', 'DESC']).default('ASC'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20)
});

export type ListAgentsInput = z.output<typeof listAgentsQuerySchema>;

export interface CreateAgentInput {
  url: string;
  toolName: string;
  card: AgentCard;
}

export interface UpdateAgentInput {
  id: string;
  card: AgentCard;
}
