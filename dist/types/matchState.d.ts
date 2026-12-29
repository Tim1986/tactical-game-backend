import { UUID } from './index.js';
export interface BoardPosition {
    x: number;
    y: number;
}
export declare const BOARD_WIDTH = 8;
export declare const BOARD_HEIGHT = 8;
export interface ActiveStatusEffect {
    slug: string;
    turnsRemaining: number;
    stacks: number;
    sourceUnitInstanceId: UUID;
}
export interface UnitInstance {
    instanceId: UUID;
    definitionSlug: string;
    ownerPlayerId: UUID;
    position: BoardPosition;
    currentHealth: number;
    maxHealth: number;
    armorClass: number;
    movementRange: number;
    abilities: string[];
    passives: string[];
    passiveSlug?: string;
    isAlive: boolean;
    hasMovedThisTurn: boolean;
    hasActedThisTurn: boolean;
    cooldowns: Record<string, number>;
    statusEffects: ActiveStatusEffect[];
    /** CAMPAIGN-ONLY (E0): extra uses remaining for an ability BEYOND the
     *  current one. While extraCharges[slug] > 0, using the ability decrements
     *  this instead of writing its cooldown, so `cooldowns[slug] > 0` stays the
     *  single availability gate everywhere (UI, brain, validation). The L10
     *  "second charge" perk sets {specialSlug: 1} on party units — two uses,
     *  back to back if the player likes, then gated exactly like arena's single
     *  use. Arena builds never set this. */
    extraCharges?: Record<string, number>;
    /** Thorns retaliation damage for THIS unit, overriding the class default.
     *  Campaign enemies set it explicitly — see THORNS_DAMAGE_BY_CLASS. */
    thornsDamage?: number;
    /** When set, this unit's damaging ability effects deal this FRACTION of the
     *  TARGET's max health (min 1) instead of the effect's flat value. Campaign
     *  enemies only — see CampaignEnemy.damagePercentOfTargetMax. */
    damagePercentOfTargetMax?: number;
    /** CAMPAIGN-ONLY (ENCOUNTER_SPEC A2). 'phasing' moves through blocked tiles
     *  (never ends on them). Arena builds never set this. */
    moveFlags?: string[];
    /** CAMPAIGN-ONLY (A4): a surprised spawn skips its first initiative slot
     *  (one-shot; advanceSlot clears it). Arena builds never set this. */
    skipFirstSlot?: boolean;
    /** CAMPAIGN-ONLY (A5): enemy brain bias — hunt the escort ('ally') or the
     *  main character ('main'). Arena builds never set this. */
    aiHints?: {
        priorityTarget?: 'ally' | 'main';
    };
    /** CAMPAIGN-ONLY (A6): art routing — render with this art set (e.g.
     *  'skeleton') instead of the chassis class art; clients fall back to the
     *  chassis when the key has no assets. Arena builds never set this. */
    artKey?: string;
    /** COSMETIC ONLY (Phase B): the skin set this unit's OWNER chose, copied from
     *  their team at match creation so the other player can render it. Like
     *  artKey it is pure art routing — the server never reads it, and a client
     *  that does not recognise the value falls back to the default set. */
    skinSetNum?: number;
    /** [Gate 1] CAMPAIGN_GROWTH's damage rung: added to EACH damage effect of
     *  this unit's BASIC attack only. Campaign-only and per-class (see
     *  campaigns/runtime.ts CAMPAIGN_GROWTH); absent in arena and below L6, so
     *  the anchor holds by construction. Paired with basicAbilitySlug so the
     *  executor can tell a basic from a special without re-deriving it. */
    basicDamageBonus?: number;
    /** The slug of this unit's basic attack, for basicDamageBonus. */
    basicAbilitySlug?: string;
}
/** CAMPAIGN-ONLY (A5): runtime doctrine of one AI ally. Route progress lives
 *  here (the engine advances routeIndex when the ally reaches its waypoint). */
export type AllyBehaviorState = {
    mode: 'follow';
} | {
    mode: 'hold';
} | {
    mode: 'route';
    waypoints: BoardPosition[];
    routeIndex: number;
};
/** CAMPAIGN-ONLY (A4): a wave that has not spawned yet. Units are FULLY BUILT
 *  at encounter build time (stable ids; names already in EncounterBuild's
 *  unitNames) and live here until their trigger fires. */
