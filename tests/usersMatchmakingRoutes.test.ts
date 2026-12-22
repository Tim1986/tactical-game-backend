/**
 * HTTP tests for src/routes/users.ts and src/routes/matchmaking.ts
 * (AUDIT_TEST_GAPS_2026-12-04 #5, #7). Services are mocked; the error classes
 * stay real so the route's instanceof mapping is what is tested.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';

process.env.DATABASE_URL ||= 'postgres://fake@localhost/fake';
process.env.JWT_ACCESS_SECRET ||= 'test-access-secret-0123456789abcdef';
process.env.JWT_REFRESH_SECRET ||= 'test-refresh-secret-0123456789abcdef';

type Res = { rows: unknown[]; rowCount?: number } | undefined;
let handler: (sql: string, params?: unknown[]) => Res = () => ({ rows: [] });
const calls: Array<{ sql: string; params?: unknown[] }> = [];
const run = async (sql: string, params?: unknown[]) => { calls.push({ sql, params }); return handler(sql, params) ?? { rows: [], rowCount: 0 }; };
vi.mock('../src/db/pool.js', () => ({
  query: vi.fn(run),
  withTransaction: vi.fn(async (fn: (c: unknown) => Promise<unknown>) => fn({ query: run })),
  checkDatabaseConnection: vi.fn(),
  pingDatabase: vi.fn(async () => true),
}));
const forfeitMatch = vi.fn(async () => {});
vi.mock('../src/services/matchService.js', async (orig) => ({ ...(await orig<object>()), forfeitMatch: (...a: unknown[]) => forfeitMatch(...a) }));
const mm = { enterQueue: vi.fn(), leaveQueue: vi.fn(), getQueueStatus: vi.fn() };
vi.mock('../src/services/matchmakingService.js', async (orig) => ({
  ...(await orig<object>()),
  enterQueue: (...a: unknown[]) => mm.enterQueue(...a),
  leaveQueue: (...a: unknown[]) => mm.leaveQueue(...a),
  getQueueStatus: (...a: unknown[]) => mm.getQueueStatus(...a),
}));

const { createApp } = await import('../src/app.js');
const mmService = await import('../src/services/matchmakingService.js');
const app = createApp();
const USER = '11111111-1111-4111-8111-111111111111';
const TEAM = '22222222-2222-4222-8222-222222222222';
const auth = `Bearer ${jwt.sign({ sub: USER, username: 'tester' }, process.env.JWT_ACCESS_SECRET!)}`;
const userRow = { id: USER, username: 'tester', email: 't@x.io', elo: 1200, account_level: 3, xp: 0, wins: 0, losses: 0,
  created_at: new Date(), last_active_at: new Date(), deleted_at: null };

beforeEach(() => {
  calls.length = 0; forfeitMatch.mockClear();
  handler = (sql) => (sql.includes('FROM users') ? { rows: [userRow], rowCount: 1 } : { rows: [], rowCount: 0 });
  Object.values(mm).forEach((f) => f.mockReset());
});

describe('users routes', () => {
  it('401 without a token', async () => {
    expect((await request(app).get('/users/me')).status).toBe(401);
  });
  it('GET /users/me 200, and 404 when the row is gone', async () => {
    const ok = await request(app).get('/users/me').set('Authorization', auth);
    expect(ok.status).toBe(200);
    expect(ok.body.data.username).toBe('tester');
    expect(JSON.stringify(ok.body)).not.toMatch(/password/i);
    handler = () => ({ rows: [] });
    expect((await request(app).get('/users/me').set('Authorization', auth)).status).toBe(404);
  });
  it('GET /users/:id/profile 200 / 404', async () => {
    const ok = await request(app).get(`/users/${USER}/profile`).set('Authorization', auth);
    expect(ok.status).toBe(200);
    expect(ok.body.data).not.toHaveProperty('email');
    handler = () => ({ rows: [] });
    expect((await request(app).get(`/users/${USER}/profile`).set('Authorization', auth)).status).toBe(404);
  });
  it.each([['ab'], ['x'.repeat(21)], ['bad name!'], [undefined]])('PUT /users/me 422 for username %s', async (username) => {
    const res = await request(app).put('/users/me').set('Authorization', auth).send({ username });
    expect(res.status).toBe(422);
    expect(calls.some((c) => c.sql.startsWith('UPDATE'))).toBe(false);
  });
  it('PUT /users/me renames, scoped to the caller', async () => {
    handler = (sql) => (sql.startsWith('SELECT 1') ? { rows: [], rowCount: 0 } : { rows: [userRow], rowCount: 1 });
    const res = await request(app).put('/users/me').set('Authorization', auth).send({ username: 'new_name' });
    expect(res.status).toBe(200);
    expect(calls.find((c) => c.sql.startsWith('UPDATE users'))!.params).toEqual(['new_name', USER]);
  });
  it('PUT /users/me 409 on a case-insensitive clash and on a unique violation', async () => {
    handler = (sql) => (sql.startsWith('SELECT 1') ? { rows: [{}], rowCount: 1 } : { rows: [userRow] });
    expect((await request(app).put('/users/me').set('Authorization', auth).send({ username: 'Taken' })).status).toBe(409);
    handler = (sql) => {
      if (sql.startsWith('UPDATE users')) throw Object.assign(new Error('dup'), { code: '23505' });
      return { rows: [], rowCount: 0 };
    };
    expect((await request(app).put('/users/me').set('Authorization', auth).send({ username: 'racer' })).status).toBe(409);
  });
  it('DELETE /users/me 422 without a password', async () => {
    expect((await request(app).delete('/users/me').set('Authorization', auth).send({})).status).toBe(422);
  });
  it('DELETE /users/me 401 on wrong password or already-deleted, nothing forfeited', async () => {
    const hash = await bcrypt.hash('right', 4);
    handler = (sql) => (sql.includes('password_hash') ? { rows: [{ password_hash: hash, deleted_at: null }] } : { rows: [] });
    const res = await request(app).delete('/users/me').set('Authorization', auth).send({ password: 'wrong' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_PASSWORD');
    handler = (sql) => (sql.includes('password_hash') ? { rows: [{ password_hash: hash, deleted_at: new Date() }] } : { rows: [] });
    expect((await request(app).delete('/users/me').set('Authorization', auth).send({ password: 'right' })).status).toBe(401);
    expect(forfeitMatch).not.toHaveBeenCalled();
  });
  it('DELETE /users/me forfeits each active match, survives a forfeit race, anonymises', async () => {
    const hash = await bcrypt.hash('right', 4);
    handler = (sql) => {
      if (sql.includes('password_hash') && sql.startsWith('SELECT')) return { rows: [{ password_hash: hash, deleted_at: null }] };
      if (sql.includes('FROM matches')) return { rows: [{ id: 'm1' }, { id: 'm2' }] };
      return { rows: [], rowCount: 1 };
    };
    forfeitMatch.mockRejectedValueOnce(new Error('already ended'));
    const res = await request(app).delete('/users/me').set('Authorization', auth).send({ password: 'right' });
    expect(res.status).toBe(200);
    expect(forfeitMatch.mock.calls).toEqual([['m1', USER], ['m2', USER]]);
    expect(calls.some((c) => /UPDATE users[\s\S]*deleted_at/.test(c.sql))).toBe(true);
  });
});

describe('matchmaking routes', () => {
  it('401 without a token', async () => {
    expect((await request(app).get('/matchmaking/queue')).status).toBe(401);
  });
  it('POST /queue 422 for a non-uuid team', async () => {
    const res = await request(app).post('/matchmaking/queue').set('Authorization', auth).send({ teamId: 'nope' });
    expect(res.status).toBe(422);
    expect(mm.enterQueue).not.toHaveBeenCalled();
  });
  it('POST /queue 201; header version wins over body', async () => {
    mm.enterQueue.mockResolvedValue({ position: 3 });
    const res = await request(app).post('/matchmaking/queue').set('Authorization', auth)
      .set('X-App-Version', '1.0.200').send({ teamId: TEAM, appVersion: '1.0.1' });
    expect(res.status).toBe(201);
    expect(res.body.data.position).toBe(3);
    expect(mm.enterQueue).toHaveBeenCalledWith(USER, TEAM, '1.0.200');
    await request(app).post('/matchmaking/queue').set('Authorization', auth).send({ teamId: TEAM, appVersion: '1.0.1' });
    expect(mm.enterQueue).toHaveBeenLastCalledWith(USER, TEAM, '1.0.1');
  });
  it('POST /queue 409 already queued, 404 unknown team', async () => {
    mm.enterQueue.mockRejectedValueOnce(new mmService.AlreadyInQueueError());
    expect((await request(app).post('/matchmaking/queue').set('Authorization', auth).send({ teamId: TEAM })).status).toBe(409);
    mm.enterQueue.mockRejectedValueOnce(new mmService.TeamNotFoundError());
    expect((await request(app).post('/matchmaking/queue').set('Authorization', auth).send({ teamId: TEAM })).status).toBe(404);
  });
  it('DELETE /queue 200, 404 when not queued', async () => {
    mm.leaveQueue.mockResolvedValueOnce(undefined);
    expect((await request(app).delete('/matchmaking/queue').set('Authorization', auth)).status).toBe(200);
    mm.leaveQueue.mockRejectedValueOnce(new mmService.NotInQueueError());
    expect((await request(app).delete('/matchmaking/queue').set('Authorization', auth)).status).toBe(404);
    expect(mm.leaveQueue).toHaveBeenCalledWith(USER);
  });
  it('GET /queue returns the status', async () => {
    mm.getQueueStatus.mockResolvedValue({ inQueue: true, elo: 1200, searchRange: 100 });
    const res = await request(app).get('/matchmaking/queue').set('Authorization', auth);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ inQueue: true, searchRange: 100 });
  });
});
