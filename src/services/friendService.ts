/**
 * Friends list (mobile/FRIENDS_DESIGN.md). Requests, friendships, blocks,
 * privacy settings, presence. Every query is scoped to the caller in SQL.
 * Each SQL string starts with a `/*fr:<tag>*\/` marker (harmless to Postgres)
 * so the in-memory test fake can dispatch on it.
 *
 * Nicknames and notes are personal data: never logged, never pushed.
 */
import { query, withTransaction } from '../db/pool.js';
import { onCommit } from '../db/afterCommit.js';
import { notifyUser } from './notificationService.js';
import { presenceOf, ONLINE_WINDOW_MS } from './presence.js';
import { FABLE_PLAYER_ID } from '../game/initialState.js';
import { logger } from '../utils/logger.js';
import crypto from 'crypto';

export const LIMITS = {
  friends: 100,
  pendingOutgoing: 10,
  pendingIncoming: 50,
  blocks: 200,
  requestsPerDay: 20,
} as const;
export const DECLINE_COOLDOWN_DAYS = 7;

export type FriendErrorCode =
  | 'NOT_FOUND' | 'CONFLICT' | 'ALREADY_FRIENDS' | 'NOT_ACCEPTING' | 'YOU_BLOCKED'
  | 'LIST_FULL' | 'THEIR_LIST_FULL' | 'TOO_MANY_PENDING' | 'BLOCK_LIST_FULL' | 'NOT_PENDING';

const STATUS: Record<FriendErrorCode, number> = {
  NOT_FOUND: 404, CONFLICT: 409, ALREADY_FRIENDS: 409, NOT_ACCEPTING: 409, YOU_BLOCKED: 409,
  LIST_FULL: 409, THEIR_LIST_FULL: 409, TOO_MANY_PENDING: 409, BLOCK_LIST_FULL: 409, NOT_PENDING: 409,
};
const MESSAGES: Record<FriendErrorCode, string> = {
  NOT_FOUND: 'No player has that name.',
  CONFLICT: "That's you.",
  ALREADY_FRIENDS: "You're already friends.",
  NOT_ACCEPTING: "This player isn't accepting friend requests right now.",
  YOU_BLOCKED: 'Unblock this player first.',
  LIST_FULL: `Your friends list is full (${LIMITS.friends}).`,
  THEIR_LIST_FULL: 'Their friends list is full.',
  TOO_MANY_PENDING: `You have ${LIMITS.pendingOutgoing} requests waiting. Cancel one first.`,
  BLOCK_LIST_FULL: `Your block list is full (${LIMITS.blocks}).`,
  NOT_PENDING: 'This request is no longer pending.',
};

export class FriendError extends Error {
  readonly status: number;
  constructor(readonly code: FriendErrorCode, message?: string) {
    super(message ?? MESSAGES[code]);
    this.name = 'FriendError';
    this.status = STATUS[code];
  }
}

// Minimal query surface shared by the pool helper and a transaction client.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { query: <T extends object = any>(text: string, params?: unknown[]) => Promise<{ rows: T[]; rowCount?: number | null }> };

export type Target = { username: string } | { userId: string } | { linkToken: string };

interface TargetRow { id: string; username: string; allow_friend_requests: boolean }

async function findTarget(db: Db, target: Target): Promise<TargetRow | null> {
  let r;
  if ('username' in target) {
    r = await db.query<TargetRow>(
      `/*fr:target-username*/ SELECT id, username, allow_friend_requests FROM users
       WHERE LOWER(username) = LOWER($1) AND deleted_at IS NULL`, [target.username]);
  } else if ('userId' in target) {
    r = await db.query<TargetRow>(
      `/*fr:target-id*/ SELECT id, username, allow_friend_requests FROM users
       WHERE id = $1 AND deleted_at IS NULL`, [target.userId]);
  } else {
    r = await db.query<TargetRow>(
      `/*fr:target-link*/ SELECT id, username, allow_friend_requests FROM users
       WHERE friend_link_token = $1 AND deleted_at IS NULL`, [target.linkToken]);
  }
  const row = r.rows[0];
  if (!row || row.id === FABLE_PLAYER_ID) return null;
  return row;
}

