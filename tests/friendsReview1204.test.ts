/**
 * Fixes from REVIEW_FRIENDS_2026-12-04.md: S2 (resend push), S3 (challenge
 * issue limiter), S4 (block order), N1-N4, N9.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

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
import { A, B, TEAM_A, seed, auth, flush } from './helpers/friendsSetup.js';
import { _resetPresenceForTests, PRESENCE_WRITE_INTERVAL_MS } from '../src/services/presence.js';
import { SUMMARY_POLL_MS_FOR_TESTS } from './helpers/review1204Consts.js';

let app: import('express').Application;
beforeEach(async () => {
  seed(); notify.mockClear(); _resetPresenceForTests();
  const { createApp } = await import('../src/app.js');
  app = createApp();
});
const src = (f: string) => readFileSync(resolve(__dirname, '..', f), 'utf8');
const send = (from: string, body: object) => request(app).post('/friends/requests').set('Authorization', auth(from)).send(body);

describe('S2: cancel then resend', () => {
  it('lands the new request but pushes only once per 7 days', async () => {
    const s1 = await send(A, { userId: B });
    expect(s1.status).toBe(200);
    expect((await request(app).delete(`/friends/requests/${s1.body.data.requestId}`).set('Authorization', auth(A))).status).toBe(200);
    const s2 = await send(A, { userId: B });
    expect(s2.status).toBe(200);
    expect(s2.body.data.requestId).not.toBe(s1.body.data.requestId);
    await flush();
    expect(notify.mock.calls.filter((c) => (c as unknown[])[1] === 'FRIEND_REQUEST_RECEIVED')).toHaveLength(1);
    expect(db.requests.filter((r) => r.status === 'pending')).toHaveLength(1);
  });
  it('pushes again once the earlier request is older than 7 days', async () => {
    const s1 = await send(A, { userId: B });
    await request(app).delete(`/friends/requests/${s1.body.data.requestId}`).set('Authorization', auth(A));
    db.requests[0].created_at = new Date(Date.now() - 8 * 86_400_000);
    await send(A, { userId: B });
    await flush();
    expect(notify.mock.calls.filter((c) => (c as unknown[])[1] === 'FRIEND_REQUEST_RECEIVED')).toHaveLength(2);
  });
});

describe('S3: challenge issue limiter', () => {
  it('20 POST /challenges per hour per user, then 429', async () => {
    const issue = () => request(app).post('/challenges').set('Authorization', auth(A)).set('X-App-Version', '99.0.0').send({ opponentId: B, teamId: TEAM_A });
    for (let i = 0; i < 20; i++) expect((await issue()).status).not.toBe(429);
    const r = await issue();
    expect(r.status).toBe(429);
    expect(r.body.error.code).toBe('RATE_LIMITED');
    // other routes and other users are not affected
    expect((await request(app).get('/challenges').set('Authorization', auth(A)).set('X-App-Version', '99.0.0')).status).toBe(200);
    expect((await request(app).post('/challenges').set('Authorization', auth(B)).set('X-App-Version', '99.0.0').send({ opponentId: A, teamId: TEAM_A })).status).not.toBe(429);
  });
});

describe('S4: block cancels requests before removing the friendship', () => {
  it('runs cancel-pair-requests before remove-friend', async () => {
    db.log = [];
    expect((await request(app).post('/friends/blocks').set('Authorization', auth(A)).send({ userId: B })).status).toBe(200);
    const i = db.log.indexOf('cancel-pair-requests'), j = db.log.indexOf('remove-friend');
    expect(i).toBeGreaterThanOrEqual(0);
    expect(j).toBeGreaterThan(i);
  });
});

describe('nits', () => {
  it('N1: accept locks both users before the cap check', () => {
    expect(src('src/services/friendService.ts')).toMatch(/fr:alive-pair\*\/ SELECT[^`]*ORDER BY id FOR UPDATE/);
  });
  it('N2: daily cap counts only successful sends; a looser cap bounds every lookup', () => {
    const t = src('src/routes/friends.ts');
    expect(t).toMatch(/skipFailedRequests: true/);
    expect(t).toMatch(/r\.post\('\/requests', sendPerMinute, lookupPerDay, sendPerDay,/);
  });
  it('N4: logout does not stamp presence', async () => {
    db.log = [];
    await request(app).post('/auth/logout').set('Authorization', auth(A)).send({});
    expect(db.log.some((l) => l === 'touch')).toBe(false);
    await request(app).get('/friends').set('Authorization', auth(A));
    expect(db.log.some((l) => l === 'touch')).toBe(true);
  });
  it('N9: presence write throttle is shorter than the 60 s app poll', () => {
    expect(PRESENCE_WRITE_INTERVAL_MS).toBeLessThan(SUMMARY_POLL_MS_FOR_TESTS);
  });
});
