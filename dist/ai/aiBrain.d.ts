/**
 * aiBrain.ts (v7) — AI decision-making for Edenmar, updated for:
 *  - 8x8 CROSS BOARD: all board loops use BOARD_SIZE (see geometry.ts —
 *    BOARD_WIDTH=10 was a pre-existing engine bug, now fixed; this brain
 *    always used the correct 8x8 board and never needed BOARD_WIDTH/HEIGHT).
 *  - CUSTOMIZATION: chosen stat passives are baked into instance stats by
 *    matchService (transparent here); 'immovable' behavioral passive zeroes
 *    push/pull value; specials resolved by isSpecial (order-agnostic).
 *  - NEW EFFECTS/STATUSES: pull + remove_status scoring; burning / weakened
 *    / exposed / shielded scoring (active only when those slugs appear —
 *    forward-compatible with the new special roster).
 *  - ENGINE ALIGNMENT: round-1 commitment rejects frozen units PRE-tick
 *    (presence-based again, per current turnProcessor); LOS matches the
 *    engine (currently NOT enforced — see geometry.LOS_ENFORCED).
 *
 * PERFECT-INFORMATION NOTE: this brain reads actual enemy ability slugs from
 * state (fine for sims — symmetric — and for PvE). Hidden-special inference
 * for a "fair" opponent model is future work.
 *
 *
 * Exports:
 *   - AIBrain          (interface — matches the sim harness spec)
 *   - OptimalBrain     (full heuristic AI targeting optimal play)
 *   - BaselineBrain    (dumb "walk up and hit things" AI for sim baselines)
 *   - planBestTurn     (exposed so the sim/PvE layer can reuse or inspect plans)
 *   - WEIGHTS          (all tuning constants in one place)
 *
 * Design principles:
 *   - Everything is derived from the passed-in MatchState + AbilityDefinition
 *     map at runtime. No stats are hardcoded — balance changes flow through
 *     automatically (Kill Shot threshold, freeze duration, damage values, AC).
 *   - The brain works in expected values (hit chance = P(roll+5 >= AC)); the
 *     engine still does the actual dice rolls when it applies the actions.
 *   - One full turn is planned per selectActions() call and returned as an
 *     ordered TurnAction[] ending in END_TURN.
 *
 * Turn plans considered (exhaustive over move tiles, targets, AOE centers,
 * line directions):
 *   1. Do nothing (END_TURN)
 *   2. Move only
 *   3. Act from current tile, then optionally retreat (hit-and-run)
 *   4. Move, then act
 *   5. Move + Charge (double move) when no ability use is worth it
 */
