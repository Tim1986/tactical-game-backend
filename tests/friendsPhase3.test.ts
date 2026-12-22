/**
 * Friends phases 3-4 (FRIENDS_DESIGN.md 17): recent opponents, the friend link
 * (POST /friends/link, /l/f/ smart link, linkToken send).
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
vi.mock('../src/services/notificationService.js', () => ({ notifyUser: async () => {} }));

import { db, addUser } from './helpers/friendsFakeDb.js';
import { A, B, C, D, BOT, seed, auth } from './helpers/friendsSetup.js';
import { _resetPresenceForTests } from '../src/services/presence.js';

let app: import('express').Application;
beforeEach(async () => {
  seed(); _resetPresenceForTests();
  const { createApp } = await import('../src/app.js');
  app = createApp();
});

const ago = (min: number) => new Date(Date.now() - min * 60_000);
const match = (a: string, b: string, minAgo: number) => db.matches.push({ player_one_id: a, player_two_id: b, created_at: ago(minAgo) });
const recent = (who: string) => request(app).get('/friends/recent-opponents').set('Authorization', auth(who));

describe('GET /friends/recent-opponents', () => {
  it('distinct humans, newest first, either seat', async () => {
    match(A, B, 30); match(C, A, 10); match(A, B, 5);
    const r = await recent(A);
    expect(r.status).toBe(200);
    expect(r.body.data.opponents.map((o: { username: string }) => o.username)).toEqual(['bob', 'carol']);
    expect(r.body.data.opponents[0]).toEqual({ userId: B, username: 'bob', lastPlayed: expect.any(String) });
  });

  it('drops the bot, deleted accounts, friends, blocks both ways and old matches', async () => {
    const E = 'eeeeeeee-0000-4000-8000-000000000005';
    const F = 'ffffffff-0000-4000-8000-000000000006';
    addUser(E, 'erin', { deleted_at: new Date().toISOString() });
    addUser(F, 'frank');
    match(A, BOT, 1); match(A, E, 2); match(A, B, 3); match(A, C, 4); match(D, A, 5);
    db.matches.push({ player_one_id: A, player_two_id: F, created_at: ago(91 * 24 * 60) });
    db.friendships.push({ user_id: A, friend_id: B, nickname: null, note: null, created_at: new Date() },
      { user_id: B, friend_id: A, nickname: null, note: null, created_at: new Date() });
    db.blocks.push({ blocker_id: A, blocked_id: C, created_at: new Date() }, { blocker_id: D, blocked_id: A, created_at: new Date() });
    expect((await recent(A)).body.data.opponents).toEqual([]);
  });

  it('caps at 10', async () => {
    for (let i = 0; i < 12; i++) {
      const id = `99999999-0000-4000-8000-${String(i).padStart(12, '0')}`;
      addUser(id, `p${i}`); match(A, id, i + 1);
    }
    const ops = (await recent(A)).body.data.opponents;
    expect(ops).toHaveLength(10);
    expect(ops[0].username).toBe('p0');
  });

  it('needs auth', async () => {
    expect((await request(app).get('/friends/recent-opponents')).status).toBe(401);
  });
});

describe('POST /friends/link', () => {
  const link = (who: string, body: object = {}) => request(app).post('/friends/link').set('Authorization', auth(who)).send(body);

  it('creates once, then returns the same token; rotate replaces it', async () => {
    const a = await link(A);
    expect(a.status).toBe(200);
    expect(a.body.data.token).toMatch(/^[A-Za-z0-9_-]{12}$/);
    expect(a.body.data.shareUrl).toMatch(new RegExp(`/l/f/${a.body.data.token}$`));
    expect(db.users.get(A)!.friend_link_token).toBe(a.body.data.token);
    expect((await link(A)).body.data.token).toBe(a.body.data.token);
    const r = await link(A, { rotate: true });
    expect(r.body.data.token).not.toBe(a.body.data.token);
    expect(db.users.get(A)!.friend_link_token).toBe(r.body.data.token);
  });

  it('a link send creates a normal pending request to the owner; a rotated link stops working', async () => {
    const old = (await link(A)).body.data.token;
    const s = await request(app).post('/friends/requests').set('Authorization', auth(B)).send({ linkToken: old });
    expect(s.body.data).toMatchObject({ status: 'pending', userId: A, username: 'alice' });
    expect(db.friendships).toEqual([]);
    await link(A, { rotate: true });
    const s2 = await request(app).post('/friends/requests').set('Authorization', auth(C)).send({ linkToken: old });
    expect(s2.status).toBe(404);
    expect(s2.body.error.code).toBe('NOT_FOUND');
  });

  it('opening your own link says "That\'s you."', async () => {
    const t = (await link(A)).body.data.token;
    const s = await request(app).post('/friends/requests').set('Authorization', auth(A)).send({ linkToken: t });
    expect(s.body.error.code).toBe('CONFLICT');
  });

  it('rejects unknown keys and non-boolean rotate', async () => {
    expect((await link(A, { rotate: 'yes' })).status).toBe(422);
    expect((await link(A, { token: 'x' })).status).toBe(422);
  });

  it('limits rotate to 10 per day per user; plain share is not counted (N3)', async () => {
    for (let i = 0; i < 15; i++) expect((await link(A)).status).toBe(200);
    for (let i = 0; i < 10; i++) expect((await link(A, { rotate: true })).status).toBe(200);
    const r = await link(A, { rotate: true });
    expect(r.status).toBe(429);
    expect(r.body.error.code).toBe('RATE_LIMITED');
    expect((await link(A)).status).toBe(200);
    expect((await link(B, { rotate: true })).status).toBe(200);
  });
});

describe('GET /l/f/:token', () => {
  it('serves the smart-link page with the friend scheme', async () => {
    const r = await request(app).get('/l/f/AbC_123-xyz0');
    expect(r.status).toBe(200);
    expect(r.text).toContain('Friend request');
    expect(r.text).toContain('://friend/AbC_123-xyz0');
    expect(r.text).not.toContain('class="code"');
  });
  it('rejects bad tokens', async () => {
    expect((await request(app).get('/l/f/a%3Cb')).status).toBe(404);
  });
});
