/**
 * campaigns/runtime.ts — Pure campaign match construction, shared verbatim by
 * the backend sim harness (campaignSim.ts) and the mobile campaign runner
 * (via sync-engine). Whatever this builds is exactly what the player fights —
 * sims are only trustworthy because both sides call this one function.
 */
import { MatchState, UnitInstance, BoardPosition } from '../types/matchState.js';
import { UnitDefinition } from '../ai/types.js';
import { CampaignDefinition, CampaignDifficulty, CampaignEnemy } from './types.js';
/** Enemy HP multiplier per difficulty (applied to campaign enemies only). */
export declare const CAMPAIGN_HP_SCALE: Record<CampaignDifficulty, number>;
/**
 * Player-side max-HP delta relative to arena values, by campaign level.
 * L1 starts stripped down (-8), L2 recovers half, L4 reaches baseline.
 */
export declare const PLAYER_HP_DELTA: Record<number, number>;
export declare const MAX_CAMPAIGN_LEVEL = 10;
export interface GrowthRung {
    /** Added to max health (and starting health) at this level. */
    maxHp: number;
    /** Added to EACH damage effect of the unit's BASIC attack. Specials are
     *  never touched — that is what keeps the anchor's contract checkable. */
    basicDamage: number;
}
/** The growth a class has accrued by `level`. Below L6 this is always zero —
 *  the anchor. Unknown classes take the field row. */
export declare function campaignGrowthFor(classSlug: string, level: number): GrowthRung;
/** Player-facing summary for the level-up screen — BUILT from the constants
 *  above so the screen and the engine cannot drift (the DEEP_GIFTS pattern).
 *  Returns the DELTA gained on reaching `level`, or null if nothing changed. */
export declare function campaignGrowthDelta(classSlug: string, level: number): string | null;
/** L10 perk: every party special gets a second charge — usable twice per
 *  encounter, back to back if the player likes (owner call 2026-08-17: charges,
 *  NOT a recharge cooldown — a cooldown forces burning the first use early to
 *  earn the second, charges reward setup). Implemented via
 *  UnitInstance.extraCharges; replaces the old dormant cooldown-7 perk. */
export declare const hasSecondSpecialChargeAtLevel: (level: number) => boolean;
/** Deep Gifts (L7/L8): each unit picks ONE. Values PROVISIONAL — E0.4's gift
 *  harness measures them against all three representative parties, and a gift
 *  no party ever picks (or every party always picks) gets revised (movement's
 *  suspected buff is +2; armor is suspected strongest at 40% of the roster's
 *  whole AC spread). Damage is a flag consumed by abilityExecutor's giftBonus
 *  (+GIFT_DAMAGE_BONUS per damage effect); movement/armor are build-time stat
 *  deltas. ONE source of truth — sim, UI copy, and build all read this. */
export declare const GIFT_MOVEMENT_BONUS = 2;
export declare const GIFT_ARMOR_BONUS = 3;
export declare const DEEP_GIFTS: {
    readonly damage: {
        readonly name: "Gift of Fangs";
        readonly description: "+2 damage on every damaging effect.";
    };
    readonly movement: {
        readonly name: "Gift of Stride";
        readonly description: "+2 movement range.";
        readonly movementRange: 2;
    };
    readonly armor: {
        readonly name: "Gift of Stone";
        readonly description: "+3 armor class.";
        readonly armorClass: 3;
    };
};
export type DeepGiftSlug = keyof typeof DEEP_GIFTS;
export interface CampaignUnitChoice {
    passiveSlug?: string;
    specialSlug?: string;
    /** Deep Gift (L7/L8) — validated against DEEP_GIFTS at build. */
    deepGiftSlug?: DeepGiftSlug;
}
/**
 * Builds a player-party unit at a campaign level. Below L5 the unit has its
 * basic attack ONLY (the engine's buildUnitInstance always auto-assigns a
 * special, which is why campaigns need this fork). Passive applies from L3.
 */
