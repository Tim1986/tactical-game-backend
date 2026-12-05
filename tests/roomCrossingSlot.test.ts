/**
 * Audit 2026-12-04 P1-2: a room crossing must not skip the top of the order.
 * maybeRoomTransition resets the slot to 0; processTurn used to advance from
 * there straight to slot 1, so whoever opened the order lost the turn.
 * Driven through processTurn on the REAL unlitbeacon e8.
 */
import { describe, it, expect } from 'vitest';
import { buildEncounterState } from '../src/campaigns/runtime.js';
import { unlitBeaconCampaign } from '../src/campaigns/unlitbeacon.js';
import { processTurn } from '../src/game/turnProcessor.js';
import { choicesForLevel } from '../src/ai/campaignSim.js';

const HUMAN = 'human', ENEMY = 'enemy';
const PARTY = ['fighter', 'barbarian', 'rogue', 'cleric'];

describe('room crossing starts the new room at the top of the order', () => {
  it('unlitbeacon e8: slot 0 acts (or is legitimately skipped) after the crossing', () => {
    const { state } = buildEncounterState(unlitBeaconCampaign, 'e8', PARTY, choicesForLevel(PARTY, 7), 7, 'hard', HUMAN, ENEMY);
    const ep = state.encounterProgress!;
    const party = ep.partyIds.map((id) => state.units.find((u) => u.instanceId === id)!);
    for (const u of state.units) if (u.ownerPlayerId === ENEMY) u.isAlive = false;
    party.forEach((u, i) => { u.position = { ...ep.exitDoors[Math.min(i, ep.exitDoors.length - 1)] }; });
    const mover = party[party.length - 1];
    const order = state.units.filter((u) => u.isAlive).map((u) => u.instanceId).filter((id) => id !== mover.instanceId);
    order.push(mover.instanceId);
    state.initiative = { order, slot: order.length - 1, round1FirstPlayerId: HUMAN, activeUnitId: mover.instanceId, isRound1: false } as typeof state.initiative;
    state.activePlayerId = HUMAN;
    state.roundNumber = 3;

    const r = processTurn(state, [{ type: 'END_TURN' }], HUMAN, HUMAN, ENEMY, new Map());
    const s = r.updatedState;
    expect(s.encounterProgress!.roomIndex).toBe(1);
    expect(s.roundNumber).toBe(3);
    // Every slot before the new active one must be dead or surprise/frozen-skipped.
    const skipped = new Set(r.events.filter((e) => e.type === 'TURN_SKIPPED').map((e) => e.sourceUnitInstanceId));
    for (let i = 0; i < s.initiative!.slot; i++) {
      const u = s.units.find((x) => x.instanceId === s.initiative!.order[i]);
      expect(!u || !u.isAlive || skipped.has(u.instanceId)).toBe(true);
    }
    expect(s.initiative!.activeUnitId).toBe(s.initiative!.order[s.initiative!.slot]);
  });
});