async function usernameOf(db: Db, userId: string): Promise<string> {
  const r = await db.query<{ username: string }>(`/*fr:username*/ SELECT username FROM users WHERE id = $1`, [userId]);
  return r.rows[0]?.username ?? 'Someone';
}

async function friendCount(db: Db, userId: string): Promise<number> {
  const r = await db.query<{ n: number }>(`/*fr:friend-count*/ SELECT COUNT(*)::int AS n FROM friendships WHERE user_id = $1`, [userId]);
  return Number(r.rows[0]?.n ?? 0);
}

async function blockExists(db: Db, blockerId: string, blockedId: string): Promise<boolean> {
  const r = await db.query(`/*fr:block-exists*/ SELECT 1 FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2`, [blockerId, blockedId]);
  return r.rows.length > 0;
}

export async function areFriends(db: Db, a: string, b: string): Promise<boolean> {
  const r = await db.query(`/*fr:are-friends*/ SELECT 1 FROM friendships WHERE user_id = $1 AND friend_id = $2`, [a, b]);
  return r.rows.length > 0;
}

/** Either side has blocked the other. Used by challenges too. */
/**
 * Review 126 #12: one transaction-scoped lock per unordered pair, taken by
 * block, send-request, issue-challenge and accept-challenge, so a block can
 * never interleave with a request or challenge between the same two players.
 */
export async function lockPair(db: Db, a: string, b: string): Promise<void> {
  const key = a < b ? `pair:${a}:${b}` : `pair:${b}:${a}`;
  await db.query(`/*fr:pair-lock*/ SELECT pg_advisory_xact_lock(hashtext($1))`, [key]);
}

export async function blockedEitherWay(db: Db, a: string, b: string): Promise<boolean> {
  const r = await db.query(
    `/*fr:block-either*/ SELECT 1 FROM user_blocks
     WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)`, [a, b]);
  return r.rows.length > 0;
}

// ── Requests ────────────────────────────────────────────────────────────────

export interface SendResult { requestId: string; status: 'pending' | 'accepted'; userId: string; username: string }

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === '23505';
}

export async function sendRequest(me: string, target: Target): Promise<SendResult> {
  try {
    return await withTransaction((c) => sendRequestTx(c, me, target));
  } catch (err) {
    // Two crossing requests: the pair-unique index let the other one win.
    // Rerun once; it now lands on the mutual auto-accept branch.
    if (isUniqueViolation(err)) return withTransaction((c) => sendRequestTx(c, me, target));
    throw err;
  }
}

