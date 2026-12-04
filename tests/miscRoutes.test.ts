/**
 * HTTP tests for puzzles, achievements, web, units and version routes
 * (AUDIT_TEST_GAPS_2026-12-04 #8-#11). Pool mocked; never a real DB.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';

process.env.DATABASE_URL ||= 'postgres://fake/fake';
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
const ps = { getPuzzleSolves: vi.fn(), getPuzzleStats: vi.fn(), syncPuzzleSolves: vi.fn() };
vi.mock('../src/services/puzzleStatsService.js', async (orig) => ({
  ...(await orig<object>()),
  getPuzzleSolves: (...a: unknown[]) => ps.getPuzzleSolves(...a),
  getPuzzleStats: (...a: unknown[]) => ps.getPuzzleStats(...a),
  syncPuzzleSolves: (...a: unknown[]) => ps.syncPuzzleSolves(...a),
}));
const email = { enabled: false, send: vi.fn() };
vi.mock('../src/services/email.js', async (orig) => ({
  ...(await orig<object>()),
  isEmailEnabled: () => email.enabled,
  sendSupportMessage: (...a: unknown[]) => email.send(...a),
}));

const { createApp } = await import('../src/app.js');
const { config } = await import('../src/config/index.js');
const app = createApp();
const USER = '11111111-1111-4111-8111-111111111111';
const auth = `Bearer ${jwt.sign({ sub: USER, username: 'tester' }, process.env.JWT_ACCESS_SECRET!)}`;

beforeEach(() => {
  calls.length = 0; handler = () => ({ rows: [] });
  Object.values(ps).forEach((f) => f.mockReset()); email.send.mockReset(); email.enabled = false;
});

describe('puzzles routes', () => {
  it('401 without a token', async () => {
    expect((await request(app).get('/puzzles/me')).status).toBe(401);
  });
  it('GET /me returns solves + stats; 500 JSON when the service throws', async () => {
    ps.getPuzzleSolves.mockResolvedValue([{ puzzleId: 'p1' }]); ps.getPuzzleStats.mockResolvedValue({ streak: 2 });
    const ok = await request(app).get('/puzzles/me').set('Authorization', auth);
    expect(ok.status).toBe(200);
    expect(ok.body.data).toEqual({ solves: [{ puzzleId: 'p1' }], stats: { streak: 2 } });
    ps.getPuzzleSolves.mockRejectedValue(new Error('boom'));
    const bad = await request(app).get('/puzzles/me').set('Authorization', auth);
    expect(bad.status).toBe(500);
    expect(bad.body.error.code).toBe('INTERNAL_ERROR');
  });
  it.each([
    ['missing solves', {}],
    ['501 records', { solves: Array(501).fill({ puzzleId: 'p', attempts: 1 }) }],
    ['stars 6', { solves: [{ puzzleId: 'p', attempts: 1, stars: 6 }] }],
    ['bad day format', { solves: [{ puzzleId: 'p', attempts: 1, dailyDates: ['2026/12/01'] }] }],
  ])('POST /sync 400 for %s', async (_n, body) => {
    const res = await request(app).post('/puzzles/sync').set('Authorization', auth).send(body);
    expect(res.status).toBe(400);
    expect(ps.syncPuzzleSolves).not.toHaveBeenCalled();
  });
  it('POST /sync skips a bad record, keeps the rest, folds legacy dailyDate in', async () => {
    ps.syncPuzzleSolves.mockResolvedValue({ solves: [], stats: {} });
    const res = await request(app).post('/puzzles/sync').set('Authorization', auth).send({ solves: [
      { puzzleId: 'good', attempts: 2, dailyDate: '2020-01-01' },
      // stars that do not match solvedOnAttempt: skipped, not a batch failure
      { puzzleId: 'bad', attempts: 1, stars: 1, solvedOnAttempt: 1, solvedAt: '2026-12-01T00:00:00.000Z' },
    ] });
    expect(res.status).toBe(200);
    const [uid, clean] = ps.syncPuzzleSolves.mock.calls[0];
    expect(uid).toBe(USER);
    expect(clean.map((r: { puzzleId: string }) => r.puzzleId)).toEqual(['good']);
  });
  it('POST /sync 500 JSON when the merge throws', async () => {
    ps.syncPuzzleSolves.mockRejectedValue(new Error('boom'));
    const res = await request(app).post('/puzzles/sync').set('Authorization', auth).send({ solves: [] });
    expect(res.status).toBe(500);
  });
  // BUG (audit #8): API_PREFIXES in src/app.ts omits '/puzzles', so an unknown
  // /puzzles/* path gets the HTML web 404 instead of the JSON API 404.
  it.fails('unknown /puzzles/* path returns a JSON 404', async () => {
    const res = await request(app).get('/puzzles/nope').set('Authorization', auth);
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/json/);
  });
});

describe('achievements routes', () => {
  it('401 without a token', async () => {
    expect((await request(app).post('/achievements/pending')).status).toBe(401);
  });
  it('GET /me lists achievements for the caller', async () => {
    const res = await request(app).get('/achievements/me').set('Authorization', auth);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data.achievements)).toBe(true);
    expect(calls.some((c) => c.params?.includes(USER))).toBe(true);
  });
  it('POST /pending drains once: marks notified and maps rows', async () => {
    let drained = false;
    handler = (sql) => {
      if (!sql.includes('notified_at = NOW()')) return { rows: [] };
      if (drained) return { rows: [] };
      drained = true;
      return { rows: [{ achievement_slug: 'first_win', name: 'First Win', description: 'Win one', icon_key: 'trophy' }] };
    };
    const first = await request(app).post('/achievements/pending').set('Authorization', auth);
    expect(first.status).toBe(200);
    expect(first.body.data.achievements).toEqual([{ slug: 'first_win', name: 'First Win', description: 'Win one', iconKey: 'trophy' }]);
    const sql = calls.find((c) => c.sql.includes('notified_at = NOW()'))!;
    expect(sql.sql).toMatch(/notified_at IS NULL/);
    expect(sql.params).toEqual([USER]);
    const second = await request(app).post('/achievements/pending').set('Authorization', auth);
    expect(second.body.data.achievements).toEqual([]);
  });
});

describe('units route', () => {
  const unitRow = { id: 'u1', slug: 'wizard', name: 'Wizard', max_health: 10, armor_class: 10, movement_range: 3,
    abilities: ['bolt'], passives: [], special_options: ['blast'], passive_options: [], unlock_level: 1, asset_key: 'w', is_active: true };
  it('401 without a token, 401 when the user row is gone', async () => {
    expect((await request(app).get('/units')).status).toBe(401);
    expect((await request(app).get('/units').set('Authorization', auth)).status).toBe(401);
  });
  it('returns units and the abilities they reference (special options included)', async () => {
    handler = (sql, p) => {
      if (sql.includes('FROM users')) return { rows: [{ id: USER, username: 'tester', elo: 1200, account_level: 1, created_at: new Date() }] };
      if (sql.includes('FROM unit_definitions')) return { rows: [unitRow] };
      if (sql.includes('FROM ability_definitions')) {
        expect((p![0] as string[]).sort()).toEqual(['blast', 'bolt']);
        return { rows: [] };
      }
    };
    const res = await request(app).get('/units').set('Authorization', auth);
    expect(res.status).toBe(200);
    expect(res.body.data.units[0].slug).toBe('wizard');
    expect(res.body.data).toHaveProperty('abilities');
  });
});

describe('version route', () => {
  it('public, returns gate + build stamp', async () => {
    const g = config.game as { requiredAppVersion: string | null };
    const saved = g.requiredAppVersion;
    try {
      g.requiredAppVersion = null;
      let res = await request(app).get('/version');
      expect(res.status).toBe(200);
      expect(res.body.data.requiredVersion).toBeNull();
      expect(Object.keys(res.body.data).sort()).toEqual(['branch', 'builtAt', 'commit', 'dirty', 'requiredVersion']);
      g.requiredAppVersion = '1.0.200';
      res = await request(app).get('/version');
      expect(res.body.data.requiredVersion).toBe('1.0.200');
    } finally { g.requiredAppVersion = saved; }
  });
});

describe('web routes', () => {
  const good = { name: 'Ann', email: 'ann@x.io', message: 'Hello' };
  it('support: 422 on bad input', async () => {
    const res = await request(app).post('/api/support').send({ name: 'Ann', email: 'not-an-email', message: 'x' });
    expect(res.status).toBe(422);
  });
  it('support: 503 when email is off, 502 when the send fails, 200 when sent', async () => {
    expect((await request(app).post('/api/support').send(good)).status).toBe(503);
    email.enabled = true;
    email.send.mockResolvedValueOnce({ ok: false });
    expect((await request(app).post('/api/support').send(good)).status).toBe(502);
    email.send.mockResolvedValueOnce({ ok: true });
    const ok = await request(app).post('/api/support').send(good);
    expect(ok.status).toBe(200);
    expect(email.send).toHaveBeenLastCalledWith({ ...good, topic: 'General question' });
  });
  it('smart link: invite page carries the app URL and the escaped code; puzzle link works', async () => {
    const inv = await request(app).get('/l/i/ABC_123');
    expect(inv.status).toBe(200);
    expect(inv.text).toContain(`${config.web.appScheme}://invite/ABC_123`);
    expect(inv.text).toContain('<div class="code">ABC_123</div>');
    expect(inv.headers.vary).toMatch(/User-Agent/);
    const pz = await request(app).get('/l/p/daily-7');
    expect(pz.status).toBe(200);
    expect(pz.text).toContain(`${config.web.appScheme}://puzzle/daily-7`);
  });
  it('smart link: 404 for an unknown kind or a bad token', async () => {
    expect((await request(app).get('/l/x/ABC')).status).toBe(404);
    expect((await request(app).get(`/l/i/${'a'.repeat(65)}`)).status).toBe(404);
    expect((await request(app).get('/l/i/a%3Cb')).status).toBe(404);
  });
  it('association files: 404 when unset, JSON when set', async () => {
    const w = config.web as { iosAppId: string; androidSha256: string; androidPackage: string };
    const saved = { ...w };
    try {
      w.iosAppId = ''; w.androidSha256 = '';
      expect((await request(app).get('/.well-known/apple-app-site-association')).status).toBe(404);
      expect((await request(app).get('/.well-known/assetlinks.json')).status).toBe(404);
      w.iosAppId = 'TEAM.com.x.app'; w.androidSha256 = 'AB:CD'; w.androidPackage = 'com.x.app';
      const aasa = await request(app).get('/.well-known/apple-app-site-association');
      expect(aasa.status).toBe(200);
      expect(aasa.body.applinks.details[0]).toEqual({ appID: 'TEAM.com.x.app', paths: ['/l/*'] });
      const al = await request(app).get('/.well-known/assetlinks.json');
      expect(al.body[0].target).toMatchObject({ package_name: 'com.x.app', sha256_cert_fingerprints: ['AB:CD'] });
    } finally { Object.assign(w, saved); }
  });
});
