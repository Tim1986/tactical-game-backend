"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isoDate = isoDate;
exports.getLeaderboard = getLeaderboard;
exports.refreshLeaderboardSnapshot = refreshLeaderboardSnapshot;
exports.isUserInTopN = isUserInTopN;
const initialState_js_1 = require("../game/initialState.js");
const pool_js_1 = require("../db/pool.js");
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
function isoDate(v) {
    return (v instanceof Date ? v.toISOString() : String(v)).split('T')[0];
}
async function getLeaderboard() {
    // Try latest snapshot first
    const snapshotResult = await (0, pool_js_1.query)(`SELECT rank, user_id, username, elo, win_count, match_count, snapshotted_at
     FROM leaderboard_snapshots
     WHERE snapshotted_at = (SELECT MAX(snapshotted_at) FROM leaderboard_snapshots)
     ORDER BY rank ASC
     LIMIT 10`);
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
    const liveResult = await (0, pool_js_1.query)(`SELECT u.id, u.username, u.elo,
            COUNT(CASE WHEN (m.winner_id = u.id) THEN 1 END)::int AS win_count,
            COUNT(m.id)::int AS match_count
     FROM users u
     LEFT JOIN matches m ON (m.player_one_id = u.id OR m.player_two_id = u.id)
       AND m.status = 'completed'
     WHERE u.deleted_at IS NULL AND u.id <> $1
     GROUP BY u.id
     HAVING COUNT(m.id) > 0
     ORDER BY u.elo DESC, u.id
     LIMIT 10`, [initialState_js_1.FABLE_PLAYER_ID]);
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
async function refreshLeaderboardSnapshot() {
    // Single parameterised INSERT ... SELECT (audit S6: no hand-built SQL).
    await (0, pool_js_1.query)(`INSERT INTO leaderboard_snapshots (snapshotted_at, rank, user_id, username, elo, win_count, match_count)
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
     ) t`, [new Date().toISOString(), initialState_js_1.FABLE_PLAYER_ID]);
}
// ---------------------------------------------------------------
// Check if a user is in the current top 10 (for achievements)
// ---------------------------------------------------------------
async function isUserInTopN(userId, n) {
    const board = await getLeaderboard();
    return board.slice(0, n).some((e) => e.userId === userId);
}
//# sourceMappingURL=leaderboardService.js.map