async function sendRequestTx(c: Db, me: string, target: Target): Promise<SendResult> {
  // 1. Target
  const them = await findTarget(c, target);
  if (!them) throw new FriendError('NOT_FOUND');
  if (them.id === me) throw new FriendError('CONFLICT');
  await lockPair(c, me, them.id);
  // 2. I blocked them
  if (await blockExists(c, me, them.id)) throw new FriendError('YOU_BLOCKED');
  // 3. Already friends
  if (await areFriends(c, me, them.id)) throw new FriendError('ALREADY_FRIENDS');

  // Lazy expiry for this pair, so a stale pending row cannot hold the unique slot.
  await c.query(
    `/*fr:expire-pair*/ UPDATE friend_requests SET status = 'expired', resolved_at = NOW()
     WHERE status = 'pending' AND expires_at <= NOW()
       AND ((from_user_id = $1 AND to_user_id = $2) OR (from_user_id = $2 AND to_user_id = $1))`,
    [me, them.id]);
  const pend = await c.query<{ id: string; from_user_id: string }>(
    `/*fr:pending-pair*/ SELECT id, from_user_id FROM friend_requests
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
  if (existing) return { requestId: existing.id, status: 'pending', userId: them.id, username: them.username };

  // 6. Not accepting (one message for every case, on purpose)
  if (!them.allow_friend_requests) throw new FriendError('NOT_ACCEPTING');
  const g = await c.query<{ blocked: boolean; incoming: number; their_friends: number; cooled: boolean; pushed_recently: boolean }>(
    `/*fr:recipient-guards*/ SELECT
       EXISTS (SELECT 1 FROM user_blocks WHERE blocker_id = $2 AND blocked_id = $1) AS blocked,
       (SELECT COUNT(*)::int FROM friend_requests
          WHERE to_user_id = $2 AND status = 'pending' AND expires_at > NOW()) AS incoming,
       (SELECT COUNT(*)::int FROM friendships WHERE user_id = $2) AS their_friends,
       EXISTS (SELECT 1 FROM friend_requests
          WHERE from_user_id = $1 AND to_user_id = $2 AND status = 'declined'
            AND resolved_at > NOW() - make_interval(days => $3)) AS cooled,
       EXISTS (SELECT 1 FROM friend_requests
          WHERE from_user_id = $1 AND to_user_id = $2
            AND created_at > NOW() - make_interval(days => $3)) AS pushed_recently`,
    [me, them.id, DECLINE_COOLDOWN_DAYS]);
  const guards = g.rows[0];
  if (!guards || guards.blocked || guards.cooled
      || Number(guards.incoming) >= LIMITS.pendingIncoming
      || Number(guards.their_friends) >= LIMITS.friends) {
    throw new FriendError('NOT_ACCEPTING');
  }
  // 7. My own limits
  const mine = await c.query<{ friends: number; outgoing: number }>(
    `/*fr:sender-counts*/ SELECT
       (SELECT COUNT(*)::int FROM friendships WHERE user_id = $1) AS friends,
       (SELECT COUNT(*)::int FROM friend_requests
          WHERE from_user_id = $1 AND status = 'pending' AND expires_at > NOW()) AS outgoing`, [me]);
  if (Number(mine.rows[0]?.friends ?? 0) >= LIMITS.friends) throw new FriendError('LIST_FULL');
  if (Number(mine.rows[0]?.outgoing ?? 0) >= LIMITS.pendingOutgoing) throw new FriendError('TOO_MANY_PENDING');

  // 8. Insert, push on commit
  const ins = await c.query<{ id: string }>(
    `/*fr:insert-request*/ INSERT INTO friend_requests (from_user_id, to_user_id) VALUES ($1, $2) RETURNING id`,
    [me, them.id]);
  const requestId = ins.rows[0].id;
  const myName = await usernameOf(c, me);
  // S2: one request push per pair per 7 days. A resend after cancel (or an
  // expired one) still lands in their inbox, but silently.
  if (!guards.pushed_recently) {
    onCommit(c, () => { void notifyUser(them.id, 'FRIEND_REQUEST_RECEIVED', { requestId, fromUsername: myName }); });
  }
  logger.info({ requestId, from: me, to: them.id, pushed: !guards.pushed_recently }, 'Friend request sent');
  return { requestId, status: 'pending', userId: them.id, username: them.username };
}

interface RequestRow { id: string; from_user_id: string; to_user_id: string; status: string; expires_at: string }

async function lockRequest(c: Db, id: string): Promise<RequestRow | undefined> {
  const r = await c.query<RequestRow>(
    `/*fr:lock-request*/ SELECT id, from_user_id, to_user_id, status, expires_at FROM friend_requests WHERE id = $1 FOR UPDATE`, [id]);
  return r.rows[0];
}

/** Accept inside an open transaction. Caller is the recipient. */
async function acceptTx(c: Db, requestId: string, me: string): Promise<{ userId: string; username: string }> {
  const req = await lockRequest(c, requestId);
  if (!req || req.to_user_id !== me) throw new FriendError('NOT_FOUND', 'Request not found');
  if (req.status !== 'pending') throw new FriendError('NOT_PENDING');
  if (new Date(req.expires_at).getTime() <= Date.now()) throw new FriendError('NOT_FOUND', 'Request not found');
  const them = req.from_user_id;
  const alive = await c.query<{ id: string; username: string }>(
    // N1: lock both users (in id order, no deadlock) so concurrent accepts
    // cannot both pass the 100-friend cap.
    `/*fr:alive-pair*/ SELECT id, username FROM users WHERE id IN ($1, $2) AND deleted_at IS NULL ORDER BY id FOR UPDATE`, [me, them]);
  const sender = alive.rows.find((u) => u.id === them);
  if (alive.rows.length < 2 || !sender) throw new FriendError('NOT_FOUND', 'Request not found');
  if (await blockedEitherWay(c, me, them)) throw new FriendError('NOT_FOUND', 'Request not found');
  if (await friendCount(c, me) >= LIMITS.friends) throw new FriendError('LIST_FULL');
  if (await friendCount(c, them) >= LIMITS.friends) throw new FriendError('THEIR_LIST_FULL');
  await c.query(
    `/*fr:insert-friendship*/ INSERT INTO friendships (user_id, friend_id) VALUES ($1, $2), ($2, $1)
     ON CONFLICT DO NOTHING`, [me, them]);
  await c.query(
    `/*fr:resolve-request*/ UPDATE friend_requests SET status = $2, resolved_at = NOW() WHERE id = $1`, [requestId, 'accepted']);
  const myName = alive.rows.find((u) => u.id === me)!.username;
  onCommit(c, () => { void notifyUser(them, 'FRIEND_REQUEST_ACCEPTED', { userId: me, username: myName }); });
  logger.info({ requestId }, 'Friend request accepted');
  return { userId: them, username: sender.username };
}

export async function acceptRequest(requestId: string, me: string): Promise<{ userId: string; username: string }> {
  return withTransaction((c) => acceptTx(c, requestId, me));
}

export async function declineRequest(requestId: string, me: string): Promise<void> {
  await withTransaction(async (c) => {
    const req = await lockRequest(c, requestId);
    if (!req || req.to_user_id !== me) throw new FriendError('NOT_FOUND', 'Request not found');
    if (req.status !== 'pending') throw new FriendError('NOT_PENDING');
    await c.query(`/*fr:resolve-request*/ UPDATE friend_requests SET status = $2, resolved_at = NOW() WHERE id = $1`, [requestId, 'declined']);
  });
}

export async function cancelRequest(requestId: string, me: string): Promise<void> {
  await withTransaction(async (c) => {
    const req = await lockRequest(c, requestId);
    if (!req || req.from_user_id !== me) throw new FriendError('NOT_FOUND', 'Request not found');
    if (req.status !== 'pending') throw new FriendError('NOT_PENDING');
    await c.query(`/*fr:resolve-request*/ UPDATE friend_requests SET status = $2, resolved_at = NOW() WHERE id = $1`, [requestId, 'cancelled']);
  });
}

// ── List / summary ──────────────────────────────────────────────────────────

export interface FriendView {
  userId: string; username: string; nickname: string | null; note: string | null;
  online: boolean; lastSeen: 'hour' | 'today' | 'week' | 'older' | null; since: string;
}
export interface RequestView { id: string; userId: string; username: string; createdAt: string; expiresAt: string }

export async function listFriends(me: string): Promise<{
  friends: FriendView[]; incoming: RequestView[]; outgoing: RequestView[]; limits: typeof LIMITS;
}> {
  const now = Date.now();
  const f = await query<{ friend_id: string; username: string; nickname: string | null; note: string | null;
    created_at: string; last_active_at: string | null; show_online: boolean }>(
    `/*fr:list-friends*/ SELECT f.friend_id, u.username, f.nickname, f.note, f.created_at, u.last_active_at, u.show_online
     FROM friendships f JOIN users u ON u.id = f.friend_id
     WHERE f.user_id = $1 AND u.deleted_at IS NULL
     ORDER BY LOWER(u.username)`, [me]);
  const friends = f.rows.map((r) => ({
    userId: r.friend_id, username: r.username, nickname: r.nickname, note: r.note,
    ...presenceOf(r.last_active_at, r.show_online, now), since: new Date(r.created_at).toISOString(),
  }));
  const inc = await query<{ id: string; user_id: string; username: string; created_at: string; expires_at: string }>(
    `/*fr:list-incoming*/ SELECT r.id, r.from_user_id AS user_id, u.username, r.created_at, r.expires_at
     FROM friend_requests r JOIN users u ON u.id = r.from_user_id
     WHERE r.to_user_id = $1 AND r.status = 'pending' AND r.expires_at > NOW() AND u.deleted_at IS NULL
     ORDER BY r.created_at DESC`, [me]);
  const out = await query<{ id: string; user_id: string; username: string; created_at: string; expires_at: string }>(
    `/*fr:list-outgoing*/ SELECT r.id, r.to_user_id AS user_id, u.username, r.created_at, r.expires_at
     FROM friend_requests r JOIN users u ON u.id = r.to_user_id
     WHERE r.from_user_id = $1 AND r.status = 'pending' AND r.expires_at > NOW() AND u.deleted_at IS NULL
     ORDER BY r.created_at DESC`, [me]);
  const toView = (r: { id: string; user_id: string; username: string; created_at: string; expires_at: string }): RequestView => ({
    id: r.id, userId: r.user_id, username: r.username,
    createdAt: new Date(r.created_at).toISOString(), expiresAt: new Date(r.expires_at).toISOString(),
  });
  return { friends, incoming: inc.rows.map(toView), outgoing: out.rows.map(toView), limits: LIMITS };
}

export async function summary(me: string): Promise<{ incomingCount: number; onlineCount: number }> {
  const r = await query<{ incoming: number; online: number }>(
    `/*fr:summary*/ SELECT
       (SELECT COUNT(*)::int FROM friend_requests r JOIN users u ON u.id = r.from_user_id
          WHERE r.to_user_id = $1 AND r.status = 'pending' AND r.expires_at > NOW() AND u.deleted_at IS NULL) AS incoming,
       (SELECT COUNT(*)::int FROM friendships f JOIN users u ON u.id = f.friend_id
          WHERE f.user_id = $1 AND u.deleted_at IS NULL AND u.show_online
            AND u.last_active_at > NOW() - make_interval(secs => $2)) AS online`,
    [me, ONLINE_WINDOW_MS / 1000]);
  return { incomingCount: Number(r.rows[0]?.incoming ?? 0), onlineCount: Number(r.rows[0]?.online ?? 0) };
}

// ── Labels, remove ──────────────────────────────────────────────────────────

export async function editLabels(
  me: string, friendId: string, patch: { nickname?: string | null; note?: string | null },
): Promise<{ nickname: string | null; note: string | null }> {
  const r = await query<{ nickname: string | null; note: string | null }>(
    `/*fr:edit-labels*/ UPDATE friendships
       SET nickname = CASE WHEN $3 THEN $4 ELSE nickname END,
           note     = CASE WHEN $5 THEN $6 ELSE note END
     WHERE user_id = $1 AND friend_id = $2
     RETURNING nickname, note`,
    [me, friendId, patch.nickname !== undefined, patch.nickname ?? null, patch.note !== undefined, patch.note ?? null]);
  if (!r.rows[0]) throw new FriendError('NOT_FOUND', 'Friend not found');
  // Lengths only, never the text.
  logger.info({ userId: me, nicknameLen: patch.nickname?.length, noteLen: patch.note?.length }, 'Friend labels edited');
  return r.rows[0];
}

export async function removeFriend(me: string, friendId: string): Promise<void> {
  const r = await query(
    `/*fr:remove-friend*/ DELETE FROM friendships
     WHERE (user_id = $1 AND friend_id = $2) OR (user_id = $2 AND friend_id = $1)`, [me, friendId]);
  if (!r.rowCount) throw new FriendError('NOT_FOUND', 'Friend not found');
}

// ── Blocks ──────────────────────────────────────────────────────────────────

export async function listBlocks(me: string): Promise<Array<{ userId: string; username: string; since: string }>> {
  const r = await query<{ blocked_id: string; username: string; created_at: string }>(
    `/*fr:list-blocks*/ SELECT b.blocked_id, u.username, b.created_at FROM user_blocks b JOIN users u ON u.id = b.blocked_id
     WHERE b.blocker_id = $1 AND u.deleted_at IS NULL ORDER BY b.created_at DESC`, [me]);
  return r.rows.map((b) => ({ userId: b.blocked_id, username: b.username, since: new Date(b.created_at).toISOString() }));
}

export async function block(me: string, targetId: string): Promise<void> {
  if (targetId === me) throw new FriendError('CONFLICT');
  await withTransaction(async (c) => {
    const them = await findTarget(c, { userId: targetId });
    if (!them) throw new FriendError('NOT_FOUND');
    await lockPair(c, me, them.id);
    if (!(await blockExists(c, me, them.id))) {
      const n = await c.query<{ n: number }>(`/*fr:block-count*/ SELECT COUNT(*)::int AS n FROM user_blocks WHERE blocker_id = $1`, [me]);
      if (Number(n.rows[0]?.n ?? 0) >= LIMITS.blocks) throw new FriendError('BLOCK_LIST_FULL');
      await c.query(`/*fr:insert-block*/ INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [me, them.id]);
    }
    // S4: cancel requests FIRST. The UPDATE waits on any accept holding the
    // request lock; once that accept commits, the DELETE below (a fresh
    // READ COMMITTED snapshot) sees and removes the new friendship.
    await c.query(
      `/*fr:cancel-pair-requests*/ UPDATE friend_requests SET status = 'cancelled', resolved_at = NOW()
       WHERE status = 'pending'
         AND ((from_user_id = $1 AND to_user_id = $2) OR (from_user_id = $2 AND to_user_id = $1))`, [me, them.id]);
    await c.query(
      `/*fr:remove-friend*/ DELETE FROM friendships
       WHERE (user_id = $1 AND friend_id = $2) OR (user_id = $2 AND friend_id = $1)`, [me, them.id]);
    await c.query(
      `/*fr:cancel-pair-challenges*/ UPDATE challenges SET status = 'cancelled'
       WHERE status = 'pending'
         AND ((challenger_id = $1 AND opponent_id = $2) OR (challenger_id = $2 AND opponent_id = $1))`, [me, them.id]);
    logger.info({ blocker: me, blocked: them.id }, 'User blocked');
  });
}

