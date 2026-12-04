/**
 * Service-level tests for the 2026-12-04 match-integrity audit
 * (AUDIT_MATCH_INTEGRITY_2026-12-04.md): M1, M2, M3, M6, M9, M10, M14.
 * Same fake-DB pattern as rodEventPersistence.test.ts — no database, no server.
 * The fake supports BEGIN/ROLLBACK and SAVEPOINTs by snapshotting the whole
 * in-memory db, so rollback behaviour (M6) is actually exercised.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { buildInitialState } from '../src/game/initialState.js';
import { MatchState, MoveAction } from '../src/types/matchState.js';

vi.mock('../src/services/notificationService.js', () => ({
  notifyUser: vi.fn().mockResolvedValue(undefined),
  notifyMatchPlayers: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../src/services/achievementService.js', () => ({
  evaluateAchievements: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../src/config/index.js', () => ({
  config: { game: { matchmakingInitialRange: 100, matchmakingRangeIncrement: 25, turnDeadlineHours: 72, requiredAppVersion: '1.0.123' }, expo: { accessToken: '' }, isDevelopment: true },
}));
vi.mock('../src/utils/logger.js', () => ({ logger: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

type Row = Record<string, unknown>;
interface Db {
  matches: Map<string, Row>; history: Row[]; users: Map<string, Row>; teams: Map<string, Row>;
  queue: Row[]; unitDefs: Row[]; abilityDefs: Row[]; seq: number;
}
let db: Db;
const fresh = (): Db => ({ matches: new Map(), history: [], users: new Map(), teams: new Map(), queue: [], unitDefs: [], abilityDefs: [], seq: 0 });
const snap = (d: Db): Db => structuredClone(d);
const hooks = { failQueueDeleteOnce: false, afterEnforcerSelect: null as null | (() => void) };

function fakeQuery(text: string, params: unknown[] = []): { rows: Row[]; rowCount: number } {
  const t = text.replace(/\s+/g, ' ').trim();
  const ok = (rows: Row[] = [], rowCount = rows.length) => ({ rows, rowCount });
  // matches
  if (t.startsWith('SELECT * FROM matches WHERE id')) { const m = db.matches.get(params[0] as string); return ok(m ? [m] : []); }
  if (t.startsWith('SELECT * FROM matches WHERE status = $1 AND is_pve')) return ok([...db.matches.values()].filter((m) => m.status === params[0] && m.is_pve && m.active_player_id === params[1]));
  if (t.startsWith('DELETE FROM matchmaking_queue WHERE team_id')) { db.queue = db.queue.filter((q) => q.team_id !== params[0]); return ok(); }
  if (t.startsWith('SELECT id FROM matches WHERE status')) {
    const now = Date.now();
    const rows = [...db.matches.values()].filter((m) => m.status === 'active' && m.turn_deadline && new Date(m.turn_deadline as string).getTime() < now).map((m) => ({ id: m.id }));
    hooks.afterEnforcerSelect?.();
    return ok(rows);
  }
  if (t.startsWith('UPDATE matches SET match_state = $1 WHERE')) { Object.assign(db.matches.get(params[1] as string)!, { match_state: JSON.parse(params[0] as string) }); return ok(); }
  if (t.startsWith('UPDATE matches SET match_state = $1, last_turn_events = $2, turn_number = $3 WHERE')) {
    Object.assign(db.matches.get(params[3] as string)!, { match_state: JSON.parse(params[0] as string), last_turn_events: JSON.parse(params[1] as string), turn_number: params[2] });
    return ok();
  }
  if (t.startsWith('UPDATE matches SET match_state')) {
    const [state, active, turn, deadline, events, id] = params as string[];
    Object.assign(db.matches.get(id)!, { match_state: JSON.parse(state), active_player_id: active, turn_number: turn, turn_deadline: deadline, last_turn_events: JSON.parse(events) });
    return ok();
  }
  if (t.startsWith('UPDATE matches SET status')) {
    const [winner, d1, d2, id] = params as string[];
    Object.assign(db.matches.get(id)!, { status: 'completed', winner_id: winner, elo_delta_p1: d1, elo_delta_p2: d2, completed_at: new Date().toISOString() });
    return ok();
  }
  if (t.startsWith('INSERT INTO matches')) {
    const id = `aaaaaaaa-aaaa-4aaa-8aaa-${String(++db.seq).padStart(12, '0')}`;
    const [p1, p2, t1, t2, active, deadline, state, ranked] = params as string[];
    db.matches.set(id, { id, player_one_id: p1, player_two_id: p2, player_one_team: t1, player_two_team: t2, status: 'active', active_player_id: active, turn_number: 1, turn_deadline: deadline, match_state: JSON.parse(state), is_ranked: ranked, is_pve: false });
    return ok([{ id }]);
  }
  // turn history
  if (t.startsWith('INSERT INTO turn_history')) {
    const [mid, pid, tn, , , ev] = params as string[];
    if (db.history.some((h) => h.match_id === mid && Number(h.turn_number) === Number(tn))) {
      if (t.includes('ON CONFLICT')) return ok([], 0);
      throw new Error('duplicate turn_history');
    }
    db.history.push({ match_id: mid, player_id: pid, turn_number: Number(tn), events: JSON.parse(ev) });
    return ok();
  }
  if (t.startsWith('SELECT player_id FROM turn_history')) return ok(db.history.filter((h) => h.match_id === params[0] && h.turn_number === params[1]));
  // users / elo
  if (t.startsWith('SELECT id, elo FROM users WHERE id = ANY')) return ok((params[0] as string[]).map((id) => db.users.get(id)).filter(Boolean) as Row[]);
  if (t.startsWith('UPDATE users SET elo = GREATEST(100, elo + $1)')) { const u = db.users.get(params[1] as string)!; u.elo = Math.max(100, (u.elo as number) + (params[0] as number)); return ok(); }
  if (t.startsWith('UPDATE users SET account_xp')) { const u = db.users.get(params[1] as string)!; u.account_xp = (u.account_xp as number) + (params[0] as number); u.account_level = Math.floor((u.account_xp as number) / 200) + 1; return ok(); }
  if (t.includes('FROM (VALUES')) return ok([]);
  if (t.startsWith('INSERT INTO match_analytics')) return ok();
  // abilities / teams / units
  if (t.includes('FROM ability_definitions')) return ok(db.abilityDefs);
  if (t.startsWith('SELECT unit_ids, placement, unit_customizations FROM teams')) { const tm = db.teams.get(params[0] as string); return ok(tm ? [tm] : []); }
  if (t.includes('FROM unit_definitions WHERE id = ANY')) return ok(db.unitDefs.filter((u) => (params[0] as string[]).includes(u.id as string)));
  // queue
  if (t.startsWith('DELETE FROM matchmaking_queue WHERE entered_at <')) {
    const cutoff = Date.now() - Number(params[0]) * 3600_000;
    const before = db.queue.length; db.queue = db.queue.filter((q) => new Date(q.entered_at as string).getTime() >= cutoff); return ok([], before - db.queue.length);
  }
  if (t.startsWith('DELETE FROM matchmaking_queue q WHERE NOT EXISTS')) {
    db.queue = db.queue.filter((q) => { const tm = db.teams.get(q.team_id as string); return tm && tm.user_id === q.user_id && tm.is_active !== false; }); return ok();
  }
  if (t.startsWith('DELETE FROM matchmaking_queue WHERE app_version IS DISTINCT FROM')) { db.queue = db.queue.filter((q) => q.app_version === params[0]); return ok(); }
  if (t.startsWith('SELECT * FROM matchmaking_queue ORDER BY')) return ok([...db.queue].sort((a, b) => String(a.entered_at).localeCompare(String(b.entered_at))).map((q) => ({ ...q })));
  if (t.startsWith('DELETE FROM matchmaking_queue WHERE user_id = ANY')) {
    if (hooks.failQueueDeleteOnce) { hooks.failQueueDeleteOnce = false; throw new Error('simulated queue DELETE failure'); }
    db.queue = db.queue.filter((q) => !(params[0] as string[]).includes(q.user_id as string)); return ok();
  }
  if (t.startsWith('UPDATE matchmaking_queue SET elo_search_range = LEAST')) {
    const [inc, ids, cap] = params as [number, string[], number];
    for (const q of db.queue) if (ids.includes(q.user_id as string)) q.elo_search_range = Math.min(cap, (q.elo_search_range as number) + inc);
    return ok();
  }
  if (t.startsWith('SELECT id FROM teams WHERE id = $1 AND user_id = $2')) { const tm = db.teams.get(params[0] as string); return ok(tm && tm.user_id === params[1] ? [{ id: params[0] }] : []); }
  if (t.startsWith('SELECT elo FROM users WHERE id')) return ok([{ elo: (db.users.get(params[0] as string)?.elo as number) ?? 1200 }]);
  if (t.startsWith('INSERT INTO matchmaking_queue')) {
    const [uid, tid, elo, range, ver] = params as [string, string, number, number, string];
    const row = { user_id: uid, team_id: tid, elo, elo_search_range: range, app_version: ver, entered_at: new Date().toISOString() };
    const i = db.queue.findIndex((q) => q.user_id === uid);
    if (i >= 0) { if (!t.includes('ON CONFLICT')) throw Object.assign(new Error('dup'), { code: '23505' }); db.queue[i] = row; } else db.queue.push(row);
    return ok();
  }
  if (t.startsWith('SELECT COUNT(*) as count FROM matchmaking_queue')) return ok([{ count: String(db.queue.length) }]);
  throw new Error(`FakeDb: unhandled SQL: ${t.slice(0, 140)}`);
}

// Transaction + savepoint emulation via whole-db snapshots.
async function fakeTx(fn: (c: unknown) => Promise<unknown>) {
  const before = snap(db);
  const savepoints = new Map<string, Db>();
  const client = {
    query: async (text: string, params?: unknown[]) => {
      const t = text.trim();
      const sp = /^SAVEPOINT (\w+)/.exec(t); if (sp) { savepoints.set(sp[1], snap(db)); return { rows: [], rowCount: 0 }; }
      const rb = /^ROLLBACK TO SAVEPOINT (\w+)/.exec(t); if (rb) { db = snap(savepoints.get(rb[1])!); return { rows: [], rowCount: 0 }; }
      if (/^RELEASE SAVEPOINT/.test(t)) return { rows: [], rowCount: 0 };
      return fakeQuery(text, params as unknown[]);
    },
    release: () => {},
  };
  try { return await fn(client); } catch (e) { db = before; throw e; }
}
vi.mock('../src/db/pool.js', () => ({
  query: vi.fn(async (text: string, params?: unknown[]) => fakeQuery(text, params as unknown[])),
  withTransaction: vi.fn(async (fn: (c: unknown) => Promise<unknown>) => fakeTx(fn)),
  pool: { query: vi.fn(), connect: vi.fn() },
  checkDatabaseConnection: vi.fn(),
}));

const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '22222222-2222-4222-8222-222222222222';
const T1 = '33333333-3333-4333-8333-333333333333';
const T2 = '44444444-4444-4444-8444-444444444444';

let matchService: typeof import('../src/services/matchService.js');
let mm: typeof import('../src/services/matchmakingService.js');
let baseState: MatchState;
let abilityDefs: Row[]; let unitDefs: Row[];

beforeAll(async () => {
  const { ABILITY_DEFS, UNIT_DEFS } = await import('../src/config/gameData.js');
  abilityDefs = ABILITY_DEFS.map((a, i) => ({
    id: `ab-${i}`, slug: a.slug, name: a.name, description: a.description, targeting_type: a.targetingType, range: a.range,
    area_radius: a.areaRadius, cooldown_turns: a.cooldownTurns, is_special: a.isSpecial, is_unblockable: a.isUnblockable,
    exclude_allies: a.excludeAllies, is_multi_hit: a.isMultiHit ?? false, effects: a.effects,
  }));
  unitDefs = UNIT_DEFS.map((u, i) => ({ id: `unit-${i}`, ...u, max_health: u.maxHealth, armor_class: u.armorClass, movement_range: u.movementRange, special_options: u.specialOptions, passive_options: u.passiveOptions, unlock_level: u.unlockLevel, asset_key: u.assetKey, is_active: true }));
  const { DEFAULT_UNITS } = await import('../src/ai/defaultData.js');
  const team = ['warlock', 'ranger', 'barbarian', 'wizard'].map((s) => DEFAULT_UNITS[s]);
  const specials = [{ specialSlug: 'fear', passiveSlug: null }, { specialSlug: 'pinning', passiveSlug: null }, { specialSlug: 'roar', passiveSlug: null }, { specialSlug: 'freeze', passiveSlug: null }];
  baseState = buildInitialState(P1, P2, team, team,
    [{ x: 1, y: 1 }, { x: 1, y: 3 }, { x: 1, y: 5 }, { x: 1, y: 7 }],
    [{ x: 6, y: 0 }, { x: 6, y: 2 }, { x: 6, y: 4 }, { x: 6, y: 6 }], P1, specials, specials);
  matchService = await import('../src/services/matchService.js');
  mm = await import('../src/services/matchmakingService.js');
});

const MID = 'bbbbbbbb-bbbb-4bbb-8bbb-000000000001';
function seedMatch(over: Row = {}) {
  db.matches.set(MID, {
    id: MID, player_one_id: P1, player_two_id: P2, player_one_team: T1, player_two_team: T2, status: 'active',
    active_player_id: baseState.activePlayerId, turn_number: baseState.turnNumber, turn_deadline: new Date(Date.now() + 3600_000).toISOString(),
    winner_id: null, match_state: structuredClone(baseState), last_turn_events: [], is_pve: false, is_ranked: false,
    created_at: new Date().toISOString(), ...over,
  });
  return db.matches.get(MID)!;
}
function firstMove(state: MatchState): MoveAction {
  const u = state.units.find((x) => x.ownerPlayerId === state.activePlayerId && x.isAlive)!;
  return { type: 'MOVE', unitInstanceId: u.instanceId, destination: { x: u.position.x + 1, y: u.position.y } };
}

beforeEach(() => {
  db = fresh(); db.abilityDefs = abilityDefs; db.unitDefs = unitDefs;
  db.users.set(P1, { id: P1, elo: 1200, account_xp: 0, account_level: 1 });
  db.users.set(P2, { id: P2, elo: 1200, account_xp: 0, account_level: 1 });
  const ids = (slugs: string[]) => slugs.map((s) => unitDefs.find((u) => u.slug === s)!.id);
  db.teams.set(T1, { user_id: P1, is_active: true, unit_ids: ids(['fighter', 'barbarian', 'ranger', 'rogue']), placement: [{ x: 1, y: 1 }, { x: 1, y: 3 }, { x: 1, y: 5 }, { x: 1, y: 7 }], unit_customizations: [] });
  db.teams.set(T2, { user_id: P2, is_active: true, unit_ids: ids(['wizard', 'cleric', 'sorcerer', 'warlock']), placement: [{ x: 1, y: 0 }, { x: 1, y: 2 }, { x: 1, y: 4 }, { x: 1, y: 6 }], unit_customizations: [] });
  hooks.failQueueDeleteOnce = false; hooks.afterEnforcerSelect = null;
});

describe('M1: legacy /turn is rejected while a ROD turn is open', () => {
  it('action via /action then the same action via /turn → TurnValidationError, state unchanged', async () => {
    const m = seedMatch();
    const actor = baseState.activePlayerId;
    const move = firstMove(baseState);
    await matchService.submitRodAction(MID, actor, move, 0);
    const mid = JSON.stringify(m.match_state);
    await expect(matchService.submitTurn(MID, actor, [move, { type: 'END_TURN' }])).rejects.toBeInstanceOf(matchService.TurnValidationError);
    expect(JSON.stringify(db.matches.get(MID)!.match_state)).toBe(mid);
  });
});

describe('M2/M3: deadline timeouts', () => {
  it('a match completed between the enforcer SELECT and its write is left untouched', async () => {
    seedMatch({ turn_deadline: new Date(Date.now() - 1000).toISOString(), is_ranked: true });
    hooks.afterEnforcerSelect = () => Object.assign(db.matches.get(MID)!, { status: 'completed', winner_id: P1 });
    await mm.runDeadlineEnforcer();
    expect(db.matches.get(MID)!.winner_id).toBe(P1);
    expect(db.users.get(P1)!.elo).toBe(1200);
  });

  it('a match whose deadline was extended meanwhile is left untouched', async () => {
    seedMatch({ turn_deadline: new Date(Date.now() - 1000).toISOString() });
    hooks.afterEnforcerSelect = () => Object.assign(db.matches.get(MID)!, { turn_deadline: new Date(Date.now() + 3600_000).toISOString(), active_player_id: P2 });
    await mm.runDeadlineEnforcer();
    expect(db.matches.get(MID)!.status).toBe('active');
  });

  it('an expired ranked match applies Elo exactly once, the stalling player loses', async () => {
    seedMatch({ turn_deadline: new Date(Date.now() - 1000).toISOString(), is_ranked: true, active_player_id: P1 });
    await mm.runDeadlineEnforcer();
    await mm.runDeadlineEnforcer();
    expect(await matchService.timeoutMatch(MID)).toBeNull();
    const m = db.matches.get(MID)!;
    expect(m.status).toBe('completed');
    expect(m.winner_id).toBe(P2);
    expect(m.elo_delta_p2).toBeGreaterThan(0);
    expect(m.elo_delta_p1).toBeLessThan(0);
    expect(db.users.get(P2)!.elo).toBe(1200 + (m.elo_delta_p2 as number));
    expect(db.users.get(P2)!.account_xp).toBeGreaterThan(0);
  });
});

describe('M14: Elo floor is applied to the stored value', () => {
  it('a loser at 105 does not drop below 100', async () => {
    db.users.get(P1)!.elo = 105; db.users.get(P2)!.elo = 105; // even match: delta -16
    seedMatch({ is_ranked: true });
    await matchService.forfeitMatch(MID, P1);
    expect(db.users.get(P1)!.elo).toBe(100);
  });
});

describe('M6: matchmaking creates the match inside the transaction', () => {
  it('a failing queue DELETE leaves no orphan match; next run pairs them exactly once', async () => {
    const now = new Date().toISOString();
    db.queue.push({ user_id: P1, team_id: T1, elo: 1200, elo_search_range: 100, app_version: '1.0.123', entered_at: now });
    db.queue.push({ user_id: P2, team_id: T2, elo: 1200, elo_search_range: 100, app_version: '1.0.123', entered_at: now });
    hooks.failQueueDeleteOnce = true;
    await mm.runMatchmakingJob();
    expect(db.matches.size).toBe(0);
    expect(db.queue.length).toBe(2);
    await mm.runMatchmakingJob();
    expect(db.matches.size).toBe(1);
    expect(db.queue.length).toBe(0);
    expect([...db.matches.values()][0].is_ranked).toBe(true);
  });
});

describe('M9: queue rows expire, refresh, and the range is capped', () => {
  it('a row from another app version is removed, not paired', async () => {
    const now = new Date().toISOString();
    db.queue.push({ user_id: P1, team_id: T1, elo: 1200, elo_search_range: 100, app_version: '1.0.122', entered_at: now });
    db.queue.push({ user_id: P2, team_id: T2, elo: 1200, elo_search_range: 100, app_version: '1.0.123', entered_at: now });
    await mm.runMatchmakingJob();
    expect(db.matches.size).toBe(0);
    expect(db.queue.map((q) => q.user_id)).toEqual([P2]);
  });

  it('rows older than the max age, or with an inactive team, are dropped', async () => {
    db.queue.push({ user_id: P1, team_id: T1, elo: 1200, elo_search_range: 100, app_version: '1.0.123', entered_at: new Date(Date.now() - (mm.QUEUE_MAX_AGE_HOURS + 1) * 3600_000).toISOString() });
    db.queue.push({ user_id: P2, team_id: T2, elo: 1200, elo_search_range: 100, app_version: '1.0.123', entered_at: new Date().toISOString() });
    db.teams.get(T2)!.is_active = false;
    await mm.runMatchmakingJob();
    expect(db.queue.length).toBe(0);
  });

  it('re-entering the queue refreshes the row instead of 409', async () => {
    db.queue.push({ user_id: P1, team_id: T1, elo: 1000, elo_search_range: 900, app_version: '1.0.122', entered_at: new Date(0).toISOString() });
    await mm.enterQueue(P1, T1, '1.0.123');
    expect(db.queue).toHaveLength(1);
    expect(db.queue[0].app_version).toBe('1.0.123');
    expect(db.queue[0].elo_search_range).toBe(100);
  });

  it('the search range stops growing at the cap', async () => {
    db.queue.push({ user_id: P1, team_id: T1, elo: 1200, elo_search_range: mm.MAX_ELO_SEARCH_RANGE - 5, app_version: '1.0.123', entered_at: new Date().toISOString() });
    db.queue.push({ user_id: P2, team_id: T2, elo: 3000, elo_search_range: 100, app_version: '1.0.123', entered_at: new Date().toISOString() });
    await mm.runMatchmakingJob();
    await mm.runMatchmakingJob();
    expect(db.queue.find((q) => q.user_id === P1)!.elo_search_range).toBe(mm.MAX_ELO_SEARCH_RANGE);
  });
});

describe('M10: ROD retry semantics', () => {
  it('replaying seq 0 returns the same events and applies nothing twice', async () => {
    seedMatch();
    const actor = baseState.activePlayerId; const move = firstMove(baseState);
    const a = await matchService.submitRodAction(MID, actor, move, 0, baseState.turnNumber);
    const stored = JSON.stringify(db.matches.get(MID)!.match_state);
    const b = await matchService.submitRodAction(MID, actor, { ...move }, 0, baseState.turnNumber);
    expect(b.replayed).toBe(true);
    expect(b.events).toEqual(a.events);
    expect(b.events.length).toBeGreaterThan(0);
    expect(JSON.stringify(db.matches.get(MID)!.match_state)).toBe(stored);
    expect(a.turnNumber).toBe(baseState.turnNumber);
  });

  it('seq 0 again with a DIFFERENT action → ActionConflictError', async () => {
    seedMatch();
    const actor = baseState.activePlayerId; const move = firstMove(baseState);
    await matchService.submitRodAction(MID, actor, move, 0);
    const other: MoveAction = { ...move, destination: { x: move.destination.x, y: move.destination.y + 1 } };
    await expect(matchService.submitRodAction(MID, actor, other, 0)).rejects.toBeInstanceOf(matchService.ActionConflictError);
  });

  it('an action for a stale turnNumber → ActionConflictError', async () => {
    seedMatch();
    const actor = baseState.activePlayerId;
    await expect(matchService.submitRodAction(MID, actor, firstMove(baseState), 0, baseState.turnNumber + 5))
      .rejects.toBeInstanceOf(matchService.ActionConflictError);
  });

  it('end-turn retried with its turnNumber returns the stored result, state unchanged', async () => {
    seedMatch();
    const actor = baseState.activePlayerId; const tn = baseState.turnNumber;
    await matchService.submitRodAction(MID, actor, firstMove(baseState), 0, tn);
    const first = await matchService.submitRodEndTurn(MID, actor, tn);
    expect(first.replayed).toBeUndefined();
    const after = JSON.stringify(db.matches.get(MID)!.match_state);
    const second = await matchService.submitRodEndTurn(MID, actor, tn);
    expect(second.replayed).toBe(true);
    expect(JSON.stringify(db.matches.get(MID)!.match_state)).toBe(after);
    expect(db.history.filter((h) => h.match_id === MID)).toHaveLength(1);
  });

  it('end-turn retry WITHOUT turnNumber still gets the old 403 (no silent behaviour change)', async () => {
    seedMatch();
    const actor = baseState.activePlayerId;
    await matchService.submitRodAction(MID, actor, firstMove(baseState), 0);
    await matchService.submitRodEndTurn(MID, actor);
    await expect(matchService.submitRodEndTurn(MID, actor)).rejects.toBeInstanceOf(matchService.NotYourTurnError);
  });
});

describe('HARDEN1204 review fixes (B1, B3, B4, queue nit)', () => {
  async function pveSetup(fableToMove: boolean) {
    const { FABLE_PLAYER_ID } = await import('../src/game/initialState.js');
    const { DEFAULT_UNITS } = await import('../src/ai/defaultData.js');
    const team = ['warlock', 'ranger', 'barbarian', 'wizard'].map((s) => DEFAULT_UNITS[s]);
    const specials = [{ specialSlug: 'fear', passiveSlug: null }, { specialSlug: 'pinning', passiveSlug: null }, { specialSlug: 'roar', passiveSlug: null }, { specialSlug: 'freeze', passiveSlug: null }];
    const st = buildInitialState(P1, FABLE_PLAYER_ID, team, team,
      [{ x: 1, y: 1 }, { x: 1, y: 3 }, { x: 1, y: 5 }, { x: 1, y: 7 }],
      [{ x: 6, y: 0 }, { x: 6, y: 2 }, { x: 6, y: 4 }, { x: 6, y: 6 }], fableToMove ? FABLE_PLAYER_ID : P1, specials, specials);
    db.matches.set(MID, {
      id: MID, player_one_id: P1, player_two_id: FABLE_PLAYER_ID, status: 'active', active_player_id: st.activePlayerId,
      turn_number: st.turnNumber, turn_deadline: new Date(Date.now() + 3600_000).toISOString(), winner_id: null,
      match_state: st, last_turn_events: [], is_pve: true, is_ranked: false, created_at: new Date().toISOString(),
    });
    return FABLE_PLAYER_ID;
  }

  it('B1: a throwing Fable brain leaves the human turn committed and the deadline job heals Fable\'s turn', async () => {
    await pveSetup(false);
    const st = db.matches.get(MID)!.match_state as MatchState;
    const { OptimalBrain } = await import('../src/ai/aiBrain.js');
    // Round 1: a bare END_TURN fallback is illegal, so Fable's plan fails —
    // but the human's committed turn answers OK, not 500 (AUDIT RC124 #6)...
    const spy = vi.spyOn(OptimalBrain.prototype, 'selectActions').mockImplementationOnce(() => { throw new Error('brain boom'); });
    try {
      await expect(matchService.submitTurn(MID, P1, [firstMove(st), { type: 'END_TURN' }])).resolves.toBeDefined();
    } finally { spy.mockRestore(); }
    const fable = db.matches.get(MID)!.player_two_id;
    expect(db.matches.get(MID)!.active_player_id).toBe(fable);
    // ...and the next deadline-job tick re-runs Fable's turn.
    await mm.runDeadlineEnforcer();
    expect(db.matches.get(MID)!.active_player_id).toBe(P1);
  });

  it('B1: past round 1, a throwing brain degrades that Fable turn to END_TURN in the same request', async () => {
    await pveSetup(false);
    const { OptimalBrain } = await import('../src/ai/aiBrain.js');
    let calls = 0;
    const real = OptimalBrain.prototype.selectActions;
    // Play normally until round 1 is over, then make the brain throw.
    const spy = vi.spyOn(OptimalBrain.prototype, 'selectActions').mockImplementation(function (this: unknown, ...args: unknown[]) {
      const s = args[0] as MatchState;
      if (!s.initiative?.isRound1) { calls++; throw new Error('brain boom'); }
      return (real as (...a: unknown[]) => never).apply(this, args);
    });
    try {
      for (let i = 0; i < 12 && calls === 0; i++) {
        const m = db.matches.get(MID)!;
        if (m.status !== 'active' || m.active_player_id !== P1) break;
        const st = m.match_state as MatchState;
        const committed = new Set(st.initiative?.order ?? []);
        const u = st.units.find((x) => x.ownerPlayerId === P1 && x.isAlive && (!st.initiative?.isRound1 || !committed.has(x.instanceId)));
        const acts = st.initiative?.isRound1 && u ? [{ type: 'MOVE' as const, unitInstanceId: u.instanceId, destination: { x: u.position.x, y: u.position.y } }, { type: 'END_TURN' as const }] : [{ type: 'END_TURN' as const }];
        await matchService.submitTurn(MID, P1, acts as never).catch(() => matchService.submitTurn(MID, P1, [{ type: 'END_TURN' }]));
      }
    } finally { spy.mockRestore(); }
    expect(calls).toBeGreaterThan(0);
    expect(db.matches.get(MID)!.active_player_id).toBe(P1);
  });

  it('B1: the deadline job heals a PvE match stuck on Fable to move', async () => {
    await pveSetup(true);
    await mm.runDeadlineEnforcer();
    const m = db.matches.get(MID)!;
    expect(m.status).toBe('active');
    expect(m.active_player_id).toBe(P1);
  });

  it('B3: legacy /turn with exactly [END_TURN] during an open ROD turn ends it via end-turn', async () => {
    seedMatch();
    const actor = baseState.activePlayerId;
    await matchService.submitRodAction(MID, actor, firstMove(baseState), 0);
    await matchService.submitTurn(MID, actor, [{ type: 'END_TURN' }]);
    const m = db.matches.get(MID)!;
    expect(m.active_player_id).not.toBe(actor);
    expect((m.match_state as MatchState).turnContext).toBeFalsy();
    expect(db.history.filter((h) => h.match_id === MID)).toHaveLength(1);
  });

  it('B3: any other legacy body during an open ROD turn is still rejected', async () => {
    seedMatch();
    const actor = baseState.activePlayerId; const move = firstMove(baseState);
    await matchService.submitRodAction(MID, actor, move, 0);
    await expect(matchService.submitTurn(MID, actor, [move, { type: 'END_TURN' }])).rejects.toBeInstanceOf(matchService.TurnValidationError);
  });

  it('B4: queue rows live 48 hours', async () => {
    expect(mm.QUEUE_MAX_AGE_HOURS).toBe(48);
    db.queue.push({ user_id: P1, team_id: T1, elo: 1200, elo_search_range: 100, app_version: '1.0.123', entered_at: new Date(Date.now() - 47 * 3600_000).toISOString() });
    db.queue.push({ user_id: P2, team_id: T2, elo: 3000, elo_search_range: 100, app_version: '1.0.123', entered_at: new Date(Date.now() - 49 * 3600_000).toISOString() });
    await mm.runMatchmakingJob();
    expect(db.queue.map((q) => q.user_id)).toEqual([P1]);
  });

  it('nit: a queued team referencing a removed unit is dropped, not retried every tick', async () => {
    (db.teams.get(T2)!.unit_ids as string[])[0] = 'unit-removed';
    const now = new Date().toISOString();
    db.queue.push({ user_id: P1, team_id: T1, elo: 1200, elo_search_range: 100, app_version: '1.0.123', entered_at: now });
    db.queue.push({ user_id: P2, team_id: T2, elo: 1200, elo_search_range: 100, app_version: '1.0.123', entered_at: now });
    await mm.runMatchmakingJob();
    expect(db.matches.size).toBe(0);
    expect(db.queue.map((q) => q.user_id)).toEqual([P1]);
  });
});
