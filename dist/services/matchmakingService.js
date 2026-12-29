"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_ELO_SEARCH_RANGE = exports.QUEUE_MAX_AGE_HOURS = exports.TeamNotFoundError = exports.ActiveMatchExistsError = exports.NotInQueueError = exports.AlreadyInQueueError = void 0;
exports.enterQueue = enterQueue;
exports.leaveQueue = leaveQueue;
exports.getQueueStatus = getQueueStatus;
exports.runMatchmakingJob = runMatchmakingJob;
exports.runDeadlineEnforcer = runDeadlineEnforcer;
const pool_js_1 = require("../db/pool.js");
const matchService_js_1 = require("./matchService.js");
const notificationService_js_1 = require("./notificationService.js");
const index_js_1 = require("../config/index.js");
const logger_js_1 = require("../utils/logger.js");
const sentry_js_1 = require("../observability/sentry.js");
class AlreadyInQueueError extends Error {
    constructor() { super('You are already in the matchmaking queue'); this.name = 'AlreadyInQueueError'; }
}
exports.AlreadyInQueueError = AlreadyInQueueError;
class NotInQueueError extends Error {
    constructor() { super('You are not in the matchmaking queue'); this.name = 'NotInQueueError'; }
}
exports.NotInQueueError = NotInQueueError;
class ActiveMatchExistsError extends Error {
    constructor() { super('You already have an active match'); this.name = 'ActiveMatchExistsError'; }
}
exports.ActiveMatchExistsError = ActiveMatchExistsError;
class TeamNotFoundError extends Error {
    constructor() { super('Team not found'); this.name = 'TeamNotFoundError'; }
}
exports.TeamNotFoundError = TeamNotFoundError;
/** M9: queue rows older than this are dropped by the job (stale installs, closed apps). */
exports.QUEUE_MAX_AGE_HOURS = 48;
/** M9: the Elo search window stops widening here. */
exports.MAX_ELO_SEARCH_RANGE = 400;
async function enterQueue(userId, teamId, appVersion) {
    const teamResult = await (0, pool_js_1.query)('SELECT id FROM teams WHERE id = $1 AND user_id = $2 AND is_active = TRUE', [teamId, userId]);
    if (!teamResult.rows[0])
        throw new TeamNotFoundError();
    // Multiple simultaneous async games are allowed — no active-match restriction
    const userResult = await (0, pool_js_1.query)('SELECT elo FROM users WHERE id = $1', [userId]);
    const elo = userResult.rows[0]?.elo ?? 1200;
    // M9: re-entering REFRESHES the row (team, elo, range, version, timestamp)
    // instead of 409 — a row left over from an older install no longer strands
    // the player. AlreadyInQueueError is kept exported for callers/tests but no
    // longer thrown.
    await (0, pool_js_1.query)(`INSERT INTO matchmaking_queue (user_id, team_id, elo, elo_search_range, app_version) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (user_id) DO UPDATE SET team_id = EXCLUDED.team_id, elo = EXCLUDED.elo,
       elo_search_range = EXCLUDED.elo_search_range, app_version = EXCLUDED.app_version, entered_at = NOW()`, [userId, teamId, elo, index_js_1.config.game.matchmakingInitialRange, appVersion ?? null]);
    const posResult = await (0, pool_js_1.query)('SELECT COUNT(*) as count FROM matchmaking_queue WHERE elo BETWEEN $1 AND $2', [elo - 200, elo + 200]);
    const position = parseInt(posResult.rows[0].count, 10);
    logger_js_1.logger.info({ userId, teamId, elo, appVersion }, 'Player entered matchmaking queue');
    return { position };
}
async function leaveQueue(userId) {
    const result = await (0, pool_js_1.query)('DELETE FROM matchmaking_queue WHERE user_id = $1', [userId]);
    if (!result.rowCount || result.rowCount === 0)
        throw new NotInQueueError();
    logger_js_1.logger.info({ userId }, 'Player left matchmaking queue');
}
async function getQueueStatus(userId) {
    const result = await (0, pool_js_1.query)('SELECT * FROM matchmaking_queue WHERE user_id = $1', [userId]);
    const entry = result.rows[0];
    if (!entry)
        return { inQueue: false };
    const waitSeconds = Math.floor((Date.now() - new Date(entry.entered_at).getTime()) / 1000);
    return { inQueue: true, enteredAt: entry.entered_at, elo: entry.elo, searchRange: entry.elo_search_range, waitSeconds };
}
// M4: POST /matchmaking/challenge and sendChallenge were deleted (2026-12-03):
// unused by the app (it uses /challenges), created a match with no consent and
// the challenger's team on both sides.
async function runMatchmakingJob() {
    logger_js_1.logger.debug('Running matchmaking job');
    await (0, pool_js_1.withTransaction)(async (client) => {
        // M9: expire stale rows, rows whose team was deleted/transferred, and (when
        // the version gate is set) rows from a version that can no longer play.
        await client.query(`DELETE FROM matchmaking_queue WHERE entered_at < NOW() - ($1 || ' hours')::interval`, [String(exports.QUEUE_MAX_AGE_HOURS)]);
        await client.query(`DELETE FROM matchmaking_queue q WHERE NOT EXISTS (
         SELECT 1 FROM teams t WHERE t.id = q.team_id AND t.user_id = q.user_id AND t.is_active = TRUE)`);
        if (index_js_1.config.game.requiredAppVersion) {
            await client.query('DELETE FROM matchmaking_queue WHERE app_version IS DISTINCT FROM $1', [index_js_1.config.game.requiredAppVersion]);
        }
        const queueResult = await client.query('SELECT * FROM matchmaking_queue ORDER BY entered_at ASC FOR UPDATE SKIP LOCKED');
        const entries = queueResult.rows;
        if (entries.length < 2) {
            logger_js_1.logger.debug({ queueSize: entries.length }, 'Not enough players to match');
            return;
        }
        const matched = new Set();
        const created = [];
        for (let i = 0; i < entries.length; i++) {
            const p1 = entries[i];
            if (matched.has(p1.user_id))
                continue;
            for (let j = i + 1; j < entries.length; j++) {
                const p2 = entries[j];
                if (matched.has(p2.user_id))
                    continue;
                const p1Min = p1.elo - p1.elo_search_range;
                const p1Max = p1.elo + p1.elo_search_range;
                const p2Min = p2.elo - p2.elo_search_range;
                const p2Max = p2.elo + p2.elo_search_range;
                const versionMatch = p1.app_version === p2.app_version;
                if (p1Min <= p2Max && p2Min <= p1Max && versionMatch) {
                    // M6: one SAVEPOINT per pair, match INSERT on THIS transaction's
                    // client. A failure rolls back just this pair (match row included)
                    // and leaves the transaction usable; previously the INSERT
                    // committed on another connection and a later failure re-paired them.
                    await client.query('SAVEPOINT pair');
                    try {
                        const { matchId } = await (0, matchService_js_1.createMatch)(p1.user_id, p2.user_id, p1.team_id, p2.team_id, index_js_1.config.game.turnDeadlineHours, /* isRanked */ true, client);
                        await client.query('DELETE FROM matchmaking_queue WHERE user_id = ANY($1)', [[p1.user_id, p2.user_id]]);
                        await client.query('RELEASE SAVEPOINT pair');
                        matched.add(p1.user_id);
                        matched.add(p2.user_id);
                        created.push({ matchId, p1: p1.user_id, p2: p2.user_id });
                        break;
                    }
                    catch (err) {
                        await client.query('ROLLBACK TO SAVEPOINT pair');
                        if (err instanceof matchService_js_1.TeamUnitsMissingError) {
                            // A team that can never load: drop its row instead of failing every tick.
                            await client.query('DELETE FROM matchmaking_queue WHERE team_id = $1', [err.teamId]);
                            logger_js_1.logger.warn({ teamId: err.teamId }, 'Dropped queue row: team cannot be loaded');
                            const bad = p1.team_id === err.teamId ? p1 : p2;
                            matched.add(bad.user_id);
                            if (bad === p1)
                                break;
                            continue;
                        }
                        logger_js_1.logger.error({ err, p1: p1.user_id, p2: p2.user_id }, 'Failed to create match during matchmaking');
                        (0, sentry_js_1.captureError)(err, { msg: 'Failed to create match during matchmaking', p1: p1.user_id, p2: p2.user_id });
                    }
                }
            }
        }
        const unmatchedIds = entries.map((e) => e.user_id).filter((id) => !matched.has(id));
        if (unmatchedIds.length > 0) {
            await client.query('UPDATE matchmaking_queue SET elo_search_range = LEAST($3, elo_search_range + $1) WHERE user_id = ANY($2)', [index_js_1.config.game.matchmakingRangeIncrement, unmatchedIds, exports.MAX_ELO_SEARCH_RANGE]);
        }
        return created;
    }).then((created) => {
        // M13: notify only after COMMIT.
        for (const c of created ?? []) {
            logger_js_1.logger.info({ matchId: c.matchId, p1: c.p1, p2: c.p2 }, 'Match created by matchmaking');
            setImmediate(() => { void (0, notificationService_js_1.notifyMatchPlayers)(c.p1, c.p2, 'MATCH_FOUND', { matchId: c.matchId }); });
        }
        if (created && created.length > 0)
            logger_js_1.logger.info({ matchesCreated: created.length }, 'Matchmaking job complete');
    });
}
/**
 * M2/M3: lists expired matches only; each is completed by matchService.timeoutMatch
 * under the row lock, re-checked, through finalizeMatch (Elo/XP/analytics).
 */
async function runDeadlineEnforcer() {
    logger_js_1.logger.debug('Running deadline enforcer');
    const expiredMatches = await (0, pool_js_1.query)('SELECT id FROM matches WHERE status = $1 AND turn_deadline IS NOT NULL AND turn_deadline < NOW()', ['active']);
    for (const match of expiredMatches.rows) {
        try {
            await (0, matchService_js_1.timeoutMatch)(match.id);
        }
        catch (err) {
            logger_js_1.logger.error({ err, matchId: match.id }, 'Failed to enforce deadline for match');
            (0, sentry_js_1.captureError)(err, { msg: 'Failed to enforce deadline for match', matchId: match.id });
        }
    }
    // B1: re-run Fable's turn for PvE matches orphaned on Fable-to-move.
    await (0, matchService_js_1.healStuckFableMatches)();
}
//# sourceMappingURL=matchmakingService.js.map