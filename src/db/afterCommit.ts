import type { PoolClient } from 'pg';

/**
 * Side effects (pushes, achievement evaluation) that must only run once the
 * surrounding transaction has COMMITTED. withTransaction registers each client
 * it opens; onCommit queues work on it, flushed after COMMIT and dropped on
 * ROLLBACK. A client withTransaction did not open (tests, plain pool) runs the
 * work on the next tick, as before.
 */
const pending = new WeakMap<object, Array<() => void>>();

export function beginAfterCommit(client: object): void {
  pending.set(client, []);
}

export function onCommit(client: object | undefined, fn: () => void): void {
  const list = client ? pending.get(client) : undefined;
  if (list) list.push(fn);
  else setImmediate(fn);
}

export function flushAfterCommit(client: object): void {
  const list = pending.get(client) ?? [];
  pending.delete(client);
  for (const fn of list) setImmediate(fn);
}

export function discardAfterCommit(client: object): void {
  pending.delete(client);
}

export type { PoolClient };
