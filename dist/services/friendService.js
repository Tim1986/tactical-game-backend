"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.RECENT_OPPONENTS_DAYS = exports.RECENT_OPPONENTS_MAX = exports.FriendError = exports.DECLINE_COOLDOWN_DAYS = exports.LIMITS = void 0;
exports.areFriends = areFriends;
exports.lockPair = lockPair;
exports.blockedEitherWay = blockedEitherWay;
exports.sendRequest = sendRequest;
exports.acceptRequest = acceptRequest;
exports.declineRequest = declineRequest;
exports.cancelRequest = cancelRequest;
exports.listFriends = listFriends;
exports.summary = summary;
exports.editLabels = editLabels;
exports.removeFriend = removeFriend;
exports.listBlocks = listBlocks;
exports.block = block;
exports.unblock = unblock;
exports.getSettings = getSettings;
exports.updateSettings = updateSettings;
exports.recentOpponents = recentOpponents;
exports.friendLinkUrl = friendLinkUrl;
exports.friendLink = friendLink;
exports.pruneFriendRequests = pruneFriendRequests;
exports.deleteFriendDataTx = deleteFriendDataTx;
/**
 * Friends list (mobile/FRIENDS_DESIGN.md). Requests, friendships, blocks,
 * privacy settings, presence. Every query is scoped to the caller in SQL.
 * Each SQL string starts with a `/*fr:<tag>*\/` marker (harmless to Postgres)
 * so the in-memory test fake can dispatch on it.
 *
 * Nicknames and notes are personal data: never logged, never pushed.
 */
const pool_js_1 = require("../db/pool.js");
const afterCommit_js_1 = require("../db/afterCommit.js");
const notificationService_js_1 = require("./notificationService.js");
const presence_js_1 = require("./presence.js");
const initialState_js_1 = require("../game/initialState.js");
const logger_js_1 = require("../utils/logger.js");
const crypto_1 = __importDefault(require("crypto"));
exports.LIMITS = {
    friends: 100,
    pendingOutgoing: 10,
    pendingIncoming: 50,
    blocks: 200,
    requestsPerDay: 20,
};
exports.DECLINE_COOLDOWN_DAYS = 7;
const STATUS = {
    NOT_FOUND: 404, CONFLICT: 409, ALREADY_FRIENDS: 409, NOT_ACCEPTING: 409, YOU_BLOCKED: 409,
    LIST_FULL: 409, THEIR_LIST_FULL: 409, TOO_MANY_PENDING: 409, BLOCK_LIST_FULL: 409, NOT_PENDING: 409,
};
const MESSAGES = {
    NOT_FOUND: 'No player has that name.',
    CONFLICT: "That's you.",
    ALREADY_FRIENDS: "You're already friends.",
    NOT_ACCEPTING: "This player isn't accepting friend requests right now.",
    YOU_BLOCKED: 'Unblock this player first.',
    LIST_FULL: `Your friends list is full (${exports.LIMITS.friends}).`,
    THEIR_LIST_FULL: 'Their friends list is full.',
    TOO_MANY_PENDING: `You have ${exports.LIMITS.pendingOutgoing} requests waiting. Cancel one first.`,
    BLOCK_LIST_FULL: `Your block list is full (${exports.LIMITS.blocks}).`,
    NOT_PENDING: 'This request is no longer pending.',
};
class FriendError extends Error {
    code;
    status;
    constructor(code, message) {
        super(message ?? MESSAGES[code]);
        this.code = code;
        this.name = 'FriendError';
        this.status = STATUS[code];
    }
}
exports.FriendError = FriendError;
async function findTarget(db, target) {
    let r;
    if ('username' in target) {
        r = await db.query(`/*fr:target-username*/ SELECT id, username, allow_friend_requests FROM users
       WHERE LOWER(username) = LOWER($1) AND deleted_at IS NULL`, [target.username]);
    }
    else if ('userId' in target) {
        r = await db.query(`/*fr:target-id*/ SELECT id, username, allow_friend_requests FROM users
       WHERE id = $1 AND deleted_at IS NULL`, [target.userId]);
    }
    else {
        r = await db.query(`/*fr:target-link*/ SELECT id, username, allow_friend_requests FROM users
       WHERE friend_link_token = $1 AND deleted_at IS NULL`, [target.linkToken]);
    }
    const row = r.rows[0];
    if (!row || row.id === initialState_js_1.FABLE_PLAYER_ID)
        return null;
    return row;
}
async function usernameOf(db, userId) {
    const r = await db.query(`/*fr:username*/ SELECT username FROM users WHERE id = $1`, [userId]);
    return r.rows[0]?.username ?? 'Someone';
}
async function friendCount(db, userId) {
    const r = await db.query(`/*fr:friend-count*/ SELECT COUNT(*)::int AS n FROM friendships WHERE user_id = $1`, [userId]);
    return Number(r.rows[0]?.n ?? 0);
}
async function blockExists(db, blockerId, blockedId) {
    const r = await db.query(`/*fr:block-exists*/ SELECT 1 FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2`, [blockerId, blockedId]);
    return r.rows.length > 0;
}
async function areFriends(db, a, b) {
    const r = await db.query(`/*fr:are-friends*/ SELECT 1 FROM friendships WHERE user_id = $1 AND friend_id = $2`, [a, b]);
    return r.rows.length > 0;
}
/** Either side has blocked the other. Used by challenges too. */
/**
 * Review 126 #12: one transaction-scoped lock per unordered pair, taken by
 * block, send-request, issue-challenge and accept-challenge, so a block can
 * never interleave with a request or challenge between the same two players.
 */
