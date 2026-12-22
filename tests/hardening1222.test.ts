/**
 * R6 (AUD-A29, AUD-A30): uuid param guards, push-token validation, Sentry scrub,
 * LOWER() unique index migration file, graceful shutdown. Pool mocked; never a real DB.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import http from 'http';
import fs from 'fs';
import path from 'path';
import express from 'express';

const calls: string[] = [];
const run = async (sql: string) => { calls.push(sql); return { rows: [], rowCount: 0 }; };
vi.mock('../src/db/pool.js', () => ({
  query: vi.fn(run),
  withTransaction: vi.fn(async (fn: (c: unknown) => Promise<unknown>) => fn({ query: run })),
  checkDatabaseConnection: vi.fn(),
  pingDatabase: vi.fn(async () => true),
}));
const saved = vi.fn();
vi.mock('../src/services/authService.js', async (orig) => ({ ...(await orig<object>()), savePushToken: (...a: unknown[]) => saved(...a) }));

const { createApp } = await import('../src/app.js');
const { scrubSecrets } = await import('../src/observability/sentry.js');
const { createShutdown } = await import('../src/lifecycle/shutdown.js');
const app = createApp();
const USER = '11111111-1111-4111-8111-111111111111';
const auth = `Bearer ${jwt.sign({ sub: USER, username: 'tester' }, process.env.JWT_ACCESS_SECRET!)}`;
const V = { 'X-App-Version': '99.0.0' };

beforeEach(() => { calls.length = 0; saved.mockReset(); });

describe('uuid route params (AUD-A29)', () => {
  const cases: Array<[string, string]> = [
    ['get', '/matches/not-a-uuid'], ['post', '/matches/x/turn'], ['get', '/matches/1/events'],
    ['put', '/teams/abc'], ['delete', '/teams/abc'], ['get', '/users/abc/profile'],
    ['post', '/challenges/abc/accept'], ['delete', '/challenges/abc'],
  ];
  for (const [m, url] of cases) {
    it(`${m.toUpperCase()} ${url} -> 400 without touching the DB`, async () => {
      const r = await (request(app) as unknown as Record<string, (u: string) => request.Test>)[m](url).set('Authorization', auth).set(V).send({});
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('INVALID_ID');
      expect(calls.filter((s) => !/token_version|FROM users WHERE id/i.test(s))).toEqual([]);
    });
  }
  it('a valid uuid passes the guard', async () => {
    const r = await request(app).get(`/users/${USER}/profile`);
    expect(r.status).not.toBe(400);
  });
});

describe('push-token validation (AUD-A29)', () => {
  it('rejects a non-Expo token', async () => {
    const r = await request(app).post('/auth/push-token').set('Authorization', auth).send({ token: 'garbage', platform: 'ios' });
    expect(r.status).toBe(422);
    expect(saved).not.toHaveBeenCalled();
  });
  it('rejects an over-long token', async () => {
    const r = await request(app).post('/auth/push-token').set('Authorization', auth).send({ token: `ExponentPushToken[${'a'.repeat(300)}]`, platform: 'ios' });
    expect(r.status).toBe(422);
  });
  it('accepts an Expo token', async () => {
    const r = await request(app).post('/auth/push-token').set('Authorization', auth).send({ token: 'ExponentPushToken[abcDEF123]', platform: 'android' });
    expect(r.status).toBe(200);
    expect(saved).toHaveBeenCalledWith(USER, 'ExponentPushToken[abcDEF123]', 'android');
  });
});

describe('Sentry scrub (AUD-A29)', () => {
  it('redacts sensitive fields in bodies and headers, keeps the rest', () => {
    const ev = scrubSecrets({
      request: {
        headers: { Authorization: 'Bearer abc.def', cookie: 'sid=1', 'content-type': 'application/json' },
        data: { username: 'tim', password: 'hunter2', refreshToken: 'r1', email: 'a@b.com', newPassword: 'p2' },
      },
      message: 'login failed for tim@example.com with Bearer xyz.123',
      extra: { body: '{"email":"x@y.io","password":"pw","teamId":"t1"}' },
    });
    const s = JSON.stringify(ev);
    for (const bad of ['abc.def', 'sid=1', 'hunter2', 'r1"', 'a@b.com', 'p2', 'tim@example.com', 'xyz.123', 'x@y.io', '"pw"']) expect(s).not.toContain(bad);
    expect(ev.request.data.username).toBe('tim');
    expect(ev.request.headers['content-type']).toBe('application/json');
    expect(s).toContain('t1');
  });
});

describe('0038 LOWER() unique indexes (AUD-A29)', () => {
  const root = path.join(__dirname, '..');
  it('migration file creates both indexes and points at the pre-check', () => {
    const sql = fs.readFileSync(path.join(root, 'src/db/pending_migrations/0038_users_lower_unique.sql'), 'utf8');
    expect(sql).toMatch(/UNIQUE INDEX IF NOT EXISTS \w+\s+ON users \(LOWER\(username\)\)/);
    expect(sql).toMatch(/UNIQUE INDEX IF NOT EXISTS \w+\s+ON users \(LOWER\(email\)\)/);
    expect(sql).toContain('precheck_0038_case_duplicates.sql');
  });
  it('pre-check is read-only', () => {
    const sql = fs.readFileSync(path.join(root, 'scripts/precheck_0038_case_duplicates.sql'), 'utf8').replace(/--.*$/gm, '');
    expect(sql).toMatch(/^\s*SELECT/i);
    expect(sql).not.toMatch(/\b(UPDATE|DELETE|INSERT|ALTER|DROP|CREATE|TRUNCATE)\b/i);
  });
});

describe('graceful shutdown (AUD-A30)', () => {
  function startServer(delayMs: number) {
    const a = express();
    a.get('/slow', (_q, r) => { setTimeout(() => r.send('done'), delayMs); });
    const server = http.createServer(a);
    return new Promise<{ server: http.Server; port: number }>((res) => server.listen(0, () => res({ server, port: (server.address() as { port: number }).port })));
  }
  const get = (port: number) => new Promise<{ status?: number; body: string }>((res, rej) => {
    http.get({ port, path: '/slow', agent: false }, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => res({ status: r.statusCode, body: b })); }).on('error', rej);
  });

  it('lets an in-flight request finish, stops jobs, refuses new connections, drains the pool, exits 0', async () => {
    const { server, port } = await startServer(150);
    const order: string[] = [];
    const exit = vi.fn((c: number) => order.push(`exit:${c}`));
    const shutdown = createShutdown({ server, stopJobs: () => order.push('jobs'), closePool: async () => { order.push('pool'); }, exit, timeoutMs: 2000 });
    const inflight = get(port);
    await new Promise((r) => setTimeout(r, 30));
    const done = shutdown('SIGTERM');
    await expect(get(port)).rejects.toThrow();
    expect((await inflight).body).toBe('done');
    await done;
    expect(order).toEqual(['jobs', 'pool', 'exit:0']);
    expect(server.listening).toBe(false);
  });

  it('forces stragglers closed after the timeout and exits 1; second signal is a no-op', async () => {
    const { server, port } = await startServer(5000);
    const exit = vi.fn();
    const closePool = vi.fn(async () => {});
    const shutdown = createShutdown({ server, stopJobs: () => {}, closePool, exit, timeoutMs: 100 });
    const inflight = get(port).catch(() => 'reset');
    await new Promise((r) => setTimeout(r, 30));
    const p1 = shutdown('SIGTERM');
    const p2 = shutdown('SIGINT');
    expect(p2).toBe(p1);
    await p1;
    expect(await inflight).toBe('reset');
    expect(closePool).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
  });
});