import { MatchState, UnitInstance, TurnAction, AbilityDefinition } from './types';
export interface AIBrain {
    selectActions(state: MatchState, myPlayerId: string, abilityMap: Map<string, AbilityDefinition>): TurnAction[];
}
export declare const WEIGHTS: {
    /** Per ready special delayed by a modify_cooldown effect (ABL-16). */
    cooldownDenial: number;
    /** Value per point of expected damage dealt to an enemy. */
    damage: number;
    /** Penalty multiplier per point of expected damage dealt to an ally (friendly fire). */
    allyDamage: number;
    /** Penalty multiplier per point of expected self-damage. */
    selfDamage: number;
    /** Value per point of effective healing on an ally. */
    heal: number;
    /** Extra heal value multiplier when the ally is below 40% HP. */
    healUrgency: number;
    /** Base value of killing an enemy unit outright. */
    killBase: number;
    /** Additional kill value per point of the target's expected damage per turn. */
    killThreatFactor: number;
    /** Penalty for an ability that would kill one of our own units. */
    allyDeathPenalty: number;
    /** Fraction of max HP below which an ally counts as dangerously wounded. */
    allyNearDeathThreshold: number;
    /** Fraction of allyDeathPenalty applied when a hit would leave an ally near death. */
    allyNearDeathFactor: number;
    /** Flat value of landing a stun (movement + action denial baseline). */
    stunFlat: number;
    /** Stun value per (duration x target's expected damage per turn). */
    stunThreatFactor: number;
    /** Bonus for stunning a unit that acts within the next 2 initiative slots. */
    initiativeSoonBonus: number;
    /** Root value factor vs melee targets (denies their whole turn if nobody is adjacent). */
    /**
     * Root turn-denial: value per (denied turn x target's expected damage per
     * turn). Denied turns = root duration where the target can't reach any of
     * our units from its post-push position, PLUS the travel turns it needs to
     * re-close the pushed gap afterward. This is what makes Fear correctly
     * beat a basic attack against an adjacent melee threat: push 3 + root
     * denies ~2 full turns of that unit's damage output.
     */
    rootTurnDenialFactor: number;
    /** Flat root value per turn vs ranged targets (mobility denial only). */
    rootRangedFlat: number;
    /** Push value per tile displaced, vs a melee target. */
    pushMeleePerTile: number;
    /** Push value per tile displaced, vs a ranged target. */
    pushRangedPerTile: number;
    /** Penalty for landing a hostile status effect on an ally. */
    statusOnAllyPenalty: number;
    /** Value multiplier for re-applying a status the target already has (duration extension only). */
    redundantStatusFactor: number;
    /**
     * Weight on danger from enemies beyond the single most dangerous one.
     * Only one unit acts per initiative slot, so real per-turn risk is one
     * attacker's damage — but standing in reach of many enemies is still worse
     * than one, since consecutive slots can pile on. 0 = pure per-turn model.
     */
    dangerSecondary: number;
    /**
     * Cornered-unit fallback threshold: if our last living unit can't reduce
     * expected incoming danger by at least this much anywhere it can move,
     * there is no meaningful escape — ignore danger and fight on action value.
     */
    corneredDangerSpread: number;
    /**
     * Root exploitation: bonus fraction of the best qualifying melee ally's
     * per-turn threat, when that ally can reach the rooted target. Rooting a
     * unit our fighter can pounce on is worth far more than rooting one in an
     * empty corner.
     */
    rootExploitFactor: number;
    /**
     * Opportunity cost of spending a once-per-game special. A special must beat
     * the best basic-attack option by at least this margin to be chosen.
     */
    specialReserve: number;
    /** Round at which the special reserve starts fading (see specialReserveFor). */
    reserveDecayStartRound: number;
    /** Round at which the special reserve reaches 0. */
    reserveDecayEndRound: number;
    /**
     * THREAT-HOLDING: minimum enemies an AOE special must hit to be worth
     * spending — while more than one enemy is still alive. A held Firestorm
     * zones the whole enemy team (they must spread out or eat a multi-hit);
     * spent on one target it's just an overpriced basic attack. When only one
     * enemy remains there is nothing left to save it for, so the gate lifts.
     */
    aoeSpecialMinEnemies: number;
    /**
     * THREAT-HOLDING (defensive side): penalty factor on positions that stand
     * clustered with an ally while an enemy holds an unspent damaging AOE
     * special that could plausibly reach. This is what makes the enemy's held
     * Firestorm actually cost us tempo — we spread out, or we knowingly pay.
     */
    aoeClusterAvoidance: number;
    /** How much the brain cares about standing in enemy threat range. */
    danger: number;
    /**
     * FIRST-STRIKE MODEL (v8): extra danger multiplier on plans that end inside
     * enemy threat range WITHOUT attacking (a gifted first hit).
     *
     * SHIPPED AT 1.0 (DORMANT) — A/B sims (240 games/cell, new-vs-old, mirror
     * comps incl. 2rogue+2ranger, plus a turtle-proxy opponent) showed every
     * value above 1 LOSES: 3.0 dropped mirror win rate to ~33% and even
     * underperformed against the turtle. Caution at the reach boundary cedes
     * board space and tempo; the aggressor picks where to concentrate. The
     * anti-bait work is done by unsupportedDangerMult instead. Knob + round
     * decay kept for future tuning against real human data.
     */
    firstStrikeDangerMult: number;
    /** Round at which the first-strike multiplier starts fading toward 1 —
     *  someone has to blink or mirror matches stall forever. */
    firstStrikeDecayStartRound: number;
    /** Round at which the first-strike multiplier reaches 1 (base danger). */
    firstStrikeDecayEndRound: number;
    /**
     * COORDINATED ADVANCE (v8): danger multiplier when NO living ally is within
     * supportRadius of the evaluated tile. A lone unit inside enemy threat
     * range is the overextension a waiting player collapses on ("let the AI
     * come to you piecemeal" — the Gloomhaven bait). With a teammate in
     * support range the same tile is a front line, at base danger.
     *
     * TUNING (A/B sims): us=2.0 + supportRadius 6 beats a turtle-proxy 66-88%
     * across comps with NO regression vs the old aggressive brain (~50%
     * mirrors). Radius 4 was too tight for melee trains (fighter engaging with
     * backline 5-6 behind is supported in practice — allies arrive next turn)
     * and cost 14 points in the physical mirror.
     */
    unsupportedDangerMult: number;
    /** Manhattan radius within which an ally counts as supporting a tile (legacy
     *  fallback, used when supportProjection is 0). */
    supportRadius: number;
    /**
     * PROJECTION-BASED SUPPORT (v9): 1 = an ally supports a tile only if it
     * could attack an enemy ADJACENT to that tile next turn (its move + basic
     * range + 1). 0 = legacy flat supportRadius.
     *
     * Motivation (exploit battery, SpongeBaitBot): with the flat radius, a
     * lone fighter round-1 charging into the enemy corner counted a cleric six
     * tiles behind as "support" — a move-3 melee ally at distance 6 cannot
     * project any force there next turn, and the corner wall collapsed on the
     * charger piecemeal (48% bot wins on the melee mirror). Projection makes
     * melee support tighter (5) and ranged support LONGER (9-10) than the old
     * radius — support now means "can actually help", not "is near-ish".
     */
    supportProjection: number;
    /** Danger multiplier when the incoming expected damage could kill us. */
    dangerLethalMult: number;
    /**
     * CAMPAIGN PRESS (2026-08-31, owner repro in e8): the horde must come.
     *
     * The caution stack above (danger x unsupportedDangerMult) was tuned in
     * ARENA 4v4 mirrors, where both sides want to win and somebody eventually
     * blinks. A campaign enemy team is outnumbered by design (2-3 units vs a
     * 4-stack phalanx), so near the player's stack the danger term dwarfs the
     * 1.5/tile approach pull and the equilibrium is to hover just outside
     * threat range forever. Against a player who hangs back, enemies arrived
     * piecemeal over ~5 rounds (measured: e2 spread 5.0, 9.5 hover-turns/game
     * vs a turtle) — "only one of them came, the other two are hanging back...
     * making the fight much easier" (owner, e8).
     *
     * So on the NON-party side of a campaign, patience expires: danger decays
     * toward pressDangerFloor between pressStartRound and pressEndRound,
     * counted from ROOM ENTRY (a fresh room deserves fresh caution). The
     * fiction agrees — the horde is the attacker; the player is the one
     * defending a barricade. Arena, PvP and the player's own sim side are
     * untouched, so the exploit-bot suite still guards the arena tuning.
     */
    pressStartRound: number;
    pressEndRound: number;
    pressDangerFloor: number;
    /** Pull toward closing the gap to attackable targets (per tile of gap). */
    approach: number;
    /** Lean toward approaching low-HP enemies (per point of target HP). */
    approachHpBias: number;
    /** Per-step pull toward the escort's goal — leads the NPC without crowding
     *  it, since the escort's own doctrine does the walking.
     *  MEASURED: 1.2/3.5 gives OBJ +1.7pts; the softer 0.6/2.0 variant was
     *  tried to cure a ranged-party regression on e10 and came out WORSE
     *  overall (+1.3) and less consistent. Do not re-soften without new data. */
    escortLead: number;
    /** Manhattan distance from the escort beyond which the party is failing to
     *  shield it. Matches supportRadius: past this, help arrives too late. */
    escortShieldRadius: number;
    /** Penalty per step beyond escortShieldRadius. Losing the charge loses the
     *  encounter outright, so drifting off it is expensive. */
    escortShield: number;
    /** Urgency multiplier on objective approach when the loss clock is close.
     *  1 = no deadline pressure; ramps to this at the deadline. */
    objectiveUrgencyMax: number;
    /** Flat cost of NOT being on your door once the crossing is open. The room
     *  bleeds 1 HP per unit per turn while the party dawdles (DOOR1), so standing
     *  around is never free and the brain has to feel that. */
    doorAttritionTax: number;
    /** Bonus for chipping an enemy into an ally's execute (Kill Shot) threshold. */
    killShotSetup: number;
    /** Value of burning an enemy's shielded status with a cheap attack. */
    shieldBurn: number;
    /** Penalty for friendly-fire AOE consuming an ally's shield. */
    shieldWastePenalty: number;
    /** Floor value of applying shielded to an ally. */
    shieldBaseValue: number;
    /** Bonus when the shielded ally sits inside the enemy execute window. */
    shieldExecuteDenial: number;
    /** Discount on burning's total dot (target may die/heal before it ticks). */
    burningFactor: number;
    /** Base value of exposing a target (focus mark). */
    exposedBase: number;
    /** Value per tile an enemy is dragged toward us. */
    pullPerTile: number;
    /** Fraction of our reachable melee threat credited to a hostile pull. */
    pullExploitFactor: number;
    /** Fraction of removed danger credited to Rescue-style ally pulls. */
    rescueDangerFactor: number;
    /** Tiny tax per move action so the AI doesn't shuffle pointlessly on ties. */
    moveTax: number;
    /** Assumed AC when estimating a unit's generic threat output. */
    referenceAC: number;
    /**
     * ENDGAME (round 11+): ending a turn farther (Manhattan) from the nearest
     * enemy than it started costs the unit 1 HP (engine drain rule). The real
     * cost is 1, but the penalty is slightly higher because the drain is
     * deterministic while most danger the brain weighs against it is
     * probabilistic — a certain loss should outweigh an equal expected loss.
     */
    endgameDrainPenalty: number;
};
/** Long-run hit rate for a blockable ability. Complement of missChanceOf. */
export declare function hitChance(armorClass: number): number;
/** Patch 1.0.04: the freeze/immobilize status slug is 'frozen' everywhere. */
export declare function isFrozen(u: UnitInstance): boolean;
export declare function isRooted(u: UnitInstance): boolean;
/**
 * END-OF-TURN TICK SEMANTICS: the engine applies only burning DoT at the start
 * of a unit's turn and decrements status durations at the END of that turn, so
 * a debuff is in force for every turn it is present (turnsRemaining >= 1). A
 * rooted/weakened unit with any remaining duration is blocked/affected on its
 * next turn. (Was `>= 2` under the old tick-first engine, which expired a
 * 1-turn debuff before it could bite.)
 */
