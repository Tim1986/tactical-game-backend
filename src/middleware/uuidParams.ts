import type { Router, Request, Response, NextFunction } from 'express';
import { sendError } from '../utils/response.js';

/** RFC 4122-shaped (any version): what Postgres accepts for a uuid column. */
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);

/**
 * AUD-A29: route params that hit a uuid column must be uuids, or Postgres throws
 * `invalid input syntax for type uuid` and the client gets a 500. Registers
 * router.param guards so every route using `:name` answers 400 instead.
 */
export function guardUuidParams(router: Router, ...names: string[]): void {
  for (const name of names) {
    router.param(name, (req: Request, res: Response, next: NextFunction, value: unknown) => {
      if (!isUuid(value)) { sendError(res, 400, 'INVALID_ID', `Invalid ${name}`); return; }
      next();
    });
  }
}
