import type { NextFunction, Request, Response } from 'express';

/** `GET /health`: the gateway is up. It probes no agent: each is reached when its tool is called. */
export async function getHealth(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  } catch (err) {
    next(err);
  }
}
