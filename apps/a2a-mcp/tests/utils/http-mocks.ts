import type { Request, Response } from 'express';
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import type { AppContext } from '../../src/models/app-context.model.ts';

export interface MockLog {
  readonly warn: Mock;
  readonly error: Mock;
}

export function mockLog(): MockLog {
  return { warn: vi.fn(), error: vi.fn() };
}

interface MockRequestOptions {
  log?: MockLog;
  method?: string;
  path?: string;
  params?: Record<string, string>;
  query?: Record<string, unknown>;
  body?: unknown;
  context?: Partial<AppContext>;
}

/** A request as a handler sees it: its method, path, params, query and body, its logger, and the app's context. */
export function mockRequest({
  log = mockLog(),
  method = 'GET',
  path = '/',
  params = {},
  query = {},
  body,
  context = {}
}: MockRequestOptions = {}): Request {
  return { log, method, path, params, query, body, app: { locals: { context } } } as unknown as Request;
}

export interface MockResponse {
  readonly res: Response;
  readonly status: Mock;
  readonly json: Mock;
  readonly location: Mock;
  readonly end: Mock;
}

export function mockResponse(headersSent = false): MockResponse {
  const spies = { status: vi.fn(), json: vi.fn(), location: vi.fn(), end: vi.fn() };
  const res = { ...spies, headersSent } as unknown as Response;
  for (const spy of Object.values(spies)) {
    spy.mockReturnValue(res);
  }
  return { res, ...spies };
}

export function mockNext(): Mock {
  return vi.fn();
}
