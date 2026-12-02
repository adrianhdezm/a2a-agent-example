import cors from 'cors';
import express from 'express';
import type { Express } from 'express';
import { pinoHttp } from 'pino-http';
import { createAgent, deleteAgent, getAgent, listAgents } from './controllers/agent.controller.ts';
import { getHealth } from './controllers/health.controller.ts';
import { logger } from './logger.ts';
import { errorHandler } from './middlewares/error.middleware.ts';
import { notFoundHandler } from './middlewares/not-found.middleware.ts';
import type { AppContext } from './models/app-context.model.ts';

/**
 * The Express app: the agent registry under `/agents`, the registered agents as MCP tools at `/mcp`, `GET /health`, and
 * a 404 in the standard shape for anything else.
 */
export function createApp(context: AppContext): Express {
  const app = express();
  app.locals.context = context;

  app.use(pinoHttp({ logger }));
  app.use(cors());

  // MCP is the SDK's own handler, with no controller in front, mounted ahead of express.json(): the transport reads its
  // own body and answers as the MCP spec says. All methods: POST for messages, GET for the event stream, DELETE to end.
  app.all('/mcp', (req, res, next) => {
    context.gateway.handle(req, res).catch(next);
  });

  app.use(express.json());
  app.get('/health', getHealth);
  app.get('/agents', listAgents);
  app.post('/agents', createAgent);
  app.get('/agents/:id', getAgent);
  app.delete('/agents/:id', deleteAgent);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
