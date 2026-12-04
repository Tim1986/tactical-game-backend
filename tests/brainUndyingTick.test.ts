/**
 * Audit 2026-12-04 (Fable brain) finding 1: the brain's willDieToOwnTick lacked
 * the engine's Undying exemption, so a burning Undying unit was treated as
 * doomed — round 1 the brain sent a bare END_TURN the engine rejects; round 2+
 * it forfeited a turn the unit would have survived. Uses the real "Pinning
 * Wall" Fable roster (fighters carry Undying).
 */
import { describe, it, expect } from 'vitest';
import { processTurn } from '../src/game/turnProcessor.js';
import { OptimalBrain } from '../src/ai/aiBrain.js';
import { buildAbilityMap } from '../src/ai/defaultData.js';
import { FABLE_TEAMS, fableCustomizations } from '../src/config/fableTeams.js';
import { MatchState, UnitInstance, InitiativeState } from '../src/types/matchState.js';

const P1 = 'p1'; const FABLE = '00000000-0000-0000-0000-000000000001';
const abilityMap = buildAbilityMap();
const brain = new OptimalBrain();
const team = FABLE_TEAMS.find((t) => t.name === 'Pinning Wall')!;

function fableUnits(): UnitInstance[] {
  const cust = fableCustomizations(team);
  return team.slugs.map((slug, i) => ({
    instanceId: `f${i}`, definitionSlug: slug, ownerPlayerId: FABLE,
    position: { x: 2 + i, y: 6 }, currentHealth: 30, maxHealth: 30, armorClass: 14,
    movementRange: 3, abilities: [slug === 'ranger' ? 'bow' : 'sword', cust[i].specialSlug!],
    passives: [cust[i].passiveSlug!], isAlive: true, hasMovedThisTurn: false,
    hasActedThisTurn: false, cooldowns: {}, statusEffects: [],
  }) as UnitInstance);
}
const human = (id: string, x: number): UnitInstance => ({
  instanceId: id, definitionSlug: 'fighter', ownerPlayerId: P1, position: { x, y: 1 },
  currentHealth: 30, maxHealth: 30, armorClass: 14, movementRange: 3, abilities: ['sword'],
  passives: [], isAlive: true, hasMovedThisTurn: false, hasActedThisTurn: false,
  cooldowns: {}, statusEffects: [],
}) as UnitInstance;
const burn = [{ slug: 'burning', turnsRemaining: 2, stacks: 1, sourceUnitInstanceId: 'h1' }] as never;

describe('brain honours Undying when predicting its own burn tick', () => {
  it('round 1: last uncommitted Fable unit is burning Undying — turn is accepted', () => {
    const units = [...fableUnits(), human('h1', 2), human('h2', 3), human('h3', 4), human('h4', 5)];
    const f0 = units[0];
    expect(f0.passives).toContain('undying');
    f0.currentHealth = 5; f0.statusEffects = burn;
    const order = ['f1', 'f2', 'f3', 'h1', 'h2', 'h3', 'h4'];
    const initiative = { order, slot: 0, round1FirstPlayerId: P1, activeUnitId: null, isRound1: true } as InitiativeState;
    const state = { board: { width: 8, height: 8 }, units, turnNumber: 8, roundNumber: 1,
      activePlayerId: FABLE, phase: 'action', initiative } as MatchState;
    const actions = brain.selectActions(state, FABLE, abilityMap);
    expect(actions.some((a) => a.type !== 'END_TURN')).toBe(true);
    const r = processTurn(state, actions, FABLE, P1, FABLE, abilityMap);
    const after = r.updatedState.units.find((u) => u.instanceId === 'f0')!;
    expect(after.isAlive).toBe(true);
  });

  it('round 2+: burning Undying unit acts instead of forfeiting', () => {
    const units = [...fableUnits(), human('h1', 2), human('h2', 3), human('h3', 4), human('h4', 5)];
    units[0].currentHealth = 5; units[0].statusEffects = burn;
    units[4].position = { x: 2, y: 5 };   // h1 adjacent: an obvious attack exists
    const order = ['f0', 'h1', 'f1', 'h2', 'f2', 'h3', 'f3', 'h4'];
    const initiative = { order, slot: 0, round1FirstPlayerId: P1, activeUnitId: 'f0', isRound1: false } as InitiativeState;
    const state = { board: { width: 8, height: 8 }, units, turnNumber: 9, roundNumber: 2,
      activePlayerId: FABLE, phase: 'action', initiative } as MatchState;
    const actions = brain.selectActions(state, FABLE, abilityMap);
    expect(actions.some((a) => a.type !== 'END_TURN')).toBe(true);
    expect(() => processTurn(state, actions, FABLE, P1, FABLE, abilityMap)).not.toThrow();
  });
});
