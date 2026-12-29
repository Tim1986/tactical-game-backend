import { MatchState, UnitInstance, GameEvent, BoardPosition } from '../types/matchState.js';
import { AbilityDefinition } from '../types/index.js';
export interface ExecutionContext {
    state: MatchState;
    caster: UnitInstance;
    targetPosition: BoardPosition;
    ability: AbilityDefinition;
    events: GameEvent[];
    pushDestination?: BoardPosition;
}
/** Flat damage reduction applied to a 'weakened' caster's outgoing damage/lifesteal effects. */
/** Flat reduction to EVERY outgoing damage/lifesteal effect from a 'weakened'
 * caster. Exported so the AI brain scores weaken with the SAME number and the
 * same per-effect granularity (no drift). */
export declare const WEAKENED_DAMAGE_REDUCTION = 4;
/** Per-attack dodge chance: 5% per AC point above 6, capped at 1.0. */
export declare function missChanceOf(ac: number): number;
/** Flat damage-over-time dealt per stack of 'burning', once per stack per tick.
 * Exported so the AI brain scores burn with the SAME number (no drift). */
export declare const BURNING_DAMAGE_PER_STACK = 7;
/**
 * CAMPAIGN-ONLY (ENCOUNTER_SPEC A2): apply hazard effects to a unit that just
 * ENDED a move, displacement, or leap on a hazard tile. Environment damage —
 * no shield interaction, no Stalwart resist (Burning is never resisted), no
 * caster attribution beyond the log line. No terrain = no-op (arena).
 */
export declare function applyEntryHazard(state: MatchState, unit: UnitInstance, events: GameEvent[]): void;
export declare function executeAbility(ctx: ExecutionContext): void;
export declare function resolveTargets(ctx: ExecutionContext): UnitInstance[];
/** Per-class Thorns override, same pattern as OPPORTUNIST/VENGEFUL_BONUS_BY_CLASS.
 *  Thorns is shared by Fighter, Barbarian and Ranger, so a GLOBAL bump would
 *  hand most of its value to Barbarian (11 of the 15 thorns builds in the
 *  contain2 top-100 are Barbarian, vs 1 Fighter). Per-class keeps a Fighter
 *  buff on the Fighter. The harness patches this via a preset's `thornsByClass`.
 *
 *  ⚠ THIS MAP IS KEYED ON definitionSlug, WHICH CAMPAIGN ENEMIES SHARE WITH THE
 *  PLAYER CLASS THEY ARE BUILT ON. A campaign enemy is constructed from
 *  DEFAULT_UNITS[baseClass] and inherits that class's slug, so the Sealed Deep
 *  zombie (baseClass 'fighter', passive 'thorns') silently picked up the
 *  2026-08-23 Fighter buff and started returning 5 instead of 3 — a 67% buff to
 *  an enemy nobody had tuned, which bricked melee parties in every encounter it
 *  appears in. Enemies now carry an explicit `thornsDamage`, checked FIRST, so
 *  arena tuning of a player class can never again leak into campaign content.
 *  (The same chassis-sharing applies to OPPORTUNIST/VENGEFUL_BONUS_BY_CLASS —
 *  ghouls run the rogue chassis, skeleton berserkers the barbarian. Those
 *  predate this and are left as-is deliberately; if either class is ever
 *  retuned, check the campaign enemies built on it.) */
export declare const THORNS_DAMAGE_BY_CLASS: Record<string, number>;
/**
 * Per-class Opportunist override, mirroring the per-class Undying HP tax
 * (undyingWith). A class slug present here uses its value instead of the base
 * OPPORTUNIST_BONUS. SHIPPED: Ranger +5 (v1.0.81); every other class gets the
 * base +4. The balance harness patches this at runtime (via a preset's
 * `oppBonus`) — a bare grid run RESETS it to empty, so re-seed shipped values
 * into any future baseline preset for comparability.
 */
export declare const OPPORTUNIST_BONUS_BY_CLASS: Record<string, number>;
/** Per-class Vengeful override, same pattern as OPPORTUNIST_BONUS_BY_CLASS.
 *  SHIPPED: Barbarian +4 (v1.0.81); every other class gets the base +3. The
 *  harness patches this via a preset's `vengBonus` (bare runs reset to empty). */
export declare const VENGEFUL_BONUS_BY_CLASS: Record<string, number>;
/** Deep Gift (campaign E0, L7/L8): flat bonus per damage effect while the
 *  caster carries the 'gift_damage' flag. Multi-hit abilities are paid per
 *  effect (Twin Strike 8+8 -> 9+9) — deliberate, mirrors opportunist. PROVISIONAL
 *  value; E0.4's gift harness may revise it. */
export declare const GIFT_DAMAGE_BONUS = 2;
/** Displacement immunity. Merged Stalwart (2026-08-13) absorbed the old Anchor,
 *  so push/pull is now resisted by the 'stalwart' flag; 'immovable' is kept for
 *  any legacy Anchor flag still in play (test fixtures, un-migrated data). */
