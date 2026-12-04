/**
 * Fixes for mobile/AUDIT_SERVER_SMALL_2026-12-04.md (findings 1-10).
 * The pool is mocked: each test scripts the rows a query returns and asserts
 * on the SQL the service sends.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

process.env.DATABASE_URL ||= 'postgres://fake/fake';
process.env.JWT_ACCESS_SECRET ||= 'test-access-secret-0123456789abcdef';
process.env.JWT_REFRESH_SECRET ||= 'test-refresh-secret-0123456789abcdef';

type Handler = (sql: string, params?: unknown[]) => { rows: unknown[]; rowCount?: number } | undefined;
let handler: Handler = () => ({ rows: [] });
const calls: Array<{ sql: string; params?: unknown[] }> = [];
const run = async (sql: string, params?: unknown[]) => {
  calls.push({ sql, params });
  return handler(sql, params) ?? { rows: [], rowCount: 0 };
};
const client = { query: vi.fn(run) };

vi.mock('../src/db/pool.js', async () => {
  const ac = await import('../src/db/afterCommit.js');
  return {
    query: vi.fn(run),
    withTransaction: vi.fn(async (fn: (c: unknown) => Promise<unknown>) => {
      ac.beginAfterCommit(client);
      try { const r = await fn(client); ac.flushAfterCommit(client); return r; }
      catch (e) { ac.discardAfterCommit(client); throw e; }
    }),
    checkDatabaseConnection: vi.fn(),
  };
});
vi.mock('../src/services/notificationService.js', () => ({ notifyUser: vi.fn(async () => {}) }));
vi.mock('../src/services/matchService.js', () => ({ createMatch: vi.fn(async () => ({ matchId: 'm1' })) }));
vi.mock('../src/services/emailService.js', () => ({ sendPasswordResetEmail: vi.fn(async () => true) }));

const { withTransaction } = await import('../src/db/pool.js');
const { onCommit } = await import('../src/db/afterCommit.js');
const teamService = await import('../src/services/teamService.js');
const { refreshLeaderboardSnapshot } = await import('../src/services/leaderboardService.js');
const { evaluateAchievements } = await import('../src/services/achievementService.js');
const { notifyUser } = await import('../src/services/notificationService.js');
const { sendPasswordResetEmail } = await import('../src/services/emailService.js');
const authService = await import('../src/services/authService.js');
const { acceptChallenge } = await import('../src/services/challengeService.js');
const { FABLE_PLAYER_ID } = await import('../src/game/initialState.js');

const tick = () => new Promise((r) => setImmediate(r));
const unitRow = (id: string, slug: string) => ({
  id, slug, name: slug, max_health: 10, armor_class: 10, movement_range: 3, abilities: [], passives: [],
  special_options: [], passive_options: [], unlock_level: 1, asset_key: slug, is_active: true,
});

beforeEach(() => { calls.length = 0; handler = () => ({ rows: [] }); vi.mocked(notifyUser).mockClear(); });

describe('1: class cap counts slots', () => {
  it('rejects the same id four times or three times', () => {
    const units = [{ id: 'A', slug: 'wizard' }, { id: 'B', slug: 'rogue' }];
    expect(() => teamService.assertClassCap(['A', 'A', 'A', 'A'], units)).toThrow(/at most 2/);
    expect(() => teamService.assertClassCap(['A', 'A', 'A', 'B'], units)).toThrow(/wizard/);
    expect(() => teamService.assertClassCap(['A', 'A', 'B', 'B'], units)).not.toThrow();
  });

  it('a legacy over-cap team can still be renamed; changing its lineup is checked', async () => {
    const legacy = { id: 't1', user_id: 'u1', name: 'old', unit_ids: ['A', 'A', 'A', 'B'], placement: null,
      unit_customizations: [], is_active: true, created_at: new Date() };
    handler = (sql) => {
      if (sql.includes('FROM teams')) return { rows: [legacy] };
      if (sql.includes('FROM unit_definitions')) return { rows: [unitRow('A', 'wizard'), unitRow('B', 'rogue')] };
      if (sql.startsWith('UPDATE teams')) return { rows: [{ ...legacy, name: 'new' }] };
    };
    const t = await teamService.updateTeam({ teamId: 't1', userId: 'u1', accountLevel: 1, name: 'new' });
    expect(t.name).toBe('new');
    await expect(teamService.updateTeam({ teamId: 't1', userId: 'u1', accountLevel: 1, unitIds: ['A', 'A', 'A', 'A'] }))
      .rejects.toThrow(/at most 2/);
  });
});

describe('2: team count cap', () => {
  it('editing at 10 teams does not run the count check', async () => {
    const row = { id: 't1', user_id: 'u1', name: 'n', unit_ids: ['A', 'A', 'B', 'B'], placement: null,
      unit_customizations: [], is_active: true, created_at: new Date() };
    handler = (sql) => {
      if (sql.includes('COUNT(*)')) return { rows: [{ count: '10' }] };
      if (sql.includes('FROM teams')) return { rows: [row] };
      if (sql.includes('FROM unit_definitions')) return { rows: [unitRow('A', 'wizard'), unitRow('B', 'rogue')] };
      if (sql.startsWith('UPDATE teams')) return { rows: [row] };
    };
    await expect(teamService.updateTeam({ teamId: 't1', userId: 'u1', accountLevel: 1, name: 'x' })).resolves.toBeTruthy();
    expect(calls.some((c) => c.sql.includes('COUNT(*)'))).toBe(false);
  });

  it('create locks per user, then counts, inside one transaction', async () => {
    handler = (sql) => {
      if (sql.includes('COUNT(*)')) return { rows: [{ count: '10' }] };
      if (sql.includes('FROM unit_definitions')) return { rows: [unitRow('A', 'wizard'), unitRow('B', 'rogue')] };
    };
    await expect(teamService.createTeam({ name: 'n', unitIds: ['A', 'A', 'B', 'B'], userId: 'u1', accountLevel: 1 }))
      .rejects.toThrow(/at most 10/);
    const lock = calls.findIndex((c) => c.sql.includes('pg_advisory_xact_lock'));
    const count = calls.findIndex((c) => c.sql.includes('COUNT(*)'));
    expect(lock).toBeGreaterThanOrEqual(0);
    expect(count).toBeGreaterThan(lock);
  });
});

describe('3: leaderboard snapshot filters', () => {
  it('excludes deleted, Fable and never-played accounts', async () => {
    await refreshLeaderboardSnapshot();
    const c = calls[0];
    expect(c.sql).toMatch(/deleted_at IS NULL/);
    expect(c.sql).toMatch(/HAVING COUNT\(m\.id\) > 0/);
    expect(c.params).toContain(FABLE_PLAYER_ID);
  });
});

describe('4/5: after-commit side effects', () => {
  it('runs after commit, never on rollback', async () => {
    const fired: string[] = [];
    await withTransaction(async (c) => { onCommit(c, () => fired.push('ok')); expect(fired).toEqual([]); });
    await withTransaction(async (c) => { onCommit(c, () => fired.push('bad')); throw new Error('x'); }).catch(() => {});
    await tick();
    expect(fired).toEqual(['ok']);
  });
});

describe('6: achievement pushes only for inserted rows', () => {
  it('a lost ON CONFLICT race sends no push', async () => {
    handler = (sql) => {
      if (sql.includes('FROM achievement_definitions')) return { rows: [{ slug: 'first', name: 'First', condition: { type: 'match_count', threshold: 0 } }] };
      if (sql.includes('INSERT INTO user_achievements')) return { rows: [] };
      if (sql.includes('FROM users')) return { rows: [{ elo: 1200, match_count: '1', win_count: '0', pvp_win_count: '0' }] };
    };
    expect(await evaluateAchievements('u1')).toEqual([]);
    await tick();
    expect(notifyUser).not.toHaveBeenCalled();
  });
  it('an inserted row sends one push', async () => {
    handler = (sql) => {
      if (sql.includes('FROM achievement_definitions')) return { rows: [{ slug: 'first', name: 'First', condition: { type: 'match_count', threshold: 0 } }] };
      if (sql.includes('INSERT INTO user_achievements')) return { rows: [{ achievement_slug: 'first' }] };
      if (sql.includes('FROM users')) return { rows: [{ elo: 1200, match_count: '1', win_count: '0', pvp_win_count: '0' }] };
    };
    expect(await evaluateAchievements('u1')).toEqual(['first']);
    await tick();
    expect(notifyUser).toHaveBeenCalledTimes(1);
  });
});

describe('8: forgot-password', () => {
  it('answers before hashing or sending', async () => {
    handler = (sql) => {
      if (sql.includes('FROM users')) return { rows: [{ id: 'u1', email: 'a@b.test' }] };
    };
    vi.mocked(sendPasswordResetEmail).mockClear();
    await authService.requestPasswordReset('a@b.test');
    expect(sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  it('a failed send gives the throttle back and expires the code', async () => {
    vi.mocked(sendPasswordResetEmail).mockResolvedValueOnce(false);
    await authService.issueResetCode('u1', 'a@b.test');
    const undo = calls.find((c) => c.sql.includes('GREATEST(request_count - 1'));
    expect(undo?.params).toEqual(['u1']);
  });
});

describe('9: push-token logout', () => {
  it('token-only still works; user and issuedAt narrow it', async () => {
    await authService.deactivatePushToken('ExpoPushToken[x]');
    expect(calls[0].params).toEqual(['ExpoPushToken[x]']);
    const at = new Date(Date.now() - 1000);
    await authService.deactivatePushToken('ExpoPushToken[x]', { userId: 'u1', issuedAt: at });
    expect(calls[1].sql).toMatch(/user_id = \$2 AND updated_at <= \$3/);
    expect(calls[1].params).toEqual(['ExpoPushToken[x]', 'u1', at.toISOString()]);
  });
});

describe('7: challenges against a deleted challenger or dead team', () => {
  const pending = { id: 'c1', challenger_id: 'u1', opponent_id: 'u2', status: 'pending',
    expires_at: new Date(Date.now() + 3600e3).toISOString(), challenger_team_id: 't1', opponent_username: 'b' };
  it('refuses when the challenger team/account is gone, accepts otherwise and pushes after commit', async () => {
    let alive = false;
    handler = (sql) => {
      if (sql.includes('FROM challenges')) return { rows: [pending] };
      if (sql.includes('JOIN users u ON u.id = t.user_id')) return { rows: alive ? [{}] : [] };
      if (sql.includes('FROM teams')) return { rows: [{ id: 't2' }] };
    };
    await expect(acceptChallenge('c1', 'u2', 't2')).rejects.toThrow(/no longer available/);
    alive = true;
    await expect(acceptChallenge('c1', 'u2', 't2')).resolves.toEqual({ matchId: 'm1' });
    await tick();
    expect(notifyUser).toHaveBeenCalledTimes(1);
  });
});
