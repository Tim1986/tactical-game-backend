import type { Router } from 'express';
/** RFC 4122-shaped (any version): what Postgres accepts for a uuid column. */
export declare const UUID_RE: RegExp;
export declare const isUuid: (v: unknown) => v is string;
/**
 * AUD-A29: route params that hit a uuid column must be uuids, or Postgres throws
 * `invalid input syntax for type uuid` and the client gets a 500. Registers
 * router.param guards so every route using `:name` answers 400 instead.
 */
export declare function guardUuidParams(router: Router, ...names: string[]): void;
//# sourceMappingURL=uuidParams.d.ts.map