/**
 * HTTP tests for puzzles, achievements, web, units and version routes
 * (AUDIT_TEST_GAPS_2026-12-04 #8-#11). Pool mocked; never a real DB.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';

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

const { createApp } = await import('../src/app.js');
const app = createApp();
const USER = '11111111-1111-4111-8111-111111111111';
const auth = `Bearer ${jwt.sign({ sub: USER, username: 'tester' }, process.env.JWT_ACCESS_SECRET!)}`;
const INSTALL = 'abcdef12-3456-4789-8abc-def012345678';

beforeEach(() => { calls.length = 0; handler = () => ({ rows: [] }); delete process.env.QA_ENTITLEMENT_GRANTS; });

describe('POST /events (anonymous counters)', () => {
  it('stores allowlisted events with no user id, drops unknown ones', async () => {
    const r = await request(app).post('/events').set('Authorization', auth).send({
      installId: INSTALL, appVersion: '1.0.130', platform: 'android',
      events: [{ name: 'first_open', at: Date.now() }, { name: 'not_an_event' }, { name: 'match_finished', props: { mode: 'ai', won: true } }],
    });
    expect(r.status).toBe(200);
    expect(r.body.data.accepted).toBe(2);
    expect(calls).toHaveLength(1);
    expect(calls[0].sql).toMatch(/INSERT INTO usage_events/);
    expect(calls[0].params).not.toContain(USER);
  });
  it('rejects bad install ids and oversized batches', async () => {
    expect((await request(app).post('/events').send({ installId: 'x', events: [{ name: 'first_open' }] })).status).toBe(422);
    const big = Array.from({ length: 51 }, () => ({ name: 'app_open' }));
    expect((await request(app).post('/events').send({ installId: INSTALL, events: big })).status).toBe(422);
  });
  it('drops events with nested or personal-looking props', async () => {
    const r = await request(app).post('/events').send({ installId: INSTALL, events: [{ name: 'team_saved', props: { team: { a: 1 } } }] });
    expect(r.body.data.accepted).toBe(0);
    expect(calls).toHaveLength(0);
  });
});

describe('/entitlements', () => {
  it('401 without a token', async () => {
    expect((await request(app).get('/entitlements')).status).toBe(401);
  });
  it('lists owned products', async () => {
    handler = () => ({ rows: [{ product_id: 'full_unlock', source: 'qa', granted_at: '2026-12-21' }] });
    const r = await request(app).get('/entitlements').set('Authorization', auth);
    expect(r.body.data.entitlements).toEqual([{ productId: 'full_unlock', source: 'qa', grantedAt: '2026-12-21' }]);
    expect(calls[0].params).toEqual([USER]);
  });
  it('qa-grant is 404 unless the server flag is on', async () => {
    expect((await request(app).post('/entitlements/qa-grant').set('Authorization', auth).send({ productId: 'full_unlock' })).status).toBe(404);
    process.env.QA_ENTITLEMENT_GRANTS = '1';
    const r = await request(app).post('/entitlements/qa-grant').set('Authorization', auth).send({ productId: 'full_unlock' });
    expect(r.status).toBe(200);
    expect(calls[0].sql).toMatch(/INSERT INTO entitlements/);
  });
  it('verify is 501 until a store is connected', async () => {
    expect((await request(app).post('/entitlements/verify').set('Authorization', auth).send({})).status).toBe(501);
  });
});
