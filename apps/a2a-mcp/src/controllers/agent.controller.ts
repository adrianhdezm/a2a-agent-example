import type { AgentCard } from '@a2a-js/sdk';
import type { NextFunction, Request, Response } from 'express';
import createError from 'http-errors';
import { z } from 'zod';
import { toolNameFor } from '../helpers/tool-name.helper.ts';
import { agentParamsSchema, createAgentBodySchema, listAgentsQuerySchema } from '../models/agent.model.ts';
import type { Agent } from '../models/agent.model.ts';

/** An agent as the API answers it: what its card says now, and the tool it is offered as. */
function agentView({ id, url, toolName, card, registeredAt, cardReadAt }: Agent) {
  return {
    id,
    url,
    name: card.name,
    description: card.description,
    toolName,
    registeredAt: registeredAt.toISOString(),
    cardReadAt: cardReadAt.toISOString()
  };
}

/** `GET /agents`: the registered agents, a page at a time. */
export async function listAgents(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const query = listAgentsQuerySchema.safeParse(req.query);
    if (!query.success) {
      throw createError(400, `Invalid query: ${z.prettifyError(query.error)}`, { expose: true, cause: query.error });
    }
    const page = await req.app.locals.context.agents.list(query.data);
    res.json({ ...page, items: page.items.map(agentView) });
  } catch (err) {
    next(err);
  }
}

/** `GET /agents/:id`: one registered agent. */
export async function getAgent(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const params = agentParamsSchema.safeParse(req.params);
    if (!params.success) {
      throw createError(400, `Invalid agent id: ${z.prettifyError(params.error)}`, { expose: true, cause: params.error });
    }
    const agent = await req.app.locals.context.agents.get(params.data);
    res.json(agentView(agent));
  } catch (err) {
    next(err);
  }
}

/**
 * `POST /agents`: registers the A2A agent at a URL. Its card is read first, so only a reachable A2A agent is stored, and
 * its tool, named from the card, is added to every open MCP session.
 */
export async function createAgent(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = createAgentBodySchema.safeParse(req.body);
    if (!body.success) {
      throw createError(400, `Invalid agent: ${z.prettifyError(body.error)}`, { expose: true, cause: body.error });
    }
    const { url } = body.data;
    const { agents, readCard, gateway } = req.app.locals.context;
    let card: AgentCard;
    try {
      card = await readCard(url);
    } catch (cause) {
      throw createError(422, `No A2A agent card could be read at ${url}`, { expose: true, cause });
    }
    const agent = await agents.create({ url, toolName: toolNameFor(card.name), card });
    gateway.addAgent(agent);
    res.status(201).location(`/agents/${agent.id}`).json(agentView(agent));
  } catch (err) {
    next(err);
  }
}

/** `DELETE /agents/:id`: removes a registered agent, and its tool from every open MCP session. */
export async function deleteAgent(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const params = agentParamsSchema.safeParse(req.params);
    if (!params.success) {
      throw createError(400, `Invalid agent id: ${z.prettifyError(params.error)}`, { expose: true, cause: params.error });
    }
    const { agents, gateway } = req.app.locals.context;
    await agents.delete(params.data);
    gateway.removeAgent(params.data.id);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}
