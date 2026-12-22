/**
 * AUD-A22 campaign progress on the account: merge rules + GET/PUT /progress. Pool mocked; never a real DB.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';

process.env.DATABASE_URL ||= 'postgres://fake@localhost/fake';
process.env.JWT_ACCESS_SECRET ||= 'test-access-secret-0123456789abcdef';
process.env.JWT_REFRESH_SECRET ||= 'test-refresh-secret-0123456789abcdef';

// Tiny in-memory campaign_progress table keyed on the SQL the route sends.
const table = new Map<string, unknown>();
const run = async (sql: string, p: unknown[] = []) => {
  const id = p[0] as string;
  if (/^INSERT INTO campaign_progress/.test(sql.trim())) { if (!table.has(id)) table.set(id, {}); return { rows: [], rowCount: 1 }; }
  if (/^SELECT data FROM campaign_progress/.test(sql.trim())) return { rows: table.has(id) ? [{ data: table.get(id) }] : [], rowCount: 1 };
  if (/^UPDATE campaign_progress/.test(sql.trim())) { table.set(id, JSON.parse(p[1] as string)); return { rows: [], rowCount: 1 }; }
  return { rows: [], rowCount: 0 };
};
vi.mock('../src/db/pool.js', () => ({
  query: vi.fn(run),
  withTransaction: vi.fn(async (fn: (c: unknown) => Promise<unknown>) => fn({ query: run })),
  checkDatabaseConnection: vi.fn(),
  pingDatabase: vi.fn(async () => true),
}));

const { createApp } = await import('../src/app.js');
const { mergeProgress, parseProgress, emptyProgress } = await import('../src/services/campaignProgress.js');
const app = createApp();
const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const tok = (sub: string) => `Bearer ${jwt.sign({ sub, username: 'tester' }, process.env.JWT_ACCESS_SECRET!)}`;

beforeEach(() => { table.clear(); process.env.CAMPAIGN_PROGRESS_SYNC = '1'; });

describe('mergeProgress', () => {
  it('unions completions/achievements/skins and keeps the earliest trophy time', () => {
    const a = parseProgress({ campaigns: { lantern: { completed: ['hard'], achievements: ['x'], skinIds: [] } },
      trophies: { party_of_all: '2026-12-01T00:00:00.000Z' } })!;
    const b = parseProgress({ campaigns: { lantern: { completed: ['easy', 'hard'], achievements: ['y'], skinIds: ['s1'] }, moonberry: { completed: ['medium'] } },
      trophies: { party_of_all: '2026-11-01T00:00:00.000Z', tried_every_class: '2026-12-05T00:00:00.000Z' } })!;
    const m = mergeProgress(a, b);
    expect(m.campaigns.lantern).toEqual({ completed: ['easy', 'hard'], achievements: ['x', 'y'], skinIds: ['s1'] });
    expect(m.campaigns.moonberry.completed).toEqual(['medium']);
    expect(m.trophies).toEqual({ party_of_all: '2026-11-01T00:00:00.000Z', tried_every_class: '2026-12-05T00:00:00.000Z' });
    expect(mergeProgress(b, a)).toEqual(m);
    expect(mergeProgress(m, emptyProgress())).toEqual(m);
  });
  it('rejects malformed or oversized documents', () => {
    expect(parseProgress(null)).toBeNull();
    expect(parseProgress({ campaigns: { lantern: { completed: ['legendary'] } } })).toBeNull();
    expect(parseProgress({ campaigns: { 'BAD SLUG': {} } })).toBeNull();
    expect(parseProgress({ trophies: { a: 'yesterday' } })).toBeNull();
    const many = Object.fromEntries(Array.from({ length: 65 }, (_, i) => [`c${i}`, {}]));
    expect(parseProgress({ campaigns: many })).toBeNull();
    expect(parseProgress({ campaigns: { c: { achievements: Array.from({ length: 65 }, (_, i) => `a${i}`) } } })).toBeNull();
  });
});

describe('/progress routes', () => {
  it('404 while the server flag is off (default)', async () => {
    delete process.env.CAMPAIGN_PROGRESS_SYNC;
    expect((await request(app).get('/progress').set('Authorization', tok(USER))).status).toBe(404);
    expect((await request(app).put('/progress').set('Authorization', tok(USER)).send({ progress: {} })).status).toBe(404);
  });
  it('401 without a token', async () => {
    expect((await request(app).get('/progress')).status).toBe(401);
  });
  it('GET is an empty document for a new account', async () => {
    const r = await request(app).get('/progress').set('Authorization', tok(USER));
    expect(r.status).toBe(200);
    expect(r.body.data.progress).toEqual(emptyProgress());
  });
  it('two devices: PUT merges, never replaces, and accounts stay separate', async () => {
    const phone = { campaigns: { lantern: { completed: ['nightmare'], achievements: ['flawless'], skinIds: ['lantern_set'] } } };
    const steam = { campaigns: { goblinopolis: { completed: ['easy'] } }, trophies: { tried_every_class: '2026-12-20T10:00:00.000Z' } };
    expect((await request(app).put('/progress').set('Authorization', tok(USER)).send({ progress: phone })).status).toBe(200);
    const r = await request(app).put('/progress').set('Authorization', tok(USER)).send({ progress: steam });
    expect(r.body.data.progress.campaigns.lantern.completed).toEqual(['nightmare']);
    expect(r.body.data.progress.campaigns.goblinopolis.completed).toEqual(['easy']);
    // An empty push (fresh device) removes nothing.
    const e = await request(app).put('/progress').set('Authorization', tok(USER)).send({ progress: {} });
    expect(e.body.data.progress).toEqual(r.body.data.progress);
    expect((await request(app).get('/progress').set('Authorization', tok(OTHER))).body.data.progress).toEqual(emptyProgress());
  });
  it('422 on a bad document, 413 over the size cap', async () => {
    expect((await request(app).put('/progress').set('Authorization', tok(USER)).send({ progress: { campaigns: [] } })).status).toBe(422);
    expect((await request(app).put('/progress').set('Authorization', tok(USER)).send({ progress: {}, pad: 'x'.repeat(40_000) })).status).toBe(413);
  });
  it('a corrupt stored row reads as empty instead of failing', async () => {
    table.set(USER, { campaigns: 'nope' });
    expect((await request(app).get('/progress').set('Authorization', tok(USER))).body.data.progress).toEqual(emptyProgress());
  });
});
