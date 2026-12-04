/**
 * HTTP tests for src/routes/teams.ts against the REAL teamService, with the
 * pool mocked (AUDIT_TEST_GAPS_2026-12-04 #4).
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
const client = { query: vi.fn(run) };
vi.mock('../src/db/pool.js', () => ({
  query: vi.fn(run),
  withTransaction: vi.fn(async (fn: (c: unknown) => Promise<unknown>) => fn(client)),
  checkDatabaseConnection: vi.fn(),
  pingDatabase: vi.fn(async () => true),
}));
const getMe = vi.fn();
vi.mock('../src/services/userService.js', async (orig) => ({ ...(await orig<object>()), getMe: (...a: unknown[]) => getMe(...a) }));

const { createApp } = await import('../src/app.js');
const app = createApp();
const USER = '11111111-1111-4111-8111-111111111111';
const auth = `Bearer ${jwt.sign({ sub: USER, username: 'tester' }, process.env.JWT_ACCESS_SECRET!)}`;
const U = ['a', 'b', 'c', 'd'].map((c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`);
const unitRow = (id: string, slug: string, unlock = 1) => ({
  id, slug, name: slug, max_health: 10, armor_class: 10, movement_range: 3, abilities: ['strike'], passives: [],
  special_options: ['s1', 's2'], passive_options: [{ slug: 'p1' }], unlock_level: unlock, asset_key: slug, is_active: true,
});
const teamRow = (over: Record<string, unknown> = {}) => ({ id: 't1', user_id: USER, name: 'Squad', unit_ids: U,
  placement: null, unit_customizations: [], is_active: true, created_at: new Date(), ...over });
const units = [unitRow(U[0], 'wizard'), unitRow(U[1], 'rogue'), unitRow(U[2], 'fighter'), unitRow(U[3], 'cleric')];
const body = (over: Record<string, unknown> = {}) => ({ name: 'Squad', unitIds: U, ...over });

beforeEach(() => {
  calls.length = 0;
  getMe.mockReset().mockResolvedValue({ id: USER, accountLevel: 1 });
  handler = (sql, params) => {
    if (sql.includes('FROM unit_definitions')) return { rows: units };
    if (sql.includes('COUNT(*)')) return { rows: [{ count: '0' }] };
    if (sql.includes('INSERT INTO teams')) return { rows: [teamRow({ name: params![1], unit_customizations: JSON.parse(params![4] as string) })] };
    if (sql.includes('FROM teams')) return { rows: [teamRow()] };
    if (sql.startsWith('UPDATE teams SET is_active')) return { rows: [], rowCount: 1 };
    if (sql.includes('UPDATE teams')) return { rows: [teamRow({ name: params![0] })] };
  };
});

describe('teams routes: auth', () => {
  it('401 without a token, on every verb', async () => {
    for (const r of [request(app).get('/teams'), request(app).post('/teams').send(body()), request(app).delete('/teams/t1')]) {
      expect((await r).status).toBe(401);
    }
  });
});

describe('GET /teams and /teams/fable', () => {
  it('lists the caller\'s teams, scoped by user id', async () => {
    const res = await request(app).get('/teams').set('Authorization', auth);
    expect(res.status).toBe(200);
    expect(res.body.data.teams[0].name).toBe('Squad');
    expect(calls.find((c) => c.sql.includes('FROM teams'))!.params).toContain(USER);
  });
  it('/fable returns static rosters and is not read as an id', async () => {
    const res = await request(app).get('/teams/fable').set('Authorization', auth);
    expect(res.status).toBe(200);
    expect(res.body.data.teams.length).toBeGreaterThan(0);
    for (const t of res.body.data.teams) expect(Object.keys(t).sort()).toEqual(['id', 'name', 'slugs', 'style']);
    expect(calls).toHaveLength(0);
  });
});

describe('POST /teams', () => {
  it('201 creates the team and fills default customisations', async () => {
    const res = await request(app).post('/teams').set('Authorization', auth).send(body());
    expect(res.status).toBe(201);
    expect(res.body.data.team.unitCustomizations[0]).toMatchObject({ specialSlug: 's1', passiveSlug: 'p1' });
  });
  it('keeps a valid chosen special and bounded skinSetNum; drops an unknown special', async () => {
    const cz = [{ specialSlug: 's2', passiveSlug: null, skinSetNum: 3 }, { specialSlug: 'bogus', passiveSlug: 'nope' },
      { specialSlug: 's1', passiveSlug: null }, { specialSlug: 's1', passiveSlug: null }];
    const res = await request(app).post('/teams').set('Authorization', auth).send(body({ unitCustomizations: cz }));
    expect(res.status).toBe(201);
    const out = res.body.data.team.unitCustomizations;
    expect(out[0]).toMatchObject({ specialSlug: 's2', skinSetNum: 3 });
    expect(out[1]).toMatchObject({ specialSlug: 's1', passiveSlug: 'p1' });
  });
  it.each([
    ['3 units', { unitIds: U.slice(0, 3) }],
    ['non-uuid unit', { unitIds: ['x', ...U.slice(1)] }],
    ['empty name', { name: '' }],
    ['41-char name', { name: 'x'.repeat(41) }],
    ['placement x=3', { placement: [{ x: 3, y: 1 }, { x: 0, y: 2 }, { x: 0, y: 3 }, { x: 0, y: 4 }] }],
    ['placement on removed corner', { placement: [{ x: 0, y: 0 }, { x: 0, y: 2 }, { x: 0, y: 3 }, { x: 0, y: 4 }] }],
    ['3 placements', { placement: [{ x: 0, y: 2 }, { x: 0, y: 3 }, { x: 0, y: 4 }] }],
    ['skinSetNum 100', { unitCustomizations: Array(4).fill({ specialSlug: 's1', passiveSlug: null, skinSetNum: 100 }) }],
  ])('422 for %s, no DB write', async (_n, over) => {
    const res = await request(app).post('/teams').set('Authorization', auth).send(body(over));
    expect(res.status).toBe(422);
    expect(calls.some((c) => c.sql.includes('INSERT'))).toBe(false);
  });
  it('422 when a unit id is not in the catalogue', async () => {
    handler = (sql) => (sql.includes('FROM unit_definitions') ? { rows: units.slice(0, 3) } : { rows: [] });
    const res = await request(app).post('/teams').set('Authorization', auth).send(body());
    expect(res.status).toBe(422);
    expect(res.body.error.message).toMatch(/invalid or not yet unlocked/);
  });
  it('422 for three of one class (class cap)', async () => {
    const res = await request(app).post('/teams').set('Authorization', auth).send(body({ unitIds: [U[0], U[0], U[0], U[1]] }));
    expect(res.status).toBe(422);
    expect(res.body.error.message).toMatch(/at most 2/);
  });
  it('422 at the team-count cap', async () => {
    const base = handler;
    handler = (sql, p) => (sql.includes('COUNT(*)') ? { rows: [{ count: '999' }] } : base(sql, p));
    const res = await request(app).post('/teams').set('Authorization', auth).send(body());
    expect(res.status).toBe(422);
    expect(res.body.error.message).toMatch(/at most \d+ teams/);
  });
  it('passes the caller\'s account level from getMe (defaults to 1)', async () => {
    getMe.mockResolvedValueOnce(null);
    const res = await request(app).post('/teams').set('Authorization', auth).send(body());
    expect(res.status).toBe(201);
    expect(getMe).toHaveBeenCalledWith(USER);
  });
  // BUG (found 2026-12-04): validateUnitAccess ignores accountLevel and unit
  // unlock_level, so a level-1 account can save a team with a level-10 unit
  // even though the error text says "not yet unlocked". Unskip once gated.
  it.fails('rejects a unit above the account level', async () => {
    const locked = [unitRow(U[0], 'wizard', 10), ...units.slice(1)];
    handler = (sql, p) => (sql.includes('FROM unit_definitions') ? { rows: locked }
      : sql.includes('COUNT(*)') ? { rows: [{ count: '0' }] } : { rows: [teamRow()] });
    const res = await request(app).post('/teams').set('Authorization', auth).send(body());
    expect(res.status).toBe(422);
  });
});

describe('PUT /teams/:id', () => {
  it('renames the caller\'s team', async () => {
    const res = await request(app).put('/teams/t1').set('Authorization', auth).send({ name: 'New' });
    expect(res.status).toBe(200);
    expect(res.body.data.team.name).toBe('New');
    const upd = calls.find((c) => c.sql.includes('UPDATE teams'))!;
    expect(upd.params!.slice(-2)).toEqual(['t1', USER]);
  });
  it('404 when the team is not the caller\'s', async () => {
    handler = (sql) => (sql.includes('FROM teams') ? { rows: [] } : { rows: [] });
    const res = await request(app).put('/teams/t1').set('Authorization', auth).send({ name: 'New' });
    expect(res.status).toBe(404);
  });
  it('422 for a bad body and for a class-cap lineup change', async () => {
    expect((await request(app).put('/teams/t1').set('Authorization', auth).send({ name: '' })).status).toBe(422);
    const res = await request(app).put('/teams/t1').set('Authorization', auth).send({ unitIds: [U[1], U[1], U[1], U[0]] });
    expect(res.status).toBe(422);
  });
});

describe('DELETE /teams/:id', () => {
  it('200 soft-deletes', async () => {
    const res = await request(app).delete('/teams/t1').set('Authorization', auth);
    expect(res.status).toBe(200);
    expect(calls[0].sql).toMatch(/is_active = FALSE/);
    expect(calls[0].params).toEqual(['t1', USER]);
  });
  it('404 when nothing matched', async () => {
    handler = () => ({ rows: [], rowCount: 0 });
    expect((await request(app).delete('/teams/t1').set('Authorization', auth)).status).toBe(404);
  });
});