async function lockPair(db, a, b) {
    const key = a < b ? `pair:${a}:${b}` : `pair:${b}:${a}`;
    await db.query(`/*fr:pair-lock*/ SELECT pg_advisory_xact_lock(hashtext($1))`, [key]);
}
async function blockedEitherWay(db, a, b) {
    const r = await db.query(`/*fr:block-either*/ SELECT 1 FROM user_blocks
     WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)`, [a, b]);
    return r.rows.length > 0;
}
function isUniqueViolation(err) {
    return typeof err === 'object' && err !== null && err.code === '23505';
}
async function sendRequest(me, target) {
    try {
        return await (0, pool_js_1.withTransaction)((c) => sendRequestTx(c, me, target));
    }
    catch (err) {
        // Two crossing requests: the pair-unique index let the other one win.
        // Rerun once; it now lands on the mutual auto-accept branch.
        if (isUniqueViolation(err))
            return (0, pool_js_1.withTransaction)((c) => sendRequestTx(c, me, target));
        throw err;
    }
}
async function sendRequestTx(c, me, target) {
    // 1. Target
    const them = await findTarget(c, target);
    if (!them)
        throw new FriendError('NOT_FOUND');
    if (them.id === me)
        throw new FriendError('CONFLICT');
    await lockPair(c, me, them.id);
    // 2. I blocked them
    if (await blockExists(c, me, them.id))
        throw new FriendError('YOU_BLOCKED');
    // 3. Already friends
    if (await areFriends(c, me, them.id))
        throw new FriendError('ALREADY_FRIENDS');
    // Lazy expiry for this pair, so a stale pending row cannot hold the unique slot.
    await c.query(`/*fr:expire-pair*/ UPDATE friend_requests SET status = 'expired', resolved_at = NOW()
     WHERE status = 'pending' AND expires_at <= NOW()
       AND ((from_user_id = $1 AND to_user_id = $2) OR (from_user_id = $2 AND to_user_id = $1))`, [me, them.id]);
    const pend = await c.query(`/*fr:pending-pair*/ SELECT id, from_user_id FROM friend_requests
     WHERE status = 'pending' AND expires_at > NOW()
       AND ((from_user_id = $1 AND to_user_id = $2) OR (from_user_id = $2 AND to_user_id = $1))
     FOR UPDATE`, [me, them.id]);
    const existing = pend.rows[0];
    // 4. Crossing request: accept it
    if (existing && existing.from_user_id === them.id) {
        await acceptTx(c, existing.id, me);
        return { requestId: existing.id, status: 'accepted', userId: them.id, username: them.username };
    }
    // 5. Mine already pending: idempotent, no second push
    if (existing)
        return { requestId: existing.id, status: 'pending', userId: them.id, username: them.username };
    // 6. Not accepting (one message for every case, on purpose)
    if (!them.allow_friend_requests)
        throw new FriendError('NOT_ACCEPTING');
    const g = await c.query(`/*fr:recipient-guards*/ SELECT
       EXISTS (SELECT 1 FROM user_blocks WHERE blocker_id = $2 AND blocked_id = $1) AS blocked,
       (SELECT COUNT(*)::int FROM friend_requests
          WHERE to_user_id = $2 AND status = 'pending' AND expires_at > NOW()) AS incoming,
       (SELECT COUNT(*)::int FROM friendships WHERE user_id = $2) AS their_friends,
       EXISTS (SELECT 1 FROM friend_requests
          WHERE from_user_id = $1 AND to_user_id = $2 AND status = 'declined'
            AND resolved_at > NOW() - make_interval(days => $3)) AS cooled,
       EXISTS (SELECT 1 FROM friend_requests
          WHERE from_user_id = $1 AND to_user_id = $2
            AND created_at > NOW() - make_interval(days => $3)) AS pushed_recently`, [me, them.id, exports.DECLINE_COOLDOWN_DAYS]);
    const guards = g.rows[0];
    if (!guards || guards.blocked || guards.cooled
        || Number(guards.incoming) >= exports.LIMITS.pendingIncoming
        || Number(guards.their_friends) >= exports.LIMITS.friends) {
        throw new FriendError('NOT_ACCEPTING');
    }
    // 7. My own limits
    const mine = await c.query(`/*fr:sender-counts*/ SELECT
       (SELECT COUNT(*)::int FROM friendships WHERE user_id = $1) AS friends,
       (SELECT COUNT(*)::int FROM friend_requests
          WHERE from_user_id = $1 AND status = 'pending' AND expires_at > NOW()) AS outgoing`, [me]);
    if (Number(mine.rows[0]?.friends ?? 0) >= exports.LIMITS.friends)
        throw new FriendError('LIST_FULL');
    if (Number(mine.rows[0]?.outgoing ?? 0) >= exports.LIMITS.pendingOutgoing)
        throw new FriendError('TOO_MANY_PENDING');
    // 8. Insert, push on commit
    const ins = await c.query(`/*fr:insert-request*/ INSERT INTO friend_requests (from_user_id, to_user_id) VALUES ($1, $2) RETURNING id`, [me, them.id]);
    const requestId = ins.rows[0].id;
    const myName = await usernameOf(c, me);
    // S2: one request push per pair per 7 days. A resend after cancel (or an
    // expired one) still lands in their inbox, but silently.
    if (!guards.pushed_recently) {
        (0, afterCommit_js_1.onCommit)(c, () => { void (0, notificationService_js_1.notifyUser)(them.id, 'FRIEND_REQUEST_RECEIVED', { requestId, fromUsername: myName }); });
    }
    logger_js_1.logger.info({ requestId, from: me, to: them.id, pushed: !guards.pushed_recently }, 'Friend request sent');
    return { requestId, status: 'pending', userId: them.id, username: them.username };
}
async function lockRequest(c, id) {
    const r = await c.query(`/*fr:lock-request*/ SELECT id, from_user_id, to_user_id, status, expires_at FROM friend_requests WHERE id = $1 FOR UPDATE`, [id]);
    return r.rows[0];
}
/** Accept inside an open transaction. Caller is the recipient. */
async function acceptTx(c, requestId, me) {
    const req = await lockRequest(c, requestId);
    if (!req || req.to_user_id !== me)
        throw new FriendError('NOT_FOUND', 'Request not found');
    if (req.status !== 'pending')
        throw new FriendError('NOT_PENDING');
    if (new Date(req.expires_at).getTime() <= Date.now())
        throw new FriendError('NOT_FOUND', 'Request not found');
    const them = req.from_user_id;
    const alive = await c.query(
    // N1: lock both users (in id order, no deadlock) so concurrent accepts
    // cannot both pass the 100-friend cap.
    `/*fr:alive-pair*/ SELECT id, username FROM users WHERE id IN ($1, $2) AND deleted_at IS NULL ORDER BY id FOR UPDATE`, [me, them]);
    const sender = alive.rows.find((u) => u.id === them);
    if (alive.rows.length < 2 || !sender)
        throw new FriendError('NOT_FOUND', 'Request not found');
    if (await blockedEitherWay(c, me, them))
        throw new FriendError('NOT_FOUND', 'Request not found');
    if (await friendCount(c, me) >= exports.LIMITS.friends)
        throw new FriendError('LIST_FULL');
    if (await friendCount(c, them) >= exports.LIMITS.friends)
        throw new FriendError('THEIR_LIST_FULL');
    await c.query(`/*fr:insert-friendship*/ INSERT INTO friendships (user_id, friend_id) VALUES ($1, $2), ($2, $1)
     ON CONFLICT DO NOTHING`, [me, them]);
    await c.query(`/*fr:resolve-request*/ UPDATE friend_requests SET status = $2, resolved_at = NOW() WHERE id = $1`, [requestId, 'accepted']);
    const myName = alive.rows.find((u) => u.id === me).username;
    (0, afterCommit_js_1.onCommit)(c, () => { void (0, notificationService_js_1.notifyUser)(them, 'FRIEND_REQUEST_ACCEPTED', { userId: me, username: myName }); });
    logger_js_1.logger.info({ requestId }, 'Friend request accepted');
    return { userId: them, username: sender.username };
}
async function acceptRequest(requestId, me) {
    return (0, pool_js_1.withTransaction)((c) => acceptTx(c, requestId, me));
}
async function declineRequest(requestId, me) {
    await (0, pool_js_1.withTransaction)(async (c) => {
        const req = await lockRequest(c, requestId);
        if (!req || req.to_user_id !== me)
            throw new FriendError('NOT_FOUND', 'Request not found');
        if (req.status !== 'pending')
            throw new FriendError('NOT_PENDING');
        await c.query(`/*fr:resolve-request*/ UPDATE friend_requests SET status = $2, resolved_at = NOW() WHERE id = $1`, [requestId, 'declined']);
    });
}
async function cancelRequest(requestId, me) {
    await (0, pool_js_1.withTransaction)(async (c) => {
        const req = await lockRequest(c, requestId);
        if (!req || req.from_user_id !== me)
            throw new FriendError('NOT_FOUND', 'Request not found');
        if (req.status !== 'pending')
            throw new FriendError('NOT_PENDING');
        await c.query(`/*fr:resolve-request*/ UPDATE friend_requests SET status = $2, resolved_at = NOW() WHERE id = $1`, [requestId, 'cancelled']);
    });
}
async function listFriends(me) {
    const now = Date.now();
    const f = await (0, pool_js_1.query)(`/*fr:list-friends*/ SELECT f.friend_id, u.username, f.nickname, f.note, f.created_at, u.last_active_at, u.show_online
     FROM friendships f JOIN users u ON u.id = f.friend_id
     WHERE f.user_id = $1 AND u.deleted_at IS NULL
     ORDER BY LOWER(u.username)`, [me]);
    const friends = f.rows.map((r) => ({
        userId: r.friend_id, username: r.username, nickname: r.nickname, note: r.note,
        ...(0, presence_js_1.presenceOf)(r.last_active_at, r.show_online, now), since: new Date(r.created_at).toISOString(),
    }));
    const inc = await (0, pool_js_1.query)(`/*fr:list-incoming*/ SELECT r.id, r.from_user_id AS user_id, u.username, r.created_at, r.expires_at
     FROM friend_requests r JOIN users u ON u.id = r.from_user_id
     WHERE r.to_user_id = $1 AND r.status = 'pending' AND r.expires_at > NOW() AND u.deleted_at IS NULL
     ORDER BY r.created_at DESC`, [me]);
    const out = await (0, pool_js_1.query)(`/*fr:list-outgoing*/ SELECT r.id, r.to_user_id AS user_id, u.username, r.created_at, r.expires_at
     FROM friend_requests r JOIN users u ON u.id = r.to_user_id
     WHERE r.from_user_id = $1 AND r.status = 'pending' AND r.expires_at > NOW() AND u.deleted_at IS NULL
     ORDER BY r.created_at DESC`, [me]);
    const toView = (r) => ({
        id: r.id, userId: r.user_id, username: r.username,
        createdAt: new Date(r.created_at).toISOString(), expiresAt: new Date(r.expires_at).toISOString(),
    });
    return { friends, incoming: inc.rows.map(toView), outgoing: out.rows.map(toView), limits: exports.LIMITS };
}
async function summary(me) {
    const r = await (0, pool_js_1.query)(`/*fr:summary*/ SELECT
       (SELECT COUNT(*)::int FROM friend_requests r JOIN users u ON u.id = r.from_user_id
          WHERE r.to_user_id = $1 AND r.status = 'pending' AND r.expires_at > NOW() AND u.deleted_at IS NULL) AS incoming,
       (SELECT COUNT(*)::int FROM friendships f JOIN users u ON u.id = f.friend_id
          WHERE f.user_id = $1 AND u.deleted_at IS NULL AND u.show_online
            AND u.last_active_at > NOW() - make_interval(secs => $2)) AS online`, [me, presence_js_1.ONLINE_WINDOW_MS / 1000]);
    return { incomingCount: Number(r.rows[0]?.incoming ?? 0), onlineCount: Number(r.rows[0]?.online ?? 0) };
}
// ── Labels, remove ──────────────────────────────────────────────────────────
async function editLabels(me, friendId, patch) {
    const r = await (0, pool_js_1.query)(`/*fr:edit-labels*/ UPDATE friendships
       SET nickname = CASE WHEN $3 THEN $4 ELSE nickname END,
           note     = CASE WHEN $5 THEN $6 ELSE note END
     WHERE user_id = $1 AND friend_id = $2
     RETURNING nickname, note`, [me, friendId, patch.nickname !== undefined, patch.nickname ?? null, patch.note !== undefined, patch.note ?? null]);
    if (!r.rows[0])
        throw new FriendError('NOT_FOUND', 'Friend not found');
    // Lengths only, never the text.
    logger_js_1.logger.info({ userId: me, nicknameLen: patch.nickname?.length, noteLen: patch.note?.length }, 'Friend labels edited');
    return r.rows[0];
}
async function removeFriend(me, friendId) {
    const r = await (0, pool_js_1.query)(`/*fr:remove-friend*/ DELETE FROM friendships
     WHERE (user_id = $1 AND friend_id = $2) OR (user_id = $2 AND friend_id = $1)`, [me, friendId]);
    if (!r.rowCount)
        throw new FriendError('NOT_FOUND', 'Friend not found');
}
// ── Blocks ──────────────────────────────────────────────────────────────────
async function listBlocks(me) {
    const r = await (0, pool_js_1.query)(`/*fr:list-blocks*/ SELECT b.blocked_id, u.username, b.created_at FROM user_blocks b JOIN users u ON u.id = b.blocked_id
     WHERE b.blocker_id = $1 AND u.deleted_at IS NULL ORDER BY b.created_at DESC`, [me]);
    return r.rows.map((b) => ({ userId: b.blocked_id, username: b.username, since: new Date(b.created_at).toISOString() }));
}
async function block(me, targetId) {
    if (targetId === me)
        throw new FriendError('CONFLICT');
    await (0, pool_js_1.withTransaction)(async (c) => {
        const them = await findTarget(c, { userId: targetId });
        if (!them)
            throw new FriendError('NOT_FOUND');
        await lockPair(c, me, them.id);
        if (!(await blockExists(c, me, them.id))) {
            const n = await c.query(`/*fr:block-count*/ SELECT COUNT(*)::int AS n FROM user_blocks WHERE blocker_id = $1`, [me]);
            if (Number(n.rows[0]?.n ?? 0) >= exports.LIMITS.blocks)
                throw new FriendError('BLOCK_LIST_FULL');
            await c.query(`/*fr:insert-block*/ INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [me, them.id]);
        }
        // S4: cancel requests FIRST. The UPDATE waits on any accept holding the
        // request lock; once that accept commits, the DELETE below (a fresh
        // READ COMMITTED snapshot) sees and removes the new friendship.
        await c.query(`/*fr:cancel-pair-requests*/ UPDATE friend_requests SET status = 'cancelled', resolved_at = NOW()
       WHERE status = 'pending'
         AND ((from_user_id = $1 AND to_user_id = $2) OR (from_user_id = $2 AND to_user_id = $1))`, [me, them.id]);
        await c.query(`/*fr:remove-friend*/ DELETE FROM friendships
       WHERE (user_id = $1 AND friend_id = $2) OR (user_id = $2 AND friend_id = $1)`, [me, them.id]);
        await c.query(`/*fr:cancel-pair-challenges*/ UPDATE challenges SET status = 'cancelled'
       WHERE status = 'pending'
         AND ((challenger_id = $1 AND opponent_id = $2) OR (challenger_id = $2 AND opponent_id = $1))`, [me, them.id]);
        logger_js_1.logger.info({ blocker: me, blocked: them.id }, 'User blocked');
    });
}
async function unblock(me, targetId) {
    const r = await (0, pool_js_1.query)(`/*fr:delete-block*/ DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2`, [me, targetId]);
    if (!r.rowCount)
        throw new FriendError('NOT_FOUND', 'Block not found');
}
async function getSettings(me) {
    const r = await (0, pool_js_1.query)(`/*fr:get-settings*/ SELECT show_online, allow_friend_requests, challenge_policy FROM users WHERE id = $1 AND deleted_at IS NULL`, [me]);
    const s = r.rows[0];
    if (!s)
        throw new FriendError('NOT_FOUND', 'User not found');
    return { showOnline: s.show_online, allowFriendRequests: s.allow_friend_requests, challengePolicy: s.challenge_policy };
}
async function updateSettings(me, patch) {
    await (0, pool_js_1.query)(`/*fr:update-settings*/ UPDATE users SET
       show_online           = COALESCE($2, show_online),
       allow_friend_requests = COALESCE($3, allow_friend_requests),
       challenge_policy      = COALESCE($4, challenge_policy)
     WHERE id = $1 AND deleted_at IS NULL`, [me, patch.showOnline ?? null, patch.allowFriendRequests ?? null, patch.challengePolicy ?? null]);
    return getSettings(me);
}
// ── Recent opponents (phase 3) ──────────────────────────────────────────────
exports.RECENT_OPPONENTS_MAX = 10;
exports.RECENT_OPPONENTS_DAYS = 90;
/**
 * Last 10 distinct human opponents (newest match first) from the past 90 days,
 * minus the bot, deleted accounts, current friends and blocks either way.
 */
async function recentOpponents(me) {
    const r = await (0, pool_js_1.query)(`/*fr:recent-opponents*/ SELECT u.id, u.username, MAX(m.created_at) AS last_played
     FROM matches m
     JOIN users u ON u.id = CASE WHEN m.player_one_id = $1 THEN m.player_two_id ELSE m.player_one_id END
     WHERE (m.player_one_id = $1 OR m.player_two_id = $1)
       AND m.created_at > NOW() - make_interval(days => $4)
       AND u.id <> $1 AND u.id <> $2 AND u.deleted_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM friendships f WHERE f.user_id = $1 AND f.friend_id = u.id)
       AND NOT EXISTS (SELECT 1 FROM user_blocks b
                       WHERE (b.blocker_id = $1 AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = $1))
     GROUP BY u.id, u.username
     ORDER BY last_played DESC
     LIMIT $3`, [me, initialState_js_1.FABLE_PLAYER_ID, exports.RECENT_OPPONENTS_MAX, exports.RECENT_OPPONENTS_DAYS]);
    return r.rows.map((x) => ({ userId: x.id, username: x.username, lastPlayed: new Date(x.last_played).toISOString() }));
}
// ── Friend link (phase 4) ───────────────────────────────────────────────────
function friendLinkUrl(token) {
    const webBase = process.env['WEB_BASE_URL'] ?? process.env['WEB_ORIGIN'] ?? 'https://edenmargame.com';
    return `${webBase}/l/f/${token}`;
}
/**
 * My reusable friend link. Creates the token on first use; `rotate` replaces it
 * so an old (leaked) link stops working. Opening the link only ever sends a
 * normal request that I must accept.
 */
async function friendLink(me, rotate) {
    const cur = await (0, pool_js_1.query)(`/*fr:get-link*/ SELECT friend_link_token FROM users WHERE id = $1 AND deleted_at IS NULL`, [me]);
    if (!cur.rows[0])
        throw new FriendError('NOT_FOUND');
    let token = cur.rows[0].friend_link_token;
    if (!token || rotate) {
        for (let attempt = 0;; attempt++) {
            const next = crypto_1.default.randomBytes(9).toString('base64url'); // 12 url-safe chars
            try {
                await (0, pool_js_1.query)(`/*fr:set-link*/ UPDATE users SET friend_link_token = $2 WHERE id = $1 AND deleted_at IS NULL`, [me, next]);
                token = next;
                break;
            }
            catch (err) {
                if (!isUniqueViolation(err) || attempt >= 2)
                    throw err;
            }
        }
        logger_js_1.logger.info({ userId: me, rotated: rotate }, 'Friend link created');
    }
    return { token, shareUrl: friendLinkUrl(token) };
}
// ── Housekeeping (daily cron) and account deletion ──────────────────────────
async function pruneFriendRequests() {
    await (0, pool_js_1.query)(`/*fr:cron-expire*/ UPDATE friend_requests SET status = 'expired', resolved_at = NOW()
               WHERE status = 'pending' AND expires_at <= NOW()`);
    await (0, pool_js_1.query)(`/*fr:cron-prune*/ DELETE FROM friend_requests
               WHERE status <> 'pending' AND resolved_at < NOW() - INTERVAL '30 days'`);
}
/** Runs inside userService.deleteAccount's anonymize transaction. */
async function deleteFriendDataTx(c, userId) {
    await c.query('/*fr:del-friendships*/ DELETE FROM friendships WHERE user_id = $1 OR friend_id = $1', [userId]);
    await c.query('/*fr:del-requests*/ DELETE FROM friend_requests WHERE from_user_id = $1 OR to_user_id = $1', [userId]);
    await c.query('/*fr:del-blocks*/ DELETE FROM user_blocks WHERE blocker_id = $1 OR blocked_id = $1', [userId]);
    await c.query('/*fr:del-user-flags*/ UPDATE users SET friend_link_token = NULL, show_online = FALSE WHERE id = $1', [userId]);
}
//# sourceMappingURL=friendService.js.map