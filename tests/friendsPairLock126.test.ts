/** Review 126 #12: block, request and challenge share a per-pair lock. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';

process.env.DATABASE_URL = 'postgres://fake@localhost/fake';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-long-enough-for-hs256';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-long-enough-for-hs256';
process.env.RATE_LIMIT_API_MAX = '100000';
process.env.RATE_LIMIT_AUTH_MAX = '100000';

vi.mock('../src/db/pool.js', async () => (await import('./helpers/friendsFakeDb.js')).poolMock);
vi.mock('../src/services/notificationService.js', () => ({ notifyUser: vi.fn(async () => {}) }));

import { db } from './helpers/friendsFakeDb.js';
import { A, B, seed, auth } from './helpers/friendsSetup.js';

let app: import('express').Application;
beforeEach(async () => { seed(); const { createApp } = await import('../src/app.js'); app = createApp(); });

describe('pair lock', () => {
  it('uses one key per unordered pair', async () => {
    const { lockPair } = await import('../src/services/friendService.js');
    const keys: unknown[] = [];
    const c = { query: async (_t: string, p?: unknown[]) => { keys.push(p?.[0]); return { rows: [] }; } };
    await lockPair(c, 'b', 'a'); await lockPair(c, 'a', 'b');
    expect(keys[0]).toBe(keys[1]);
  });
  it('is taken by send-request and block', async () => {
    db.log.length = 0;
    await request(app).post('/friends/requests').set('Authorization', auth(A)).send({ userId: B });
    expect(db.log).toContain('pair-lock');
    db.log.length = 0;
    await request(app).post('/friends/blocks').set('Authorization', auth(A)).send({ userId: B });
    expect(db.log).toContain('pair-lock');
  });
});
