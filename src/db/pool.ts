import { Pool, PoolClient } from 'pg';
import { config } from '../config/index.js';
import { logger } from '../utils/logger.js';
import { captureError } from '../observability/sentry.js';
import { beginAfterCommit, flushAfterCommit, discardAfterCommit } from './afterCommit.js';

// Single shared pool — never create more than one.
export const pool = new Pool({
  connectionString: config.db.url,
  max: 20,                  // max connections in pool
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

pool.on('error', (err: Error) => {
  logger.error({ err }, 'Unexpected error on idle database client');
  captureError(err, { kind: 'pgPoolIdle' });
});

// Convenience wrapper: run a single query from the pool
export async function query<T extends object = Record<string, unknown>>(
  text: string,
  params?: unknown[]
): Promise<import('pg').QueryResult<T>> {
  const start = Date.now();
  const result = await pool.query<T>(text, params);
  const duration = Date.now() - start;

  logger.debug({ query: text, duration, rows: result.rowCount }, 'Executed query');
  return result;
}

// Convenience wrapper: run multiple queries in a transaction
export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    beginAfterCommit(client);
    const result = await fn(client);
    await client.query('COMMIT');
    flushAfterCommit(client);
    return result;
  } catch (err) {
    discardAfterCommit(client);
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Cheap liveness probe for GET /health: SELECT 1, failing after `timeoutMs`
 * so a hung pool answers 503 quickly instead of hanging the monitor.
 */
export async function pingDatabase(timeoutMs = 2000): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), timeoutMs); });
  const ping = pool.query('SELECT 1').then(() => true, () => false);
  try { return await Promise.race([ping, timeout]); } finally { clearTimeout(timer); }
}

// Health check — used on startup and by health endpoint
export async function checkDatabaseConnection(): Promise<void> {
  const result = await query<{ now: string }>('SELECT NOW()');
  logger.info({ time: result.rows[0].now }, 'Database connection verified');
}
