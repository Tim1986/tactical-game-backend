/**
 * In-memory fake DB for the friends tests. Friends queries carry a
 * `/*fr:<tag>*\/` marker and are dispatched on it; the handful of untagged
 * challenge / account-deletion queries are matched by prefix.
 */
import { beginAfterCommit, flushAfterCommit, discardAfterCommit } from '../../src/db/afterCommit.js';

export interface U {
  id: string; username: string; deleted_at: string | null; last_active_at: Date | null;
  show_online: boolean; allow_friend_requests: boolean; challenge_policy: 'everyone' | 'friends';
  friend_link_token: string | null; password_hash?: string;
}
export interface F { user_id: string; friend_id: string; nickname: string | null; note: string | null; created_at: Date }
export interface R { id: string; from_user_id: string; to_user_id: string; status: string; created_at: Date; resolved_at: Date | null; expires_at: Date }
export interface B { blocker_id: string; blocked_id: string; created_at: Date }
export interface C { id: string; challenger_id: string; challenger_username: string; opponent_id: string; opponent_username: string; challenger_team_id: string; status: string; match_id: string | null; created_at: Date; expires_at: Date }
export interface I { id: string; token: string; challenger_id: string; challenger_team_id: string; status: string; claimed_by: string | null; match_id: string | null; expires_at: string; created_at: string }

export const db = {
  users: new Map<string, U>(),
  friendships: [] as F[],
  requests: [] as R[],
  blocks: [] as B[],
  challenges: [] as C[],
  invites: [] as I[],
  matches: [] as Array<{ player_one_id: string; player_two_id: string; created_at: Date }>,
  teams: new Map<string, { id: string; user_id: string }>(),
  log: [] as string[],
  failNextInsertRequestWith: null as null | (() => void),
  /** Simulates another transaction that committed while ours was open. */
  committedElsewhere: [] as R[],
};

let seq = 0;
const uid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;

export function resetDb(): void {
  db.users.clear(); db.friendships = []; db.requests = []; db.blocks = []; db.challenges = []; db.invites = []; db.matches = [];
  db.teams.clear(); db.log = []; db.failNextInsertRequestWith = null; db.committedElsewhere = [];
}

export function addUser(id: string, username: string, extra: Partial<U> = {}): U {
  const u: U = { id, username, deleted_at: null, last_active_at: null, show_online: true, allow_friend_requests: true,
    challenge_policy: 'everyone', friend_link_token: null, ...extra };
  db.users.set(id, u);
  return u;
}

const now = () => Date.now();
const pending = (r: R) => r.status === 'pending' && r.expires_at.getTime() > now();
const pair = (r: R, a: string, b: string) => (r.from_user_id === a && r.to_user_id === b) || (r.from_user_id === b && r.to_user_id === a);
const alive = (id: string) => { const u = db.users.get(id); return u && !u.deleted_at ? u : undefined; };
const isFriend = (a: string, b: string) => db.friendships.some((f) => f.user_id === a && f.friend_id === b);
const out = <T>(rows: T[], rowCount = rows.length) => ({ rows, rowCount });

