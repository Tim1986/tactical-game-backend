/** Stars awarded for a first-attempt solve. Mirrors the client's scoring. */
export declare const MAX_STARS = 5;
/** A solve is always worth at least this much, however long it took. */
export declare const MIN_STARS = 1;
/** Stars a solve on `attempt` (1-based) is worth. Must match the client. */
export declare function starsForAttempt(attempt: number): number;
/** One puzzle's record as the client holds it. */
export interface PuzzleSolveInput {
    puzzleId: string;
    attempts: number;
    stars?: number | null;
    solvedOnAttempt?: number | null;
    solvedAt?: string | null;
    /** US-Eastern 'YYYY-MM-DD' days (legacy UTC keys are normalised) on which this puzzle was solved as that day's
     *  featured daily. A SET, because the rotation repeats — see migration
     *  0024. Days are unioned in, never removed. */
    dailyDates?: string[] | null;
}
export interface PuzzleSolveRecord {
    puzzleId: string;
    attempts: number;
    stars: number | null;
    solvedOnAttempt: number | null;
    solvedAt: string | null;
    dailyDates: string[];
}
export interface PuzzleStats {
    /** Puzzles attempted at least once — Wordle's "Played". */
    played: number;
    /** Puzzles solved. */
    won: number;
    /** 0-100, rounded. 0 when nothing has been played (never NaN). */
    winPercent: number;
    currentStreak: number;
    maxStreak: number;
    /** Lifetime stars earned, and the most that was available for those solves. */
    starsEarned: number;
    starsPossible: number;
    /**
     * Solves bucketed by the attempt that cracked them: index 0 = first attempt
     * (5 stars) … index 4 = fifth-or-later attempt (1 star). This is the Wordle
     * guess-distribution histogram, and the reason `solved_on_attempt` exists.
     */
    distribution: number[];
}
export declare function getPuzzleSolves(userId: string): Promise<PuzzleSolveRecord[]>;
/** Eastern day keys for `puzzleId`: legacy UTC keys mapped back, anything
 *  that cannot be a daily solve of that puzzle dropped, deduped and sorted. */
export declare function normalizeDays(puzzleId: string, days: string[]): string[];
/**
 * Server-side checks on a client record (audit 2026-12-04 #5). Returns the
 * sanitised record, or a reason string if the record is rejected outright.
 *  - stars must equal starsForAttempt(solvedOnAttempt);
 *  - a day counts only on a solved record, only if it is a real date, only if
 *    the puzzle was that Eastern day's daily, and never in the future
 *    (today Eastern is the latest; the solve's own day also bounds it).
 */
export declare function validateSolveInput(rec: PuzzleSolveInput, now?: Date): PuzzleSolveInput | string;
/**
 * Merge one client record into the server's row. See THE MERGE RULE above.
 *
 * `solved_on_attempt` is chosen by the SAME comparison that picks `stars`, so
 * the pair can never disagree — the display reads "solved in N attempts" beside
 * the star row and those two must describe the same run.
 */
type Q = (text: string, params?: unknown[]) => Promise<unknown>;
export declare function upsertOne(q: Q, userId: string, rec: PuzzleSolveInput): Promise<void>;
/**
 * Push a batch of client records and return the merged server state.
 * Idempotent: re-syncing the same batch changes nothing.
 */
export declare function syncPuzzleSolves(userId: string, records: PuzzleSolveInput[]): Promise<{
    solves: PuzzleSolveRecord[];
    stats: PuzzleStats;
}>;
/**
 * Wordle-style stats, derived entirely from the rows.
 *
 * Streaks count consecutive US-Eastern days (the daily's flip day) on which that day's FEATURED daily was
 * solved. `currentStreak` anchors on today if today is solved, otherwise on
 * yesterday — a streak stays alive until a full day is actually missed, so
 * opening the app before solving today does not show a scary 0.
 */
export declare function computeStats(solves: PuzzleSolveRecord[], now?: Date): PuzzleStats;
export declare function getPuzzleStats(userId: string): Promise<PuzzleStats>;
export {};
//# sourceMappingURL=puzzleStatsService.d.ts.map