export interface PendingWave {
    units: UnitInstance[];
    placement: BoardPosition[];
    /** Mirrors campaigns/types.ts WaveTrigger — keep the two in step.
     *  'rounds_after_entry' is measured from EncounterProgressState
     *  .roomEnteredRound, which is why that field exists. */
    trigger: {
        on: 'room_cleared';
    } | {
        on: 'round';
        round: number;
    } | {
        on: 'rounds_after_entry';
        rounds: number;
    } | {
        on: 'door';
        tile: BoardPosition;
    };
    surprise?: boolean;
}
/** CAMPAIGN-ONLY (A4): a room not yet entered. */
export interface PendingRoom {
    terrain?: TerrainState;
    units: UnitInstance[];
    placement: BoardPosition[];
    waves: PendingWave[];
    exitDoors: BoardPosition[];
    doorMode: 'on_clear' | 'always';
    entryTiles: BoardPosition[];
    surprise?: boolean;
}
/** CAMPAIGN-ONLY (A4): the encounter's remaining content. While waves or rooms
 *  remain, board-clear does NOT end the match (kill-all and the mercy rule are
 *  suppressed). Absent in every arena match. */
export interface EncounterProgressState {
    /** Unspawned waves of the CURRENT room. */
    waves: PendingWave[];
    /** Rooms not yet entered, in order. */
    rooms: PendingRoom[];
    /** Current room's exit doors (empty in the final room). */
    exitDoors: BoardPosition[];
    doorMode: 'on_clear' | 'always';
    /** Party instance ids in party order (entry placement + initiative weave). */
    partyIds: UUID[];
    /** [PLACE1] The opening the player chose, carried so that EVERY room of a
     *  multi-room encounter uses it. Without it the party re-entered in party
     *  order at each door, which silently discarded the choice and put the
     *  hero wherever entryTiles[0] happened to be (owner repro 2026-08-31, e8:
     *  "now my Barbarian is in the back"). Undefined = identity, the historical
     *  behaviour. */
    placementOrder?: number[];
    roomIndex: number;
    /** state.roundNumber when the CURRENT room was entered (0 for room 1).
     *  Exists so a wave can be scheduled relative to entering a room rather
     *  than at an absolute round — see WaveTrigger 'rounds_after_entry'. A
     *  later room is reached at an unpredictable absolute round, so an absolute
     *  trigger for one either fires the instant the party walks in or never. */
    roomEnteredRound: number;
}
/**
 * CAMPAIGN-ONLY resolved objective (ENCOUNTER_SPEC A3). Built by
 * buildEncounterState from the authored ObjectiveSpec with every reference
 * resolved to instance ids. Arena states never carry this — checkWinCondition
 * falls back to classic kill-all when absent (the arena-untouched invariant).
 */
export type ResolvedWinCondition = {
    kind: 'all_enemies_dead';
}
/** All listed enemy instances dead (boss + adds resolved from enemyKeys). */
 | {
    kind: 'units_dead';
    unitIds: string[];
}
/** Survive: satisfied once round `round` has COMPLETED (roundNumber > round). */
 | {
    kind: 'round_reached';
    round: number;
} | {
    kind: 'units_at_tiles';
    scope: 'any' | 'main' | 'all';
    tiles: BoardPosition[];
    simultaneous?: boolean;
}
/** [A5] An escort instance standing on one of the tiles. */
 | {
    kind: 'ally_at_tiles';
    unitIds: string[];
    tiles: BoardPosition[];
};
export type ResolvedLossCondition = 
/** [A5] Any listed escort instance dead. */
{
    kind: 'ally_dead';
    unitIds: string[];
}
/** Deadline: round `round` completed without a win = loss. */
 | {
    kind: 'round_reached';
    round: number;
} | {
    kind: 'main_dead';
};
export interface ObjectiveState {
    /** The party's (human's) player id and the opposing side's. */
    partyId: UUID;
    enemyId: UUID;
    /** The main character's instance id (scope 'main' conditions). */
    mainId: UUID;
    /** [A5] Ally instance ids: party-owned but NOT party members — excluded
     *  from the implicit party-wipe check (a lone surviving VIP is not a
     *  fighting force), referenced by ally_* conditions and enemy aiHints. */
    allyIds?: UUID[];
    /** Player-facing objective line for the banner. */
    text: string;
    /** ANY satisfied → party wins. */
    win: ResolvedWinCondition[];
    /** ANY satisfied → party loses. Party wipe is always an implicit loss. */
    loss: ResolvedLossCondition[];
}
/**
 * CAMPAIGN-ONLY static terrain (ENCOUNTER_SPEC A2). Arena states never carry
 * this field — every consumer treats `undefined` as "no terrain" and behaves
 * exactly as before (the arena-untouched invariant).
 */