export declare function buildCampaignPlayerInstance(def: UnitDefinition, ownerId: string, position: BoardPosition, level: number, choice?: CampaignUnitChoice): UnitInstance;
/** Builds a campaign enemy: base-class def + overrides + difficulty scaling. */
export declare function buildCampaignEnemyInstance(enemy: CampaignEnemy, ownerId: string, position: BoardPosition, difficulty: CampaignDifficulty, hpScale: number, noSpecials?: boolean): UnitInstance;
/** Interpolates {mainName} and flag conditionals {if flag}...{else}...{/if} (no nesting). */
export declare function renderStoryText(text: string, mainName: string, flags: Record<string, boolean>): string;
export interface EncounterBuild {
    state: MatchState;
    /** instanceId → display name (enemy reskin names + the player main's chosen name). */
    unitNames: Record<string, string>;
    /** Ability cooldown overrides for this match (L6 double-special), or null. */
    cooldownOverrides: Record<string, number> | null;
    /** [A6] Campaign-scoped ability definitions to merge into the match's
     *  ability map (applyCampaignAbilities), or null. Validated at build. */
    campaignAbilities: Record<string, import('../types/index.js').AbilityDefinition> | null;
    /** Tile-art palette for the board renderer (TerrainSpec.theme), if any. */
    theme?: string;
}
export declare function assertEncounterSupported(campaign: CampaignDefinition, encounterId: string): void;
/**
 * Builds the full MatchState for a campaign encounter. Placements are
 * ABSOLUTE (unlike buildInitialState, which mirrors p2 across the board).
 * The human always moves first (same deadlock rationale as local PvE).
 */
export declare function buildEncounterState(campaign: CampaignDefinition, encounterId: string, partySlugs: string[], partyChoices: (CampaignUnitChoice | undefined)[], level: number, difficulty: CampaignDifficulty, humanId: string, enemyOwnerId: string, mainName?: string, 
/** [A7] Boon keys the run has earned (grantBoon choices), applied to the party. */
boonKeys?: string[], 
/** [E2 balancing] Override the difficulty's enemy HP multiplier for THIS
 *  build only, without touching content. Exists so the calibration walk
 *  (buildBattery --scale) can probe a dozen rungs per minute instead of
 *  editing the campaign file and re-verifying contentHash per probe.
 *  Never set by live play — the mobile runner does not pass it. */
hpScaleOverride?: number, 
/** [PLACE1] Which placement tile each party slot takes: `placementOrder[i]`
 *  is the INDEX into `enc.playerPlacement` for party slot `i`. Undefined =
 *  identity (slot i -> tile i), which is exactly the historical behaviour,
 *  so every existing caller and every sim is byte-identical without it.
 *
 *  ⚠ WHY THIS EXISTS. The default is not merely arbitrary, it is INVERTED:
 *  in every Unlit Beacon encounter tiles 0-1 are the BACK rank and 2-3 the
 *  FRONT, while party order is hero -> companions. A Fighter hero therefore
 *  starts at the back and whatever was picked fourth (often the caster) is
 *  shoved to the front (owner repro 2026-08-31). The fix is player agency,
 *  not a new default — the player picks on the encounter board, seeing the
 *  enemies and terrain. */
placementOrder?: number[]): EncounterBuild;
/**
 * [Owner 12-04] The party level on ARRIVAL at `nodeId`, as the `levelup`
 * stops give it — the stops are the only source of the run level. On a
 * levelup node this is the level BEFORE that stop. Walks every path from the
 * start; if paths disagree the highest wins (the level-parity test keeps them
 * equal). Used to repair runs saved under older stop layouts. undefined for
 * an unknown node.
 */
export declare function stopLevelAtNode(campaign: CampaignDefinition, nodeId: string): number | undefined;
//# sourceMappingURL=runtime.d.ts.map