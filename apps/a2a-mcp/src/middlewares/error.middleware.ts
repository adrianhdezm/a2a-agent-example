import type { ErrorRequestHandler } from 'express';
import createError from 'http-errors';
import type { HttpError } from 'http-errors';
import { ConflictError } from '../models/conflict-error.model.ts';
import { NotFoundError } from '../models/not-found-error.model.ts';

/** The HTTP error for an error: as it is, the data layer's domain errors as their statuses, or none for the unexpected. */
function asHttpError(err: unknown): HttpError | undefined {
  if (createError.isHttpError(err)) {
    return err;
  }
  if (err instanceof NotFoundError) {
    return createError(404, err.message, { expose: true });
  }
  if (err instanceof ConflictError) {
    return createError(409, err.message, { expose: true });
  }
  return undefined;
}

/** Answers every error of the gateway's own routes as `{ status: 'error', message }`, logged on the request's logger. */
export const errorHandler: ErrorRequestHandler = (err: unknown, req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const httpError = asHttpError(err);
  const status = httpError?.status ?? 500;
  const message = httpError?.expose ? httpError.message : 'Internal Server Error';
  if (status >= 500) {
    req.log.error({ err }, message);
  } else {
    req.log.warn({ err }, message);
  }
  res.status(status).json({ status: 'error', message });
};