export async function unblock(me: string, targetId: string): Promise<void> {
  const r = await query(`/*fr:delete-block*/ DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2`, [me, targetId]);
  if (!r.rowCount) throw new FriendError('NOT_FOUND', 'Block not found');
}

// ── Settings ────────────────────────────────────────────────────────────────

export interface FriendSettings { showOnline: boolean; allowFriendRequests: boolean; challengePolicy: 'everyone' | 'friends' }

export async function getSettings(me: string): Promise<FriendSettings> {
  const r = await query<{ show_online: boolean; allow_friend_requests: boolean; challenge_policy: 'everyone' | 'friends' }>(
    `/*fr:get-settings*/ SELECT show_online, allow_friend_requests, challenge_policy FROM users WHERE id = $1 AND deleted_at IS NULL`, [me]);
  const s = r.rows[0];
  if (!s) throw new FriendError('NOT_FOUND', 'User not found');
  return { showOnline: s.show_online, allowFriendRequests: s.allow_friend_requests, challengePolicy: s.challenge_policy };
}

export async function updateSettings(me: string, patch: Partial<FriendSettings>): Promise<FriendSettings> {
  await query(
    `/*fr:update-settings*/ UPDATE users SET
       show_online           = COALESCE($2, show_online),
       allow_friend_requests = COALESCE($3, allow_friend_requests),
       challenge_policy      = COALESCE($4, challenge_policy)
     WHERE id = $1 AND deleted_at IS NULL`,
    [me, patch.showOnline ?? null, patch.allowFriendRequests ?? null, patch.challengePolicy ?? null]);
  return getSettings(me);
}