export declare function willBlockOwnAction(u: UnitInstance, slug: string): boolean;
/**
 * True if this unit's own start-of-turn status tick will kill it. The engine
 * ticks the acting unit's statuses BEFORE processing its actions (burning:
 * 5 dmg/stack), so a doomed unit's queued actions would all throw
 * "Unit is dead" — it must submit bare END_TURN (round 2+) and cannot be
 * chosen for a round-1 commitment.
 */
export declare function willDieToOwnTick(u: UnitInstance): boolean;
/**
 * The REAL execute window for one effect against one target.
 *
 * ⚠ THIS MUST MIRROR abilityExecutor's threshold exactly. An execute may carry
 * a flat cutoff, a PERCENT-OF-MAX cutoff, or both, and the engine takes the
 * higher. The brain used to read only the flat field, which meant that in
 * campaign — where `applyCampaignAbilityTuning` gives assassinate a 25%-of-max
 * window — the brain believed it could only execute below 22 HP while the
 * engine was happy to execute a 320 HP boss below 80. The brain therefore
 * neither cashed the window in nor chipped toward it, and assassinate measured
 * as the WORST special in every boss cell while actually being one of the most
 * dangerous. Found because the owner said the numbers were not plausible.
 */
export declare function executeWindow(eff: {
    healthThreshold?: number;
    healthThresholdPercent?: number;
}, target: UnitInstance): number;
export interface KillWindow {
    flat: number;
    percent: number;
}
/** Resolve a KillWindow against a specific target, engine-identically. */
export declare const killWindowFor: (w: KillWindow, target: UnitInstance) => number;
export interface TurnPlan {
    score: number;
    actions: TurnAction[];
}
/** A 'follow' ally's maximum step per turn (A5). Stated to the player verbatim. */
export declare const FOLLOW_STEP = 2;
export declare function planBestTurn(state: MatchState, unit: UnitInstance, myPlayerId: string, map: Map<string, AbilityDefinition>, mustAct?: boolean): TurnPlan;
/**
 * Defensive normalization for DB-seeded ability definitions. Effect JSON
 * coming out of Postgres sometimes carries snake_case keys
 * (health_threshold, status_slug, duration_turns) — if healthThreshold
 * arrives undefined, execute abilities like assassinate mis-score silently.
 * Apply this once wherever the ability map is built. Camel-cased input
 * passes through untouched.
 */
