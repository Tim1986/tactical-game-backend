/**
 * Online skin earning (MODEL-9): pure rule, credit writer, GET /skins/earned. Pool mocked; never a real DB.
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

const { computeSkinEarning, recordOnlineMatchCredits, MATCHES_PER_SKIN } = await import('../src/services/skinEarnService.js');
const { createApp } = await import('../src/app.js');
const app = createApp();
const USER = '11111111-1111-4111-8111-111111111111';
const auth = `Bearer ${jwt.sign({ sub: USER, username: 'tester' }, process.env.JWT_ACCESS_SECRET!)}`;

let seq = 0;
const row = (o: Partial<Parameters<typeof computeSkinEarning>[0][number]> = {}) => ({
  match_id: `m${++seq}`, opponent_id: `opp${seq}`, class_slugs: ['fighter', 'wizard'], turn_count: 12,
  ended_by: 'play' as const, won: false, finished_at: new Date(Date.UTC(2026, 11, 1, 0, seq)).toISOString(), ...o,
});

beforeEach(() => { calls.length = 0; handler = () => ({ rows: [] }); });

describe('computeSkinEarning (MODEL-9 rule)', () => {
  it('every 3 counted matches earn the next skin for each class on the team; losses count', () => {
    const e = computeSkinEarning([row(), row({ won: true }), row(), row({ class_slugs: ['fighter'] })]);
    expect(MATCHES_PER_SKIN).toBe(3);
    expect(e.countedMatches).toBe(4);
    expect(e.perClass.fighter).toEqual({ counted: 4, earned: 1, nextIn: 2 });
    expect(e.perClass.wizard).toEqual({ counted: 3, earned: 1, nextIn: 3 });
  });
  it('a forfeit or timeout before turn 3 does not count; a later one does', () => {
    const e = computeSkinEarning([row({ ended_by: 'forfeit', turn_count: 2 }), row({ ended_by: 'forfeit', turn_count: 3 })]);
    expect(e.countedMatches).toBe(1);
  });
  it('at most 2 matches per opponent per UTC day count; next day counts again', () => {
    const day1 = (m: number) => new Date(Date.UTC(2026, 11, 2, 10, m)).toISOString();
    const rows = [1, 2, 3, 4].map(m => row({ opponent_id: 'same', finished_at: day1(m) }));
    rows.push(row({ opponent_id: 'same', finished_at: new Date(Date.UTC(2026, 11, 3, 1)).toISOString() }));
    expect(computeSkinEarning(rows).countedMatches).toBe(3);
  });
  it('a duplicate class on one team counts once per match', () => {
    expect(computeSkinEarning([row({ class_slugs: ['ranger', 'ranger'] })]).perClass.ranger.counted).toBe(1);
  });
  it('empty history', () => {
    expect(computeSkinEarning([])).toEqual({ matchesPerSkin: 3, countedMatches: 0, perClass: {} });
  });
});

describe('recordOnlineMatchCredits', () => {
  const client = { query: vi.fn(run) } as never;
  it('writes one row per player for a PvP match', async () => {
    const n = await recordOnlineMatchCredits(client, { id: 'M', is_pve: false, player_one_id: 'A', player_two_id: 'B' },
      { p1: ['fighter'], p2: ['wizard'] }, 'A', 9, 'play');
    expect(n).toBe(2);
    expect(calls.map(c => c.params?.[0])).toEqual(['A', 'B']);
    expect(calls[0].params).toEqual(['A', 'M', 'B', ['fighter'], 9, 'play', true]);
    expect(calls[1].params?.[6]).toBe(false);
  });
  it('never writes for an AI match', async () => {
    expect(await recordOnlineMatchCredits(client, { id: 'M', is_pve: true, player_one_id: 'A', player_two_id: 'B' },
      { p1: [], p2: [] }, 'A', 9, 'play')).toBe(0);
    expect(calls).toHaveLength(0);
  });
});

describe('GET /skins/earned', () => {
  it('needs auth', async () => {
    expect((await request(app).get('/skins/earned')).status).toBe(401);
  });
  it('returns progress computed from this account only', async () => {
    handler = (sql) => sql.includes('online_match_credits') ? { rows: [row(), row(), row()] } : { rows: [] };
    const r = await request(app).get('/skins/earned').set('Authorization', auth);
    expect(r.status).toBe(200);
    expect(r.body.data.perClass.fighter).toEqual({ counted: 3, earned: 1, nextIn: 3 });
    const q = calls.find(c => c.sql.includes('online_match_credits'))!;
    expect(q.params).toEqual([USER]);
  });
});