// ── Recent opponents (phase 3) ──────────────────────────────────────────────

export const RECENT_OPPONENTS_MAX = 10;
export const RECENT_OPPONENTS_DAYS = 90;
export interface RecentOpponent { userId: string; username: string; lastPlayed: string }

/**
 * Last 10 distinct human opponents (newest match first) from the past 90 days,
 * minus the bot, deleted accounts, current friends and blocks either way.
 */
export async function recentOpponents(me: string): Promise<RecentOpponent[]> {
  const r = await query<{ id: string; username: string; last_played: string }>(
    `/*fr:recent-opponents*/ SELECT u.id, u.username, MAX(m.created_at) AS last_played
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
     LIMIT $3`, [me, FABLE_PLAYER_ID, RECENT_OPPONENTS_MAX, RECENT_OPPONENTS_DAYS]);
  return r.rows.map((x) => ({ userId: x.id, username: x.username, lastPlayed: new Date(x.last_played).toISOString() }));
}

// ── Friend link (phase 4) ───────────────────────────────────────────────────

export function friendLinkUrl(token: string): string {
  const webBase = process.env['WEB_BASE_URL'] ?? process.env['WEB_ORIGIN'] ?? 'https://edenmargame.com';
  return `${webBase}/l/f/${token}`;
}

