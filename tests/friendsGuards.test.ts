/**
 * Friends guards: send-order checks, limits, block, ownership, validation,
 * challenge link-up, invite-claim block, account deletion, rate limits.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';

// vi.hoisted: static src imports below are hoisted above plain statements, so
// config would read the local .env secret first (test tokens then fail with 401).
vi.hoisted(() => {
  process.env.DATABASE_URL = 'postgres://fake@localhost/fake';
  process.env.JWT_ACCESS_SECRET = 'test-access-secret-long-enough-for-hs256';
  process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-long-enough-for-hs256';
  process.env.RATE_LIMIT_API_MAX = '100000';
  process.env.RATE_LIMIT_AUTH_MAX = '100000';
});

vi.mock('../src/db/pool.js', async () => (await import('./helpers/friendsFakeDb.js')).poolMock);
const notify = vi.fn(async () => {});
vi.mock('../src/services/notificationService.js', () => ({ notifyUser: (...a: unknown[]) => notify(...(a as [])) }));

import { db, addUser } from './helpers/friendsFakeDb.js';
import { A, B, C, D, BOT, TEAM_A, seed, auth, flush } from './helpers/friendsSetup.js';
import { _resetPresenceForTests } from '../src/services/presence.js';

let app: import('express').Application;
beforeEach(async () => {
  seed(); notify.mockClear(); _resetPresenceForTests();
  db.teams.set(TEAM_A, { id: TEAM_A, user_id: A });
  const { createApp } = await import('../src/app.js');
  app = createApp();
});

const send = (from: string, body: object) => request(app).post('/friends/requests').set('Authorization', auth(from)).send(body);
const code = (r: request.Response) => r.body.error?.code;
let n = 0;
const mkUser = () => { const id = `eeeeeeee-0000-4000-8000-${String(++n).padStart(12, '0')}`; addUser(id, `u${n}`); return id; };
const friendRows = (a: string, b: string) => {
  const t = new Date();
  db.friendships.push({ user_id: a, friend_id: b, nickname: null, note: null, created_at: t }, { user_id: b, friend_id: a, nickname: null, note: null, created_at: t });
};
const pendingReq = (from: string, to: string) => {
  const r = { id: `ffffffff-0000-4000-8000-${String(++n).padStart(12, '0')}`, from_user_id: from, to_user_id: to, status: 'pending', created_at: new Date(), resolved_at: null, expires_at: new Date(Date.now() + 86_400_000) };
  db.requests.push(r); return r;
};

describe('send guards', () => {
  it('unknown, deleted and bot answer NOT_FOUND; self is CONFLICT', async () => {
    expect(code(await send(A, { username: 'nobody' }))).toBe('NOT_FOUND');
    db.users.get(B)!.deleted_at = new Date().toISOString();
    expect(code(await send(A, { userId: B }))).toBe('NOT_FOUND');
    expect(code(await send(A, { userId: BOT }))).toBe('NOT_FOUND');
    expect(code(await send(A, { username: 'fable' }))).toBe('NOT_FOUND');
    const self = await send(A, { username: 'alice' });
    expect(self.status).toBe(409);
    expect(code(self)).toBe('CONFLICT');
  });

  it('a tombstone name is rejected by the username schema', async () => {
    expect((await send(A, { username: 'deleted-abcdef123456' })).status).toBe(422);
  });

  it('already friends, you blocked them', async () => {
    friendRows(A, B);
    expect(code(await send(A, { username: 'bob' }))).toBe('ALREADY_FRIENDS');
    db.blocks.push({ blocker_id: A, blocked_id: C, created_at: new Date() });
    expect(code(await send(A, { username: 'carol' }))).toBe('YOU_BLOCKED');
  });

  it('NOT_ACCEPTING: blocked by them, requests off, their inbox full, their list full', async () => {
    db.blocks.push({ blocker_id: B, blocked_id: A, created_at: new Date() });
    expect(code(await send(A, { username: 'bob' }))).toBe('NOT_ACCEPTING');
    db.users.get(C)!.allow_friend_requests = false;
    expect(code(await send(A, { username: 'carol' }))).toBe('NOT_ACCEPTING');
    for (let i = 0; i < 50; i++) pendingReq(mkUser(), D);
    expect(code(await send(A, { username: 'dave' }))).toBe('NOT_ACCEPTING');
    const E = mkUser();
    for (let i = 0; i < 100; i++) friendRows(E, mkUser());
    expect(code(await send(A, { userId: E }))).toBe('NOT_ACCEPTING');
  });

  it('LIST_FULL at 100 friends, TOO_MANY_PENDING at 10 outgoing', async () => {
    for (let i = 0; i < 10; i++) pendingReq(A, mkUser());
    expect(code(await send(A, { username: 'bob' }))).toBe('TOO_MANY_PENDING');
    db.requests = [];
    for (let i = 0; i < 100; i++) friendRows(A, mkUser());
    expect(code(await send(A, { username: 'bob' }))).toBe('LIST_FULL');
  });

  it('accept refused when either list is full; no push', async () => {
    const r = pendingReq(B, A);
    for (let i = 0; i < 100; i++) friendRows(B, mkUser());
    const res = await request(app).post(`/friends/requests/${r.id}/accept`).set('Authorization', auth(A));
    expect(code(res)).toBe('THEIR_LIST_FULL');
    const r2 = pendingReq(C, A);
    db.friendships = [];
    for (let i = 0; i < 100; i++) friendRows(A, mkUser());
    expect(code(await request(app).post(`/friends/requests/${r2.id}/accept`).set('Authorization', auth(A)))).toBe('LIST_FULL');
    await flush();
    expect(notify).not.toHaveBeenCalled();
  });

  it('exactly one of username/userId/linkToken', async () => {
    expect((await send(A, {})).status).toBe(422);
    expect((await send(A, { username: 'bob', userId: B })).status).toBe(422);
    expect((await send(A, { userId: 'not-a-uuid' })).status).toBe(422);
  });

  it('link token sends a normal request to the owner', async () => {
    db.users.get(B)!.friend_link_token = 'tok_abcdefgh';
    const r = await send(A, { linkToken: 'tok_abcdefgh' });
    expect(r.body.data).toMatchObject({ status: 'pending', userId: B });
  });
});

describe('ownership', () => {
  it("another user's request id returns 404 for accept, decline and cancel", async () => {
    const r = pendingReq(A, B);
    expect((await request(app).post(`/friends/requests/${r.id}/accept`).set('Authorization', auth(C))).status).toBe(404);
    expect((await request(app).post(`/friends/requests/${r.id}/decline`).set('Authorization', auth(C))).status).toBe(404);
    expect((await request(app).delete(`/friends/requests/${r.id}`).set('Authorization', auth(C))).status).toBe(404);
    // Sender cannot accept their own request; recipient cannot cancel it.
    expect((await request(app).post(`/friends/requests/${r.id}/accept`).set('Authorization', auth(A))).status).toBe(404);
    expect((await request(app).delete(`/friends/requests/${r.id}`).set('Authorization', auth(B))).status).toBe(404);
    expect(db.requests[0].status).toBe('pending');
  });

  it('edit and remove on a non-friend return 404 and touch nothing', async () => {
    friendRows(A, B);
    expect((await request(app).put(`/friends/${B}`).set('Authorization', auth(C)).send({ note: 'x' })).status).toBe(404);
    expect((await request(app).delete(`/friends/${B}`).set('Authorization', auth(C))).status).toBe(404);
    expect(db.friendships).toHaveLength(2);
  });
});

describe('validation', () => {
  beforeEach(() => friendRows(A, B));
  const put = (body: object) => request(app).put(`/friends/${B}`).set('Authorization', auth(A)).send(body);
  it('nickname 25 and note 121 rejected; 24 and 120 accepted', async () => {
    expect((await put({ nickname: 'x'.repeat(25) })).status).toBe(422);
    expect((await put({ note: 'x'.repeat(121) })).status).toBe(422);
    expect((await put({ nickname: 'x'.repeat(24), note: 'y'.repeat(120) })).status).toBe(200);
  });
  it('malformed uuid params return 422', async () => {
    expect((await request(app).put('/friends/abc').set('Authorization', auth(A)).send({ note: 'x' })).status).toBe(422);
    expect((await request(app).delete('/friends/abc').set('Authorization', auth(A))).status).toBe(422);
    expect((await request(app).post('/friends/requests/abc/accept').set('Authorization', auth(A))).status).toBe(422);
    expect((await request(app).delete('/friends/blocks/abc').set('Authorization', auth(A))).status).toBe(422);
  });
  it('unknown body keys are rejected', async () => {
    expect((await put({ nickname: 'a', evil: 1 })).status).toBe(422);
  });
});

describe('block', () => {
  it('removes friendship, cancels requests and challenges both ways; blocked user gets generic messages; unblock restores nothing', async () => {
    friendRows(A, B);
    pendingReq(B, A);
    db.challenges.push({ id: 'c1', challenger_id: B, challenger_username: 'bob', opponent_id: A, opponent_username: 'alice', challenger_team_id: 't', status: 'pending', match_id: null, created_at: new Date(), expires_at: new Date(Date.now() + 1e7) });
    const r = await request(app).post('/friends/blocks').set('Authorization', auth(A)).send({ userId: B });
    expect(r.status).toBe(200);
    expect(db.friendships).toHaveLength(0);
    expect(db.requests[0].status).toBe('cancelled');
    expect(db.challenges[0].status).toBe('cancelled');
    await flush();
    expect(notify).not.toHaveBeenCalled();

    expect(code(await send(B, { username: 'alice' }))).toBe('NOT_ACCEPTING');
    const ch = await request(app).post('/challenges').set('Authorization', auth(B)).set('X-App-Version', '99.0.0')
      .send({ opponentId: A, teamId: TEAM_A });
    expect(ch.body.error.message).toBe("This player isn't accepting challenges right now.");

    const bl = await request(app).get('/friends/blocks').set('Authorization', auth(A));
    expect(bl.body.data.blocks).toEqual([{ userId: B, username: 'bob', since: expect.any(String) }]);

    expect((await request(app).delete(`/friends/blocks/${B}`).set('Authorization', auth(A))).status).toBe(200);
    expect(db.blocks).toHaveLength(0);
    expect(db.friendships).toHaveLength(0);
    expect((await request(app).delete(`/friends/blocks/${B}`).set('Authorization', auth(A))).status).toBe(404);
  });

  it('blocking a non-friend works; self and bot are refused; 200 cap', async () => {
    expect((await request(app).post('/friends/blocks').set('Authorization', auth(A)).send({ userId: C })).status).toBe(200);
    expect(code(await request(app).post('/friends/blocks').set('Authorization', auth(A)).send({ userId: A }))).toBe('CONFLICT');
    expect(code(await request(app).post('/friends/blocks').set('Authorization', auth(A)).send({ userId: BOT }))).toBe('NOT_FOUND');
    for (let i = 0; i < 199; i++) db.blocks.push({ blocker_id: A, blocked_id: mkUser(), created_at: new Date() });
    expect(code(await request(app).post('/friends/blocks').set('Authorization', auth(A)).send({ userId: D }))).toBe('BLOCK_LIST_FULL');
  });

  it('a blocked player cannot claim your invite link', async () => {
    db.blocks.push({ blocker_id: A, blocked_id: B, created_at: new Date() });
    db.invites.push({ id: 'i1', token: 'TOKEN123abcd', challenger_id: A, challenger_team_id: TEAM_A, status: 'open', claimed_by: null, match_id: null, expires_at: new Date(Date.now() + 1e7).toISOString(), created_at: new Date().toISOString() });
    const r = await request(app).post('/challenges/invite/TOKEN123abcd/claim').set('Authorization', auth(B)).set('X-App-Version', '99.0.0')
      .send({ teamId: 'bbbb0000-bbbb-4bbb-8bbb-bbbbbbbbbbbb' });
    expect(r.status).toBe(409);
    expect(r.body.error.message).toBe("This player isn't accepting challenges right now.");
  });
});

describe('challenge a friend', () => {
  const issue = (from: string, body: object) => request(app).post('/challenges').set('Authorization', auth(from)).set('X-App-Version', '99.0.0').send(body);

  it('opponentId path creates a pending challenge and pushes', async () => {
    const r = await issue(A, { opponentId: B, teamId: TEAM_A });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ opponentUsername: 'bob', status: 'pending' });
    await flush();
    expect(notify).toHaveBeenCalledWith(B, 'CHALLENGE_RECEIVED', expect.objectContaining({ challengerUsername: 'alice' }));
  });

  it('exactly one of opponentUsername / opponentId', async () => {
    expect((await issue(A, { teamId: TEAM_A })).status).toBe(422);
    expect((await issue(A, { opponentId: B, opponentUsername: 'bob', teamId: TEAM_A })).status).toBe(422);
  });

  it("challenge_policy 'friends' refuses non-friends, allows friends", async () => {
    db.users.get(B)!.challenge_policy = 'friends';
    expect((await issue(A, { opponentUsername: 'bob', teamId: TEAM_A })).body.error.message).toBe("This player isn't accepting challenges right now.");
    friendRows(A, B);
    expect((await issue(A, { opponentUsername: 'bob', teamId: TEAM_A })).status).toBe(200);
  });

  it('deleted opponent and the bot are not found (gap 1)', async () => {
    db.users.get(B)!.deleted_at = new Date().toISOString();
    expect((await issue(A, { opponentId: B, teamId: TEAM_A })).body.error.message).toBe('Player not found');
    expect((await issue(A, { opponentId: BOT, teamId: TEAM_A })).body.error.message).toBe('Player not found');
  });

  it('sender can cancel a pending challenge; others cannot; not twice (gap 2)', async () => {
    const r = await issue(A, { opponentId: B, teamId: TEAM_A });
    const id = r.body.data.challengeId;
    expect((await request(app).delete(`/challenges/${id}`).set('Authorization', auth(B)).set('X-App-Version', '99.0.0')).status).toBe(404);
    expect((await request(app).delete(`/challenges/${id}`).set('Authorization', auth(A)).set('X-App-Version', '99.0.0')).status).toBe(200);
    expect(db.challenges[0].status).toBe('cancelled');
    expect((await request(app).delete(`/challenges/${id}`).set('Authorization', auth(A)).set('X-App-Version', '99.0.0')).status).toBe(409);
    expect((await request(app).delete('/challenges/abc').set('Authorization', auth(A)).set('X-App-Version', '99.0.0')).status).toBe(400);
  });
});

describe('account deletion', () => {
  it('removes friendships, requests and blocks in both directions', async () => {
    const { deleteAccount } = await import('../src/services/userService.js');
    db.users.get(A)!.password_hash = bcrypt.hashSync('pw', 4);
    db.users.get(A)!.friend_link_token = 'tok';
    friendRows(A, B);
    friendRows(C, D);
    pendingReq(A, C); pendingReq(D, A);
    db.blocks.push({ blocker_id: A, blocked_id: D, created_at: new Date() }, { blocker_id: C, blocked_id: A, created_at: new Date() });
    await deleteAccount(A, 'pw');
    expect(db.friendships.every((f) => f.user_id !== A && f.friend_id !== A)).toBe(true);
    expect(db.friendships).toHaveLength(2);
    expect(db.requests).toHaveLength(0);
    expect(db.blocks).toHaveLength(0);
    expect(db.users.get(A)).toMatchObject({ friend_link_token: null, show_online: false });
    expect((await request(app).get('/friends').set('Authorization', auth(B))).body.data.friends).toEqual([]);
  });
});

describe('rate limits', () => {
  it('requests: 5 per minute per user, 429 with the standard body', async () => {
    const targets = [B, C, D, mkUser(), mkUser(), mkUser()];
    const res = [];
    for (const t of targets) res.push(await send(A, { userId: t }));
    expect(res.slice(0, 5).every((r) => r.status === 200)).toBe(true);
    expect(res[5].status).toBe(429);
    expect(res[5].body).toEqual({ success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests. Try again later.' } });
    // Keyed on the user, not the IP.
    expect((await send(B, { userId: C })).status).toBe(200);
  });

  it('shared write limiter: 30 per minute', async () => {
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await request(app).put('/friends/settings').set('Authorization', auth(A)).send({ showOnline: true })).status;
    expect(last).toBe(429);
  });
});
