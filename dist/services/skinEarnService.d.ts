/**
 * Online skin earning (mobile DECISIONS_FOR_REVIEW.md MODEL-9; owner 12-21: "Skins are all either
 * earned by playing online matches or with the unlock").
 *
 * RULE (draft, owner to confirm):
 *  - Only finished ONLINE matches against another person count: ranked queue, friend challenge or
 *    invite. Never AI (is_pve), puzzles or campaigns (those never reach this table).
 *  - Win, lose or draw all count: a match played is a match played.
 *  - A forfeit or timeout before turn 3 does not count (for either player).
 *  - Against the same opponent, at most 2 matches count per UTC day (stops two friends farming).
 *  - Each counted match gives +1 to EVERY class that was on your team.
 *  - Every MATCHES_PER_SKIN (3) points on a class earns that class's next skin. The app decides
 *    which skin is "next" (it knows which art exists); the server only counts.
 * The rule is applied on read, so changing it re-scores history without touching data.
 */
import type { PoolClient } from 'pg';
export declare const MATCHES_PER_SKIN = 3;
export declare const MIN_TURNS_FOR_FORFEIT = 3;
export declare const SAME_OPPONENT_DAILY_CAP = 2;
export interface CreditRow {
    match_id: string;
    opponent_id: string;
    class_slugs: string[];
    turn_count: number;
    ended_by: 'play' | 'forfeit';
    won: boolean;
    finished_at: string | Date;
}
export interface ClassProgress {
    counted: number;
    earned: number;
    nextIn: number;
}
export interface SkinEarning {
    matchesPerSkin: number;
    countedMatches: number;
    perClass: Record<string, ClassProgress>;
}
/** Pure: apply the MODEL-9 rule to a player's credit rows (any order). */
export declare function computeSkinEarning(rows: readonly CreditRow[]): SkinEarning;
export declare function getSkinEarning(userId: string): Promise<SkinEarning>;
/**
 * Called from finalizeMatch inside its transaction, after the match row is completed. Writes one
 * row per human player of an ONLINE match. The caller wraps it in a savepoint: a failure here must
 * never undo a finished match.
 */
export declare function recordOnlineMatchCredits(client: Pick<PoolClient, 'query'>, m: {
    id: string;
    is_pve: boolean;
    player_one_id: string;
    player_two_id: string;
}, comps: {
    p1: string[];
    p2: string[];
}, winnerId: string | null, turnCount: number, endedBy: 'play' | 'forfeit'): Promise<number>;
//# sourceMappingURL=skinEarnService.d.ts.map