/**
 * My reusable friend link. Creates the token on first use; `rotate` replaces it
 * so an old (leaked) link stops working. Opening the link only ever sends a
 * normal request that I must accept.
 */
export async function friendLink(me: string, rotate: boolean): Promise<{ token: string; shareUrl: string }> {
  const cur = await query<{ friend_link_token: string | null }>(
    `/*fr:get-link*/ SELECT friend_link_token FROM users WHERE id = $1 AND deleted_at IS NULL`, [me]);
  if (!cur.rows[0]) throw new FriendError('NOT_FOUND');
  let token = cur.rows[0].friend_link_token;
  if (!token || rotate) {
    for (let attempt = 0; ; attempt++) {
      const next = crypto.randomBytes(9).toString('base64url'); // 12 url-safe chars
      try {
        await query(`/*fr:set-link*/ UPDATE users SET friend_link_token = $2 WHERE id = $1 AND deleted_at IS NULL`, [me, next]);
        token = next;
        break;
      } catch (err) {
        if (!isUniqueViolation(err) || attempt >= 2) throw err;
      }
    }
    logger.info({ userId: me, rotated: rotate }, 'Friend link created');
  }
  return { token, shareUrl: friendLinkUrl(token) };
}

// ── Housekeeping (daily cron) and account deletion ──────────────────────────

export async function pruneFriendRequests(): Promise<void> {
  await query(`/*fr:cron-expire*/ UPDATE friend_requests SET status = 'expired', resolved_at = NOW()
               WHERE status = 'pending' AND expires_at <= NOW()`);
  await query(`/*fr:cron-prune*/ DELETE FROM friend_requests
               WHERE status <> 'pending' AND resolved_at < NOW() - INTERVAL '30 days'`);
}

/** Runs inside userService.deleteAccount's anonymize transaction. */
export async function deleteFriendDataTx(c: Db, userId: string): Promise<void> {
  await c.query('/*fr:del-friendships*/ DELETE FROM friendships WHERE user_id = $1 OR friend_id = $1', [userId]);
  await c.query('/*fr:del-requests*/ DELETE FROM friend_requests WHERE from_user_id = $1 OR to_user_id = $1', [userId]);
  await c.query('/*fr:del-blocks*/ DELETE FROM user_blocks WHERE blocker_id = $1 OR blocked_id = $1', [userId]);
  await c.query('/*fr:del-user-flags*/ UPDATE users SET friend_link_token = NULL, show_online = FALSE WHERE id = $1', [userId]);
}