export declare function normalizeAbilityDefinitions(defs: AbilityDefinition[]): AbilityDefinition[];
/** Map-level convenience wrapper for normalizeAbilityDefinitions. */
export declare function normalizeAbilityMap(map: Map<string, AbilityDefinition>): Map<string, AbilityDefinition>;
/**
 * Human-readable dump of everything the brain considered for one unit:
 * statuses (with tick-aware blocking), reserve, every positive-scoring
 * ability candidate from the current tile AND from the best move tile, and
 * the chosen plan. Purpose: when a special "never fires" in sims (V4 Bug 1),
 * run this on a saved state and read exactly where it drops out.
 *
 *   console.log(explainTurn(state, unitId, playerId, abilityMap));
 */
export declare function explainTurn(state: MatchState, unitInstanceId: string, myPlayerId: string, abilityMap: Map<string, AbilityDefinition>): string;
export declare class OptimalBrain implements AIBrain {
    selectActions(state: MatchState, myPlayerId: string, abilityMap: Map<string, AbilityDefinition>): TurnAction[];
}
/**
 * CasualBrain — "pretty basic gameplay", the easy tier's yardstick.
 *
 * WHY A THIRD BRAIN. The sims had two speeds: OptimalBrain (plays every game
 * near-perfectly) and BaselineBrain (walks at the nearest enemy and swings). The
 * gap between them measures whether an encounter rewards skill — but it is far
 * too wide to answer the question the EASY tier actually asks, which is "does a
 * player who understands their kit but is not reading the board still get
 * through?". BaselineBrain never casts a special or heals anybody, so it is a
 * loose lower bound on a person, and the easy-tier numbers it produced could not
 * be acted on (see SKILL2 in UNLITBEACON_BALANCE_NOTES.md).
 *
 * WHAT IT MODELS. Someone who knows what their buttons do and reads the unit in
 * front of them, and nothing further:
 *
 *   DOES   use its special the moment it is off cooldown and something is in
 *          range; heal a visibly hurt ally; take an obvious kill when one is
 *          available; otherwise hit whatever is closest to dying.
 *   DOES NOT  avoid hazards, dodge AoE and line attacks, retreat when hurt,
 *          kite, focus fire as a team, play the objective, or think about
 *          where it wants to be standing next turn.
 *
 * That second list is deliberately exactly the "complex tactics" the owner has
 * said easy must not require (2026-08-31). So an easy tier this brain clears is
 * an easy tier that delivers its promise, and one it fails names the specific
 * tactic being demanded.
 *
 * ⚠ IT WALKS INTO HAZARDS AND STANDS IN LINE ATTACKS ON PURPOSE. That is not an
 * omission to be fixed later — it is the modelled behaviour. e4's Flame Jet
 * (16 unblockable, line, range 4) punishing a careless approach is the thing
 * being measured; a brain that sidestepped it would report the trap as absent.
 *
 * ⚠ NOT A PREDICTION OF A PERSON. Like every brain here it is a fixed policy,
 * so it has no bad days and never panics. Read it as a floor with a known shape,
 * and anchor it against a real sloppy run before trusting an absolute number.
 */
export declare class CasualBrain implements AIBrain {
    selectActions(state: MatchState, myPlayerId: string, abilityMap: Map<string, AbilityDefinition>): TurnAction[];
}
export declare class BaselineBrain implements AIBrain {
    selectActions(state: MatchState, myPlayerId: string, abilityMap: Map<string, AbilityDefinition>): TurnAction[];
    private resolveUnit;
}
//# sourceMappingURL=aiBrain.d.ts.map