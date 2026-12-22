/**
 * Friends list: request lifecycle, list, presence, labels, remove, pushes.
 * supertest against createApp() with an in-memory fake DB (FRIENDS_DESIGN.md section 15).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';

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

import { db } from './helpers/friendsFakeDb.js';
import { A, B, C, seed, auth, flush } from './helpers/friendsSetup.js';
import { _resetPresenceForTests, presenceOf } from '../src/services/presence.js';

let app: import('express').Application;
beforeEach(async () => {
  seed(); notify.mockClear(); _resetPresenceForTests();
  const { createApp } = await import('../src/app.js');
  app = createApp();
});

const send = (from: string, body: object) => request(app).post('/friends/requests').set('Authorization', auth(from)).send(body);
const list = (who: string) => request(app).get('/friends').set('Authorization', auth(who));
const pushTypes = () => notify.mock.calls.map((c) => (c as unknown[])[1]);

describe('friend requests', () => {
  it('send then accept: symmetric rows, both lists, one accepted push after commit', async () => {
    const s = await send(A, { username: 'BOB' });
    expect(s.status).toBe(200);
    expect(s.body.data).toMatchObject({ status: 'pending', userId: B, username: 'bob' });
    await flush();
    expect(notify).toHaveBeenCalledWith(B, 'FRIEND_REQUEST_RECEIVED', { requestId: s.body.data.requestId, fromUsername: 'alice' });

    const inc = await list(B);
    expect(inc.body.data.incoming).toHaveLength(1);
    expect((await list(A)).body.data.outgoing[0].username).toBe('bob');

    notify.mockClear();
    const acc = await request(app).post(`/friends/requests/${s.body.data.requestId}/accept`).set('Authorization', auth(B));
    expect(acc.status).toBe(200);
    expect(acc.body.data).toMatchObject({ status: 'accepted', userId: A, username: 'alice' });
    await flush();
    expect(pushTypes()).toEqual(['FRIEND_REQUEST_ACCEPTED']);
    expect(notify).toHaveBeenCalledWith(A, 'FRIEND_REQUEST_ACCEPTED', { userId: B, username: 'bob' });

    expect(db.friendships.map((f) => `${f.user_id}>${f.friend_id}`).sort()).toEqual([`${A}>${B}`, `${B}>${A}`].sort());
    const la = (await list(A)).body.data;
    expect(la.friends.map((f: { userId: string }) => f.userId)).toEqual([B]);
    expect(la.outgoing).toEqual([]);
    expect((await list(B)).body.data.friends[0].userId).toBe(A);
    expect(la.limits).toMatchObject({ friends: 100, pendingOutgoing: 10, pendingIncoming: 50, blocks: 200 });
  });

  it('send by userId works', async () => {
    const s = await send(A, { userId: B });
    expect(s.body.data.status).toBe('pending');
  });

  it('duplicate send is idempotent with no second push', async () => {
    const s1 = await send(A, { username: 'bob' });
    const s2 = await send(A, { username: 'bob' });
    expect(s2.status).toBe(200);
    expect(s2.body.data.requestId).toBe(s1.body.data.requestId);
    await flush();
    expect(pushTypes()).toEqual(['FRIEND_REQUEST_RECEIVED']);
    expect(db.requests).toHaveLength(1);
  });

  it('crossing request auto-accepts', async () => {
    await send(A, { username: 'bob' });
    notify.mockClear();
    const s = await send(B, { username: 'alice' });
    expect(s.body.data.status).toBe('accepted');
    await flush();
    expect(notify).toHaveBeenCalledWith(A, 'FRIEND_REQUEST_ACCEPTED', expect.anything());
    expect(db.friendships).toHaveLength(2);
  });

  it('simultaneous sends: unique violation reruns once and lands on accept', async () => {
    // B's request lands between A's checks and A's insert.
    db.failNextInsertRequestWith = () => {
      const row = { id: 'eeeeeeee-0000-4000-8000-000000000009', from_user_id: B, to_user_id: A, status: 'pending',
        created_at: new Date(), resolved_at: null, expires_at: new Date(Date.now() + 86_400_000) };
      db.requests.push(row); db.committedElsewhere.push(row);
    };
    const s = await send(A, { username: 'bob' });
    expect(s.status).toBe(200);
    expect(s.body.data.status).toBe('accepted');
    expect(db.friendships).toHaveLength(2);
  });

  it('decline is silent; resend within 7 days is NOT_ACCEPTING; after 7 days works', async () => {
    const s = await send(A, { username: 'bob' });
    await flush(); notify.mockClear();
    const d = await request(app).post(`/friends/requests/${s.body.data.requestId}/decline`).set('Authorization', auth(B));
    expect(d.status).toBe(200);
    await flush();
    expect(notify).not.toHaveBeenCalled();
    expect((await list(A)).body.data.outgoing).toEqual([]);
    const again = await send(A, { username: 'bob' });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('NOT_ACCEPTING');
    db.requests[0].resolved_at = new Date(Date.now() - 8 * 86_400_000);
    expect((await send(A, { username: 'bob' })).body.data.status).toBe('pending');
  });

  it('cancel; cancel after accept returns 409', async () => {
    const s = await send(A, { username: 'bob' });
    const c = await request(app).delete(`/friends/requests/${s.body.data.requestId}`).set('Authorization', auth(A));
    expect(c.status).toBe(200);
    expect((await list(B)).body.data.incoming).toEqual([]);
    const s2 = await send(A, { username: 'bob' });
    await request(app).post(`/friends/requests/${s2.body.data.requestId}/accept`).set('Authorization', auth(B));
    const late = await request(app).delete(`/friends/requests/${s2.body.data.requestId}`).set('Authorization', auth(A));
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('NOT_PENDING');
  });

  it('a 31-day-old request is not listed and cannot be accepted; cron expires and prunes', async () => {
    const s = await send(A, { username: 'bob' });
    db.requests[0].expires_at = new Date(Date.now() - 86_400_000);
    expect((await list(B)).body.data.incoming).toEqual([]);
    const acc = await request(app).post(`/friends/requests/${s.body.data.requestId}/accept`).set('Authorization', auth(B));
    expect(acc.status).toBe(404);
    const { pruneFriendRequests } = await import('../src/services/friendService.js');
    await pruneFriendRequests();
    expect(db.requests[0].status).toBe('expired');
    db.requests[0].resolved_at = new Date(Date.now() - 31 * 86_400_000);
    await pruneFriendRequests();
    expect(db.requests).toHaveLength(0);
  });

  it('an expired pending row does not block a fresh request', async () => {
    await send(A, { username: 'bob' });
    db.requests[0].expires_at = new Date(Date.now() - 1000);
    const s = await send(A, { username: 'bob' });
    expect(s.body.data.status).toBe('pending');
    expect(db.requests.map((r) => r.status).sort()).toEqual(['expired', 'pending']);
  });
});

describe('summary, presence, labels, remove, settings', () => {
  async function befriend(x: string, y: string, yName: string) {
    const s = await send(x, { username: yName });
    await request(app).post(`/friends/requests/${s.body.data.requestId}/accept`).set('Authorization', auth(y));
  }

  it('summary gives incoming and online counts, and stamps presence', async () => {
    await befriend(A, B, 'bob');
    await send(C, { username: 'alice' });
    db.users.get(B)!.last_active_at = null;
    let r = await request(app).get('/friends/summary').set('Authorization', auth(A));
    expect(r.body.data).toEqual({ incomingCount: 1, onlineCount: 0 });
    _resetPresenceForTests();
    await request(app).get('/friends/summary').set('Authorization', auth(B));
    r = await request(app).get('/friends/summary').set('Authorization', auth(A));
    expect(r.body.data.onlineCount).toBe(1);
  });

  it('friend row: online, coarse last-seen, hidden when show_online is off, never a timestamp', async () => {
    await befriend(A, B, 'bob');
    const bob = db.users.get(B)!;
    bob.last_active_at = new Date(Date.now() - 60_000);
    let f = (await list(A)).body.data.friends[0];
    expect(f).toMatchObject({ userId: B, username: 'bob', nickname: null, note: null, online: true, lastSeen: null });
    expect(typeof f.since).toBe('string');
    expect(Object.keys(f).sort()).toEqual(['lastSeen', 'nickname', 'note', 'online', 'since', 'userId', 'username']);
    bob.last_active_at = new Date(Date.now() - 5 * 3_600_000);
    f = (await list(A)).body.data.friends[0];
    expect(f).toMatchObject({ online: false, lastSeen: 'today' });
    const { since: _since, ...rest } = f;
    expect(JSON.stringify(rest)).not.toMatch(/\d{4}-\d\d-\d\dT/);
    await request(app).put('/friends/settings').set('Authorization', auth(B)).send({ showOnline: false });
    bob.last_active_at = new Date();
    f = (await list(A)).body.data.friends[0];
    expect(f).toMatchObject({ online: false, lastSeen: null });
    // Hiding yourself does not hide others from you.
    db.users.get(A)!.last_active_at = new Date();
    expect((await list(B)).body.data.friends[0].online).toBe(true);
  });

  it('presence bucket edges', () => {
    const now = 1_000_000_000_000;
    const at = (ms: number) => new Date(now - ms);
    expect(presenceOf(at(180_000), true, now)).toEqual({ online: true, lastSeen: null });
    expect(presenceOf(at(180_001), true, now)).toEqual({ online: false, lastSeen: 'hour' });
    expect(presenceOf(at(3_600_000), true, now).lastSeen).toBe('today');
    expect(presenceOf(at(86_400_000), true, now).lastSeen).toBe('week');
    expect(presenceOf(at(7 * 86_400_000), true, now).lastSeen).toBe('older');
    expect(presenceOf(null, true, now)).toEqual({ online: false, lastSeen: 'older' });
    expect(presenceOf(at(0), false, now)).toEqual({ online: false, lastSeen: null });
  });

  it('presence throttle: many requests in a minute make one write', async () => {
    db.log = [];
    for (let i = 0; i < 5; i++) await request(app).get('/friends/summary').set('Authorization', auth(C));
    expect(db.log.filter((l) => l === 'touch')).toHaveLength(1);
  });

  it('nickname and note: set, clear with null, control chars stripped, private to the owner', async () => {
    await befriend(A, B, 'bob');
    const r = await request(app).put(`/friends/${B}`).set('Authorization', auth(A)).send({ nickname: '  Bobby\n\t ', note: 'plays\u0007 rangers' });
    expect(r.status).toBe(200);
    expect(r.body.data).toEqual({ nickname: 'Bobby', note: 'plays rangers' });
    const r2 = await request(app).put(`/friends/${B}`).set('Authorization', auth(A)).send({ nickname: null });
    expect(r2.body.data).toEqual({ nickname: null, note: 'plays rangers' });
    const r3 = await request(app).put(`/friends/${B}`).set('Authorization', auth(A)).send({ note: '   ' });
    expect(r3.body.data.note).toBeNull();
    expect((await list(B)).body.data.friends[0]).toMatchObject({ nickname: null, note: null });
  });

  it('remove deletes both rows silently; a second remove is 404', async () => {
    await befriend(A, B, 'bob');
    await flush(); notify.mockClear();
    expect((await request(app).delete(`/friends/${B}`).set('Authorization', auth(A))).status).toBe(200);
    expect(db.friendships).toHaveLength(0);
    await flush();
    expect(notify).not.toHaveBeenCalled();
    expect((await request(app).delete(`/friends/${B}`).set('Authorization', auth(A))).status).toBe(404);
  });

  it('settings get and put', async () => {
    const g = await request(app).get('/friends/settings').set('Authorization', auth(A));
    expect(g.body.data).toEqual({ showOnline: true, allowFriendRequests: true, challengePolicy: 'everyone' });
    const p = await request(app).put('/friends/settings').set('Authorization', auth(A)).send({ challengePolicy: 'friends' });
    expect(p.body.data.challengePolicy).toBe('friends');
    expect(p.body.data.showOnline).toBe(true);
    expect((await request(app).put('/friends/settings').set('Authorization', auth(A)).send({ challengePolicy: 'nobody' })).status).toBe(422);
  });

  it('requires auth', async () => {
    expect((await request(app).get('/friends')).status).toBe(401);
  });

  it('unknown /friends path is a JSON 404', async () => {
    const r = await request(app).get('/friends/nope/deeper').set('Authorization', auth(A));
    expect(r.status).toBe(404);
    expect(r.body.success).toBe(false);
  });
});
