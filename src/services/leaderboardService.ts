import { FABLE_PLAYER_ID } from '../game/initialState.js';
import { query } from '../db/pool.js';

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  username: string;
  elo: number;
  winCount: number;
  matchCount: number;
  snapshotDate: string; // ISO date of snapshot
}

// ---------------------------------------------------------------
// Get the most recent daily snapshot (top 10)
// Falls back to live query if no snapshot exists yet.
// ---------------------------------------------------------------
/**
 * pg returns TIMESTAMP columns as Date objects, not strings. This row type used
 * to declare `snapshotted_at: string`, which the compiler believed, so
 * `.split('T')` shipped and threw `r.snapshotted_at.split is not a function` on
 * every call. Because the only caller is a fire-and-forget achievement check,
 * that surfaced as the whole server dying after each completed match. Accept
 * both shapes and normalise.
 */
export function isoDate(v: Date | string): string {
  return (v instanceof Date ? v.toISOString() : String(v)).split('T')[0];
}

export async function getLeaderboard(): Promise<LeaderboardEntry[]> {
  // Try latest snapshot first
  const snapshotResult = await query<{
    rank: number; user_id: string; username: string; elo: number;
    win_count: number; match_count: number; snapshotted_at: Date | string;
  }>(
    `SELECT rank, user_id, username, elo, win_count, match_count, snapshotted_at
     FROM leaderboard_snapshots
     WHERE snapshotted_at = (SELECT MAX(snapshotted_at) FROM leaderboard_snapshots)
     ORDER BY rank ASC
     LIMIT 10`
  );

  if (snapshotResult.rows.length > 0) {
    return snapshotResult.rows.map((r) => ({
      rank: r.rank,
      userId: r.user_id,
      username: r.username,
      elo: r.elo,
      winCount: r.win_count,
      matchCount: r.match_count,
      snapshotDate: isoDate(r.snapshotted_at),
    }));
  }

  // No snapshot yet — fall back to live query
  const liveResult = await query<{
    id: string; username: string; elo: number; win_count: number; match_count: number;
  }>(
    `SELECT u.id, u.username, u.elo,
            COUNT(CASE WHEN (m.winner_id = u.id) THEN 1 END)::int AS win_count,
            COUNT(m.id)::int AS match_count
     FROM users u
     LEFT JOIN matches m ON (m.player_one_id = u.id OR m.player_two_id = u.id)
       AND m.status = 'completed'
     WHERE u.deleted_at IS NULL AND u.id <> $1
     GROUP BY u.id
     HAVING COUNT(m.id) > 0
     ORDER BY u.elo DESC, u.id
     LIMIT 10`,
    [FABLE_PLAYER_ID]
  );

  return liveResult.rows.map((r, i) => ({
    rank: i + 1,
    userId: r.id,
    username: r.username,
    elo: r.elo,
    winCount: r.win_count,
    matchCount: r.match_count,
    snapshotDate: new Date().toISOString().split('T')[0],
  }));
}

// ---------------------------------------------------------------
// Refresh snapshot — called by daily cron job
// ---------------------------------------------------------------
export async function refreshLeaderboardSnapshot(): Promise<void> {
  // Single parameterised INSERT ... SELECT (audit S6: no hand-built SQL).
  await query(
    `INSERT INTO leaderboard_snapshots (snapshotted_at, rank, user_id, username, elo, win_count, match_count)
     SELECT $1::timestamptz, ROW_NUMBER() OVER (ORDER BY t.elo DESC, t.id), t.id, t.username, t.elo, t.win_count, t.match_count
     FROM (
       SELECT u.id, u.username, u.elo,
              COUNT(CASE WHEN (m.winner_id = u.id) THEN 1 END)::int AS win_count,
              COUNT(m.id)::int AS match_count
       FROM users u
       LEFT JOIN matches m ON (m.player_one_id = u.id OR m.player_two_id = u.id)
         AND m.status = 'completed'
       WHERE u.deleted_at IS NULL AND u.id <> $2
       GROUP BY u.id
       HAVING COUNT(m.id) > 0
       ORDER BY u.elo DESC, u.id
       LIMIT 10
     ) t`,
    [new Date().toISOString(), FABLE_PLAYER_ID]
  );
}

// ---------------------------------------------------------------
// Check if a user is in the current top 10 (for achievements)
// ---------------------------------------------------------------
export async function isUserInTopN(userId: string, n: number): Promise<boolean> {
  const board = await getLeaderboard();
  return board.slice(0, n).some((e) => e.userId === userId);
}
