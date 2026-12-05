import { query } from '../db/pool.js';
import { logger } from '../utils/logger.js';

/**
 * Presence stamp (FRIENDS_DESIGN.md section 6). Called at the end of
 * requireAuth: at most one unawaited `last_active_at` write per user per
 * minute per server instance. Never throws, never delays the request.
 */
// N9: under the app's 60 s poll, so a poll is never swallowed by the throttle.
export const PRESENCE_WRITE_INTERVAL_MS = 45_000;
const PRUNE_AT = 10_000;
const PRUNE_AGE_MS = 5 * 60_000;

const lastWrite = new Map<string, number>();

export function touchPresence(userId: string, now: number = Date.now()): void {
  const prev = lastWrite.get(userId);
  if (prev !== undefined && now - prev < PRESENCE_WRITE_INTERVAL_MS) return;
  lastWrite.set(userId, now);
  if (lastWrite.size > PRUNE_AT) {
    for (const [id, t] of lastWrite) if (now - t > PRUNE_AGE_MS) lastWrite.delete(id);
  }
  try {
    query('/*presence:touch*/ UPDATE users SET last_active_at = NOW() WHERE id = $1 AND deleted_at IS NULL', [userId])
      ?.catch?.((err: unknown) => logger.warn({ err }, 'Presence stamp failed (non-fatal)'));
  } catch (err) {
    logger.warn({ err }, 'Presence stamp failed (non-fatal)');
  }
}

/** Test hook. */
export function _resetPresenceForTests(): void { lastWrite.clear(); }

export const ONLINE_WINDOW_MS = 3 * 60_000;
export type LastSeenBucket = 'hour' | 'today' | 'week' | 'older';

/**
 * Coarse presence for one friend. The server never returns a timestamp.
 * hour < 1 h, today < 24 h, week < 7 d, else older.
 */
export function presenceOf(
  lastActiveAt: string | Date | null,
  showOnline: boolean,
  now: number = Date.now(),
): { online: boolean; lastSeen: LastSeenBucket | null } {
  if (!showOnline) return { online: false, lastSeen: null };
  if (!lastActiveAt) return { online: false, lastSeen: 'older' };
  const age = now - new Date(lastActiveAt).getTime();
  if (age <= ONLINE_WINDOW_MS) return { online: true, lastSeen: null };
  if (age < 3_600_000) return { online: false, lastSeen: 'hour' };
  if (age < 86_400_000) return { online: false, lastSeen: 'today' };
  if (age < 7 * 86_400_000) return { online: false, lastSeen: 'week' };
  return { online: false, lastSeen: 'older' };
}