export function fakeQuery(text: string, p: unknown[] = []): { rows: any[]; rowCount: number } {
  const tag = /^\s*\/\*(?:fr|presence):([a-z-]+)\*\//.exec(text)?.[1];
  const s = p as any[];
  db.log.push(tag ?? text.trim().slice(0, 60));
  switch (tag) {
    case 'touch': { const u = alive(s[0]); if (u) u.last_active_at = new Date(); return out([], u ? 1 : 0); }
    case 'target-username': { const u = [...db.users.values()].find((x) => !x.deleted_at && x.username.toLowerCase() === String(s[0]).toLowerCase()); return out(u ? [u] : []); }
    case 'target-id': { const u = alive(s[0]); return out(u ? [u] : []); }
    case 'target-link': { const u = [...db.users.values()].find((x) => !x.deleted_at && x.friend_link_token === s[0]); return out(u ? [u] : []); }
    case 'username': { const u = db.users.get(s[0]); return out(u ? [{ username: u.username }] : []); }
    case 'friend-count': return out([{ n: db.friendships.filter((f) => f.user_id === s[0]).length }]);
    case 'block-exists': return out(db.blocks.filter((b) => b.blocker_id === s[0] && b.blocked_id === s[1]));
    case 'are-friends': return out(isFriend(s[0], s[1]) ? [{}] : []);
    case 'block-either': return out(db.blocks.filter((b) => (b.blocker_id === s[0] && b.blocked_id === s[1]) || (b.blocker_id === s[1] && b.blocked_id === s[0])));
    case 'expire-pair': { let n = 0; for (const r of db.requests) if (r.status === 'pending' && r.expires_at.getTime() <= now() && pair(r, s[0], s[1])) { r.status = 'expired'; r.resolved_at = new Date(); n++; } return out([], n); }
    case 'pending-pair': return out(db.requests.filter((r) => pending(r) && pair(r, s[0], s[1])));
    case 'recipient-guards': {
      const [me, them, days] = s;
      return out([{
        blocked: db.blocks.some((b) => b.blocker_id === them && b.blocked_id === me),
        incoming: db.requests.filter((r) => r.to_user_id === them && pending(r)).length,
        their_friends: db.friendships.filter((f) => f.user_id === them).length,
        cooled: db.requests.some((r) => r.from_user_id === me && r.to_user_id === them && r.status === 'declined' && r.resolved_at!.getTime() > now() - days * 86_400_000),
        pushed_recently: db.requests.some((r) => r.from_user_id === me && r.to_user_id === them && r.created_at.getTime() > now() - days * 86_400_000),
      }]);
    }
    case 'sender-counts': return out([{ friends: db.friendships.filter((f) => f.user_id === s[0]).length, outgoing: db.requests.filter((r) => r.from_user_id === s[0] && pending(r)).length }]);
    case 'insert-request': {
      if (db.failNextInsertRequestWith) { const f = db.failNextInsertRequestWith; db.failNextInsertRequestWith = null; f(); }
      if (db.requests.some((r) => r.status === 'pending' && pair(r, s[0], s[1]))) throw Object.assign(new Error('dup'), { code: '23505' });
      const r: R = { id: uid(), from_user_id: s[0], to_user_id: s[1], status: 'pending', created_at: new Date(), resolved_at: null, expires_at: new Date(now() + 30 * 86_400_000) };
      db.requests.push(r); return out([{ id: r.id }]);
    }
    case 'lock-request': return out(db.requests.filter((r) => r.id === s[0]));
    case 'alive-pair': return out([s[0], s[1]].map(alive).filter(Boolean).map((u) => ({ id: u!.id, username: u!.username })));
    case 'insert-friendship': {
      for (const [a, b] of [[s[0], s[1]], [s[1], s[0]]]) if (!isFriend(a, b)) db.friendships.push({ user_id: a, friend_id: b, nickname: null, note: null, created_at: new Date() });
      return out([], 2);
    }
    case 'resolve-request': { const r = db.requests.find((x) => x.id === s[0]); if (r) { r.status = s[1]; r.resolved_at = new Date(); } return out([], r ? 1 : 0); }
    case 'list-friends': return out(db.friendships.filter((f) => f.user_id === s[0] && alive(f.friend_id)).map((f) => {
      const u = db.users.get(f.friend_id)!;
      return { friend_id: f.friend_id, username: u.username, nickname: f.nickname, note: f.note, created_at: f.created_at, last_active_at: u.last_active_at, show_online: u.show_online };
    }));
    case 'list-incoming': return out(db.requests.filter((r) => r.to_user_id === s[0] && pending(r) && alive(r.from_user_id)).map((r) => ({ id: r.id, user_id: r.from_user_id, username: db.users.get(r.from_user_id)!.username, created_at: r.created_at, expires_at: r.expires_at })));
    case 'list-outgoing': return out(db.requests.filter((r) => r.from_user_id === s[0] && pending(r) && alive(r.to_user_id)).map((r) => ({ id: r.id, user_id: r.to_user_id, username: db.users.get(r.to_user_id)!.username, created_at: r.created_at, expires_at: r.expires_at })));
    case 'summary': return out([{
      incoming: db.requests.filter((r) => r.to_user_id === s[0] && pending(r) && alive(r.from_user_id)).length,
      online: db.friendships.filter((f) => { const u = alive(f.friend_id); return f.user_id === s[0] && u && u.show_online && u.last_active_at && u.last_active_at.getTime() > now() - s[1] * 1000; }).length,
    }]);
    case 'edit-labels': {
      const f = db.friendships.find((x) => x.user_id === s[0] && x.friend_id === s[1]);
      if (!f) return out([]);
      if (s[2]) f.nickname = s[3]; if (s[4]) f.note = s[5];
      return out([{ nickname: f.nickname, note: f.note }]);
    }
    case 'remove-friend': { const before = db.friendships.length; db.friendships = db.friendships.filter((f) => !((f.user_id === s[0] && f.friend_id === s[1]) || (f.user_id === s[1] && f.friend_id === s[0]))); return out([], before - db.friendships.length); }
    case 'list-blocks': return out(db.blocks.filter((b) => b.blocker_id === s[0] && alive(b.blocked_id)).map((b) => ({ blocked_id: b.blocked_id, username: db.users.get(b.blocked_id)!.username, created_at: b.created_at })));
    case 'block-count': return out([{ n: db.blocks.filter((b) => b.blocker_id === s[0]).length }]);
    case 'insert-block': if (!db.blocks.some((b) => b.blocker_id === s[0] && b.blocked_id === s[1])) db.blocks.push({ blocker_id: s[0], blocked_id: s[1], created_at: new Date() }); return out([], 1);
    case 'cancel-pair-requests': { let n = 0; for (const r of db.requests) if (r.status === 'pending' && pair(r, s[0], s[1])) { r.status = 'cancelled'; n++; } return out([], n); }
    case 'cancel-pair-challenges': { let n = 0; for (const c of db.challenges) if (c.status === 'pending' && ((c.challenger_id === s[0] && c.opponent_id === s[1]) || (c.challenger_id === s[1] && c.opponent_id === s[0]))) { c.status = 'cancelled'; n++; } return out([], n); }
    case 'delete-block': { const before = db.blocks.length; db.blocks = db.blocks.filter((b) => !(b.blocker_id === s[0] && b.blocked_id === s[1])); return out([], before - db.blocks.length); }
    case 'get-settings': { const u = alive(s[0]); return out(u ? [u] : []); }
    case 'update-settings': { const u = alive(s[0]); if (u) { if (s[1] !== null) u.show_online = s[1]; if (s[2] !== null) u.allow_friend_requests = s[2]; if (s[3] !== null) u.challenge_policy = s[3]; } return out([], u ? 1 : 0); }
    case 'cron-expire': { for (const r of db.requests) if (r.status === 'pending' && r.expires_at.getTime() <= now()) { r.status = 'expired'; r.resolved_at = new Date(); } return out([]); }
    case 'cron-prune': { db.requests = db.requests.filter((r) => r.status === 'pending' || !r.resolved_at || r.resolved_at.getTime() >= now() - 30 * 86_400_000); return out([]); }
    case 'recent-opponents': {
      const [me, bot, limit, days] = s;
      const last = new Map<string, Date>();
      for (const m of db.matches) {
        if (m.player_one_id !== me && m.player_two_id !== me) continue;
        if (m.created_at.getTime() <= now() - days * 86_400_000) continue;
        const other = m.player_one_id === me ? m.player_two_id : m.player_one_id;
        if (other === me || other === bot || !alive(other) || isFriend(me, other)) continue;
        if (db.blocks.some((b) => (b.blocker_id === me && b.blocked_id === other) || (b.blocker_id === other && b.blocked_id === me))) continue;
        if (!last.has(other) || last.get(other)! < m.created_at) last.set(other, m.created_at);
      }
      return out([...last].sort((a, b) => b[1].getTime() - a[1].getTime()).slice(0, limit)
        .map(([id, d]) => ({ id, username: db.users.get(id)!.username, last_played: d })));
    }
    case 'get-link': { const u = alive(s[0]); return out(u ? [{ friend_link_token: u.friend_link_token }] : []); }
    case 'set-link': {
      if ([...db.users.values()].some((x) => x.friend_link_token === s[1] && x.id !== s[0])) throw Object.assign(new Error('dup'), { code: '23505' });
      const u = alive(s[0]); if (u) u.friend_link_token = s[1]; return out([], u ? 1 : 0);
    }
    case 'del-friendships': db.friendships = db.friendships.filter((f) => f.user_id !== s[0] && f.friend_id !== s[0]); return out([]);
    case 'del-requests': db.requests = db.requests.filter((r) => r.from_user_id !== s[0] && r.to_user_id !== s[0]); return out([]);
    case 'del-blocks': db.blocks = db.blocks.filter((b) => b.blocker_id !== s[0] && b.blocked_id !== s[0]); return out([]);
    case 'del-user-flags': { const u = db.users.get(s[0]); if (u) { u.friend_link_token = null; u.show_online = false; } return out([]); }
  }

  // ── Untagged: challenges, invites, account deletion ──
  const t = text.replace(/\s+/g, ' ').trim().toUpperCase();
  if (t.startsWith('SELECT ID, USERNAME, CHALLENGE_POLICY FROM USERS WHERE ID')) { const u = alive(s[0]); return out(u ? [u] : []); }
  if (t.startsWith('SELECT ID, USERNAME, CHALLENGE_POLICY FROM USERS WHERE LOWER')) { const u = [...db.users.values()].find((x) => !x.deleted_at && x.username.toLowerCase() === String(s[0]).toLowerCase()); return out(u ? [u] : []); }
  if (t.startsWith('SELECT ID FROM TEAMS WHERE ID')) { const tm = db.teams.get(s[0]); return out(tm && tm.user_id === s[1] ? [{ id: tm.id }] : []); }
  if (t.startsWith('SELECT ID FROM CHALLENGES WHERE CHALLENGER_ID')) return out(db.challenges.filter((c) => c.challenger_id === s[0] && c.opponent_id === s[1] && c.status === s[2]));
  if (t.startsWith('SELECT USERNAME FROM USERS WHERE ID')) { const u = db.users.get(s[0]); return out(u ? [{ username: u.username }] : []); }
  if (t.startsWith('INSERT INTO CHALLENGES')) {
    db.challenges.push({ id: s[0], challenger_id: s[1], challenger_username: s[2], opponent_id: s[3], opponent_username: s[4], challenger_team_id: s[5], status: s[6], match_id: null, created_at: new Date(), expires_at: new Date(s[7]) });
    return out([], 1);
  }
  if (t.startsWith('SELECT * FROM CHALLENGES WHERE ID')) return out(db.challenges.filter((c) => c.id === s[0]));
  if (t.startsWith("UPDATE CHALLENGES SET STATUS = 'CANCELLED' WHERE ID")) {
    const c = db.challenges.find((x) => x.id === s[0] && x.challenger_id === s[1] && x.status === 'pending');
    if (c) c.status = 'cancelled';
    return out([], c ? 1 : 0);
  }
  if (t.startsWith('SELECT CI.*, U.USERNAME')) {
    const inv = db.invites.find((i) => i.token === s[0]);
    return out(inv ? [{ ...inv, challenger_username: db.users.get(inv.challenger_id)?.username }] : []);
  }
  if (t.startsWith('SELECT PASSWORD_HASH, DELETED_AT FROM USERS')) { const u = db.users.get(s[0]); return out(u ? [u] : []); }
  if (t.startsWith('UPDATE USERS SET USERNAME = $2')) { const u = db.users.get(s[0]); if (u) { u.username = s[1]; u.deleted_at = new Date().toISOString(); } return out([], 1); }
  return out([], 0);
}

export const poolMock = {
  query: async (text: string, params?: unknown[]) => fakeQuery(text, params),
  withTransaction: async (fn: (client: unknown) => unknown) => {
    // Snapshot for ROLLBACK, and real afterCommit wiring so pushes only fire on COMMIT.
    const snap = JSON.stringify({ f: db.friendships, r: db.requests, b: db.blocks, c: db.challenges });
    const users = [...db.users.values()].map((u) => ({ ...u }));
    const client = { query: async (text: string, params?: unknown[]) => fakeQuery(text, params), release: () => {} };
    beginAfterCommit(client);
    try {
      const result = await fn(client);
      flushAfterCommit(client);
      return result;
    } catch (err) {
      discardAfterCommit(client);
      const o = JSON.parse(snap, (k, v) => (typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) && k !== 'expires_at_raw' ? new Date(v) : v));
      db.friendships = o.f; db.requests = o.r; db.blocks = o.b; db.challenges = o.c;
      for (const u of users) db.users.set(u.id, u);
      db.requests.push(...db.committedElsewhere.splice(0));
      throw err;
    }
  },
  pool: { query: async () => ({ rows: [] }), connect: async () => ({}) },
};