export declare function isImmovable(u: UnitInstance): boolean;
/**
 * SINGLE damage sink: subtracts health and resolves death — including the
 * Undying passive (first lethal hit each match leaves the unit at 1 HP; the
 * flag is consumed). EVERY source of damage (abilities, thorns, burning,
 * endgame drain) must route through here or Undying silently won't apply.
 * Death/undying events are pushed AFTER the caller's own damage event via
 * emitAfter, preserving the DAMAGE_DEALT → UNIT_DIED order the client
 * replay depends on.
 */
export declare function takeDamage(unit: UnitInstance, damage: number, events: GameEvent[], sourceUnitInstanceId?: string, emitAfter?: (actualDamage: number) => void): number;
/**
 * The flat bonus added to EACH damage effect of `unit`'s basic attack, counting
 * only the modifiers that are already certain before the attack is declared.
 *
 * ⚠ FOR DISPLAY. The inspect panel showed the ability's raw value, so a unit
 * carrying the Deep Gift of Fangs and a Veteran rung read "12" and then dealt
 * 15, and the player could not know what an attack was worth before spending it
 * (owner 2026-08-31: "I need to know how much damage I do before I attack").
 * Exported so the panel cannot grow a second copy of the damage rules — the
 * seam this file keeps getting bitten by.
 *
 * ⚠ CERTAIN MODIFIERS ONLY. Opportunist (needs a target), Vengeful (needs the
 * caster below half) and Channeler (needs an unspent move) are all conditional
 * and are deliberately excluded: a number promised before the attack must be
 * one the attack will actually deliver.
 */
export declare function certainBasicDamageBonus(unit: UnitInstance, abilitySlug: string): number;
/**
 * The HP at or below which an execute effect (Kill Shot) actually kills, for
 * THIS target. Returns undefined for a non-execute effect.
 *
 * [Gate 1] The threshold takes a percentage FLOOR when one is set (campaign
 * L6+), so it does not shrink relative to scaled HP pools.
 *
 * ⚠ EXPORTED because three places must agree on this number, or the player is
 * lied to (owner 2026-08-28: Kill Shot offered a full-health enemy as a legal
 * target and then consumed the once-per-battle special doing nothing):
 *   1. applyDamage below — what actually happens.
 *   2. processUseAbility's validation — refuses the cast outright.
 *   3. the client's targeting tint + tap handler — never offers the target.
 * Never re-derive it; import this.
 */
export declare function executeThreshold(effect: {
    healthThreshold?: number;
    healthThresholdPercent?: number;
}, target: {
    maxHealth: number;
}): number | undefined;
/**
 * True when `ability` is an execute that CANNOT kill `target` at its current
 * health — i.e. casting it would burn the special for nothing. Abilities with
 * no execute effect are never "blocked" by this.
 */
export declare function executeWouldFail(ability: {
    effects: readonly {
        type: string;
        healthThreshold?: number;
        healthThresholdPercent?: number;
    }[];
}, target: {
    currentHealth: number;
    maxHealth: number;
}): boolean;
/**
 * Burning damage-over-time, applied at the START of the afflicted unit's own
 * turn (or when its slot is skipped, e.g. while frozen). Does NOT decrement
 * durations — that happens at end of turn (see decrementStatusDurations), so a
 * debuff that gates the unit's OWN actions (rooted, weakened) is still in force
 * while the unit acts. Applying the burn tick at start means a unit can die to
 * its burn before acting, which the caller's win check relies on.
 */
export declare function applyStartOfTurnStatusDamage(unit: UnitInstance, events: GameEvent[]): void;
/**
 * Decrement status durations and expire finished effects. Called at the END of
 * the unit's own turn, so a status applied with durationTurns:N is in force for
 * exactly N of that unit's turns before it drops off.
 */
export declare function decrementStatusDurations(unit: UnitInstance, events: GameEvent[]): void;
/** True if this unit's own start-of-turn burning tick will kill it. */
export declare function willDieToStartTick(unit: UnitInstance): boolean;
/**
 * Full tick (start-of-turn damage + duration decrement) for a unit whose turn
 * is auto-consumed without acting — i.e. a frozen unit skipped in the
 * initiative order. A skipped turn still burns and still counts against every
 * status's duration.
 */
export declare function tickUnitStatusEffects(unit: UnitInstance, events: GameEvent[]): void;
/** Tick ability cooldowns for a single unit (called at the end of that unit's initiative turn). */
export declare function tickUnitCooldowns(unit: UnitInstance): void;
/** Reset move/act flags for a single unit (called at the start of that unit's initiative turn). */
export declare function resetUnitTurnFlags(unit: UnitInstance): void;
export declare function tickStatusEffects(state: MatchState, playerId: string, events: GameEvent[]): void;
export declare function tickCooldowns(state: MatchState, playerId: string): void;
export declare function resetTurnFlags(state: MatchState, playerId: string): void;
//# sourceMappingURL=abilityExecutor.d.ts.map