export interface TerrainState {
    /** Impassable, sight-blocking tiles (walls/pillars). */
    blocked?: BoardPosition[];
    /** Tiles that apply an effect to a unit ENDING a move/displacement on them. */
    hazards?: {
        pos: BoardPosition;
        type: 'fire';
    }[];
}
export type MatchPhase = 'action';
export interface InitiativeState {
    /** instanceIds in commitment order; grows 0→8 during round 1, then fixed */
    order: UUID[];
    /** 0-7 current slot index (only meaningful in round 2+) */
    slot: number;
    /** randomly chosen player who commits first in round 1 */
    round1FirstPlayerId: UUID;
    /** which unit must act this turn (null in round 1 — player's choice) */
    activeUnitId: UUID | null;
    /** true while order.length < 8 */
    isRound1: boolean;
}
export interface MatchState {
    board: {
        width: number;
        height: number;
    };
    units: UnitInstance[];
    turnNumber: number;
    /** Full initiative cycles completed (increments each time the order wraps). Charge is unavailable after round 10. */
    roundNumber: number;
    activePlayerId: UUID;
    phase: MatchPhase;
    initiative: InitiativeState;
    /** CAMPAIGN-ONLY board terrain — absent in every arena match (see TerrainState). */
    terrain?: TerrainState;
    /** CAMPAIGN-ONLY objective — absent in every arena match (see ObjectiveState). */
    objective?: ObjectiveState;
    /** CAMPAIGN-ONLY waves/rooms progress — absent in every arena match (A4). */
    encounterProgress?: EncounterProgressState;
    /** CAMPAIGN-ONLY ally doctrines by instance id — absent in arena (A5). */
    allies?: Record<UUID, AllyBehaviorState>;
    /** CAMPAIGN-ONLY battle-goal facts — absent in every arena match (A7). */
    goalStats?: GoalStatsState;
    /**
     * Puzzle-only: pre-scripted outcomes for blockable dodge rolls, consumed in
     * order (one entry per roll attempt; multi-hit attacks consume one entry per
     * hit). When the script is exhausted, further rolls HIT deterministically —
     * authors script misses explicitly. Absent in normal matches (random rolls).
     * The script is disclosed to the player as "fate" text on the puzzle intro.
     */
    rollScript?: Array<'hit' | 'miss'>;
    /**
     * True when `rollScript` was AUTHORED (a puzzle's disclosed fate) rather than
     * captured from real randomness. The offline client also fills rollScript —
     * with the rolls it already rolled and showed the player — and that is a
     * REPLAY, whose outcomes did come from chance and must still count toward
     * `luck`. Without this flag the two cases are indistinguishable, and offline
     * matches would have reported a luck score of zero for the human while still
     * counting Fable's rolls.
     */
    rollScriptAuthored?: boolean;
    /** Index of the next rollScript entry to consume. */
    rollIndex?: number;
    /**
     * When present, every dodge roll (random OR scripted) appends its result here
     * in order. The offline client sets this to `[]` before a dry-run so it can
     * capture exactly what the engine rolled and replay it at End Turn. Never set
     * server-side, so it has no effect on online play.
     */
    rollLog?: Array<'hit' | 'miss'>;
    /**
     * LUCK, per player id, in units of EXPECTED HITS. Display-only: nothing in
     * the engine reads it, and it never influences a roll — this is a record of
     * variance, not a correction for it.
     *
     * Each dodge roll contributes `actual - expected` to the ATTACKER's owner and
     * the negative of that to the target's owner, where expected is the roll's own
     * hit probability. A 5%-chance hit is worth +0.95; a 95%-chance hit is worth
     * +0.05. Summed over a match the number reads directly: "+2.4" means that
     * player landed 2.4 more hits than the odds gave them.
     *
     * ⚠ AUTHORED SCRIPTS ARE EXCLUDED (rollScriptAuthored). A puzzle publishes
     * every outcome up front, so there is no variance to attribute. A REPLAYED
     * script is not the same thing — see rollScriptAuthored.
     */
    luck?: Record<string, number>;
    /** How many rolls `luck` was accumulated over. Shown beside the score so the
     *  player can weigh it: +1.5 across four rolls is a wild game, +1.5 across
     *  eighty is noise. Display-only, like `luck` itself. */
    luckRolls?: number;
    /**
     * Roll-on-demand (online): mid-turn scaffolding that must survive between the
     * separate HTTP calls that resolve one action at a time. Set by `beginTurn`,
     * read by `applyAction`/`endTurn`, CLEARED by `endTurn`. The single-shot
     * `processTurn` sets and clears it within one call, so it never appears in
     * that path's output (offline/puzzles/legacy never persist it). Absent means
     * "no turn in progress".
     */
    turnContext?: {
        /** unit committed to act this turn */
        actingUnitId: UUID;
        /** its position at the start of the turn (for the round-11+ drain check) */
        startPos: BoardPosition;
        /** round-1 bare-END_TURN forced commit: skips start/end-of-turn ticks */
        forcedCommit: boolean;
        /** CAMPAIGN (A4): every tile the acting unit has OCCUPIED this turn, in
         *  order (starts with startPos). Door-triggered waves are matched against
         *  this trail at END of turn rather than mid-turn — see the note in
         *  turnProcessor's action site. Without the trail a unit could step on an
         *  ambush tile and charge away before the door fired, never springing it. */
        visited?: BoardPosition[];
        /** last applied action sequence number (ROD3 idempotency); -1 before any action */
        seq: number;
        /**
         * Every event emitted by this turn's beginTurn/applyAction calls, in order.
         * Accumulated by the ROD service layer so end-turn can persist the FULL
         * turn's events to last_turn_events — without this, the opponent's poll
         * sees only the end-turn residue (ticks, TURN_ENDED) and their combat log
         * and replay silently drop the turn's moves/abilities/pushes/statuses.
         * Dies with the turnContext when endTurn clears it.
         */
        events?: GameEvent[];
    };
}
export interface MoveAction {
    type: 'MOVE';
    unitInstanceId: UUID;
    destination: BoardPosition;
}
export interface UseAbilityAction {
    type: 'USE_ABILITY';
    unitInstanceId: UUID;
    abilitySlug: string;
    target: BoardPosition;
    pushDestination?: BoardPosition;
}
export interface ChargeAction {
    type: 'CHARGE';
    unitInstanceId: UUID;
    destination: BoardPosition;
}
export interface EndTurnAction {
    type: 'END_TURN';
}
export type TurnAction = MoveAction | UseAbilityAction | ChargeAction | EndTurnAction;
export interface TurnResult {
    success: boolean;
    updatedState: MatchState;
    events: GameEvent[];
    matchOver: boolean;
    winnerId: UUID | null;
}
export type GameEventType = 'UNIT_MOVED' | 'ABILITY_USED' | 'DAMAGE_DEALT' | 'HEALING_DONE' | 'STATUS_APPLIED' | 'STATUS_REMOVED' | 'STATUS_TICK' | 'UNIT_DIED' | 'UNIT_PUSHED' | 'UNIT_PULLED' | 'PUSH_RESISTED' | 'ATTACK_MISSED' | 'DODGED' | 'SHIELD_ABSORBED' | 'TURN_ENDED' | 'TURN_SKIPPED' | 'MATCH_OVER' | 'ENDGAME_STARTED' | 'ENDGAME_DRAIN' | 'UNDYING_TRIGGERED' | 'STATUS_RESISTED'
/** CAMPAIGN-ONLY (A4): a wave/room enemy entered the board / a room began. */
 | 'UNIT_SPAWNED' | 'ROOM_ENTERED';
/** CAMPAIGN-ONLY (A7): running facts battle goals are judged on. Created by
 *  buildEncounterState when the encounter has goals; arena never carries it. */
export interface GoalStatsState {
    mainTookDamage: boolean;
    partyDeaths: number;
    /** Killer of the most recently slain ENEMY unit (killing_blow_by_main). */
    lastEnemyKillerId?: string;
}
export interface GameEvent {
    type: GameEventType;
    sourceUnitInstanceId?: UUID;
    targetUnitInstanceId?: UUID;
    value?: number;
    position?: BoardPosition;
    statusSlug?: string;
    winnerId?: UUID;
    message?: string;
    abilitySlug?: string;
    /** Damage attribution for a DAMAGE_DEALT event: the base hit plus each
     *  passive/status modifier that changed it, so the combat log can explain a
     *  number the player would otherwise find inexplicable (e.g. Opportunist's
     *  +4 vs a status-afflicted target). Only present when a modifier applied. */
    damageParts?: {
        label: string;
        amount: number;
    }[];
}
//# sourceMappingURL=matchState.d.ts.map