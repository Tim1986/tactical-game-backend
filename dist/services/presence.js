"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ONLINE_WINDOW_MS = exports.PRESENCE_WRITE_INTERVAL_MS = void 0;
exports.touchPresence = touchPresence;
exports._resetPresenceForTests = _resetPresenceForTests;
exports.presenceOf = presenceOf;
const pool_js_1 = require("../db/pool.js");
const logger_js_1 = require("../utils/logger.js");
/**
 * Presence stamp (FRIENDS_DESIGN.md section 6). Called at the end of
 * requireAuth: at most one unawaited `last_active_at` write per user per
 * minute per server instance. Never throws, never delays the request.
 */
// N9: under the app's 60 s poll, so a poll is never swallowed by the throttle.
exports.PRESENCE_WRITE_INTERVAL_MS = 45_000;
const PRUNE_AT = 10_000;
const PRUNE_AGE_MS = 5 * 60_000;
const lastWrite = new Map();
function touchPresence(userId, now = Date.now()) {
    const prev = lastWrite.get(userId);
    if (prev !== undefined && now - prev < exports.PRESENCE_WRITE_INTERVAL_MS)
        return;
    lastWrite.set(userId, now);
    if (lastWrite.size > PRUNE_AT) {
        for (const [id, t] of lastWrite)
            if (now - t > PRUNE_AGE_MS)
                lastWrite.delete(id);
    }
    try {
        (0, pool_js_1.query)('/*presence:touch*/ UPDATE users SET last_active_at = NOW() WHERE id = $1 AND deleted_at IS NULL', [userId])
            ?.catch?.((err) => logger_js_1.logger.warn({ err }, 'Presence stamp failed (non-fatal)'));
    }
    catch (err) {
        logger_js_1.logger.warn({ err }, 'Presence stamp failed (non-fatal)');
    }
}
/** Test hook. */
function _resetPresenceForTests() { lastWrite.clear(); }
exports.ONLINE_WINDOW_MS = 3 * 60_000;
/**
 * Coarse presence for one friend. The server never returns a timestamp.
 * hour < 1 h, today < 24 h, week < 7 d, else older.
 */
function presenceOf(lastActiveAt, showOnline, now = Date.now()) {
    if (!showOnline)
        return { online: false, lastSeen: null };
    if (!lastActiveAt)
        return { online: false, lastSeen: 'older' };
    const age = now - new Date(lastActiveAt).getTime();
    if (age <= exports.ONLINE_WINDOW_MS)
        return { online: true, lastSeen: null };
    if (age < 3_600_000)
        return { online: false, lastSeen: 'hour' };
    if (age < 86_400_000)
        return { online: false, lastSeen: 'today' };
    if (age < 7 * 86_400_000)
        return { online: false, lastSeen: 'week' };
    return { online: false, lastSeen: 'older' };
}
//# sourceMappingURL=presence.js.map