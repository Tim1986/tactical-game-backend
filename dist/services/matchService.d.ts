import { MatchState, TurnAction, GameEvent, MoveAction, ChargeAction, UseAbilityAction } from '../types/matchState.js';
import { processTurn, TurnValidationError } from '../game/turnProcessor.js';
import { FABLE_PLAYER_ID, FABLE_HP_SCALE } from '../game/initialState.js';
import type { PoolClient } from 'pg';
export { FABLE_PLAYER_ID };
export declare class MatchNotFoundError extends Error {
    constructor();
}
export declare class MatchAccessError extends Error {
    constructor();
}
export declare class MatchNotActiveError extends Error {
    constructor();
}
export declare class NotYourTurnError extends Error {
    constructor();
}
export declare class SeqMismatchError extends Error {
    constructor(expected: number, got: number);
}
/** M10: a replayed seq whose action differs from the one applied, or a stale turnNumber. */
export declare class ActionConflictError extends Error {
    constructor(message: string);
}
/** M8: team id unknown, inactive, or not the caller's. Route maps to 404. */
export declare class MatchTeamNotFoundError extends Error {
    constructor();
}
/** M7: per-user cap on concurrently active online PvE matches. */
/** Nit (M9): a team references a unit definition that no longer exists. */
export declare class TeamUnitsMissingError extends MatchTeamNotFoundError {
    teamId: string;
    constructor(teamId: string);
}
export declare class PveLimitError extends Error {
    constructor();
}
/** M7: cap on concurrently active online PvE matches per user. */
export declare const MAX_ACTIVE_PVE_MATCHES = 5;
/**
 * M7: wall-clock budget for Fable's brain per request. The brain is synchronous
 * and cannot be interrupted mid-plan, so this bounds the NUMBER of planned
 * turns: once spent, any remaining consecutive Fable turns in this request are
 * plain END_TURNs. A real fix is a worker thread (owner call, see
 * DECISIONS_FOR_REVIEW). It now runs with no row lock and no pooled connection.
 */
export declare const FABLE_BRAIN_BUDGET_MS = 3000;
type Querier = Pick<PoolClient, 'query'>;
/** Stable hash of an action for ROD replay comparison (M10). Key order independent. */
export declare function actionHash(action: unknown): string;
export { TurnValidationError };
interface MatchRow {
    id: string;
    player_one_id: string;
    player_two_id: string;
    player_one_team: string;
    player_two_team: string;
    status: string;
    active_player_id: string;
    turn_number: number;
    turn_deadline: string | null;
    winner_id: string | null;
    match_state: MatchState;
    last_turn_events: unknown[];
    elo_delta_p1: number | null;
    elo_delta_p2: number | null;
    created_at: string;
    updated_at: string;
    completed_at: string | null;
    is_pve: boolean;
    is_ranked: boolean;
}
export type FableDifficulty = keyof typeof FABLE_HP_SCALE;
export declare function createPveMatch(humanPlayerId: string, humanTeamId: string, fableTeamId: string, difficulty?: FableDifficulty): Promise<{
    matchId: string;
    state: MatchState;
}>;
export declare function createMatch(playerOneId: string, playerTwoId: string, playerOneTeamId: string, playerTwoTeamId: string, turnDeadlineHours: number, isRanked?: boolean, client?: Querier): Promise<{
    matchId: string;
    state: MatchState;
}>;
export declare function getMatch(matchId: string, requestingUserId: string): Promise<MatchRow>;
export declare function getMatchWithPlayers(matchId: string, requestingUserId: string): Promise<{
    match: MatchRow;
    playerOneUsername: string;
    playerTwoUsername: string;
}>;
export declare function getUserMatches(userId: string): Promise<(MatchRow & {
    player_one_username: string;
    player_two_username: string;
})[]>;
/**
 * Per-turn events for every turn AFTER `sinceTurn` — the combat-log gap filler.
 *
 * A returning client hands over the last turn number its persisted log covers
 * and gets back everything it missed, in order. Turns recorded before
 * migration 0025 return events: [] (they were never stored); the client shows
 * those turns as headers with no detail, which is the honest rendering.
 * Access is the same rule as GET /matches/:id — participants only.
 */
export declare function getTurnEventsSince(matchId: string, userId: string, sinceTurn: number): Promise<{
    turnNumber: number;
    playerId: string;
    events: unknown[];
}[]>;
export declare function submitTurn(matchId: string, submittingPlayerId: string, actions: TurnAction[]): Promise<{
    result: ReturnType<typeof processTurn>;
    match: MatchRow;
}>;
export declare function submitRodAction(matchId: string, submittingPlayerId: string, action: MoveAction | ChargeAction | UseAbilityAction, seq: number, turnNumber?: number): Promise<{
    events: GameEvent[];
    updatedState: MatchState;
    matchOver: boolean;
    winnerId: string | null;
    turnNumber: number;
    replayed?: boolean;
}>;
export declare function submitRodEndTurn(matchId: string, submittingPlayerId: string, turnNumber?: number): Promise<{
    events: GameEvent[];
    updatedState: MatchState;
    matchOver: boolean;
    winnerId: string | null;
    match: MatchRow;
    replayed?: boolean;
}>;
export declare function forfeitMatch(matchId: string, forfeitingPlayerId: string): Promise<void>;
/**
 * M2 + M3: complete one match whose turn deadline has passed. Runs under the
 * row lock and RE-CHECKS status and deadline on the locked row, so a turn
 * submitted between the enforcer's SELECT and this call wins (the match is
 * left alone). Goes through finalizeMatch, so ranked timeouts apply Elo/XP,
 * analytics and achievements exactly like a forfeit by the stalling player.
 * Returns the winner id, or null when nothing was done.
 */
export declare function timeoutMatch(matchId: string): Promise<{
    winnerId: string;
} | null>;
export declare function getTurnHistory(matchId: string, requestingUserId: string): Promise<unknown[]>;
/**
 * B1 self-heal: a PvE match left with Fable to move (process restart or a
 * failed second transaction after the human's commit) gets Fable's turn run
 * now. Skips matches this process is already planning; applyFableTurns
 * re-locks and re-checks turn_number, so a race only discards one plan.
 */
export declare function healStuckFableMatch(row: MatchRow): Promise<boolean>;
/** B1: heal every stuck PvE match (called from the deadline job). */
export declare function healStuckFableMatches(): Promise<void>;
//# sourceMappingURL=matchService.d.ts.map