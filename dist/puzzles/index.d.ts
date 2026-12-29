/**
 * puzzles/index.ts — Registry of shipped puzzles + daily rotation.
 *
 * Every puzzle here MUST pass the solver's acceptance bar before shipping:
 *   cd backend && npx tsx src/ai/puzzleSolver.ts <id>
 *
 * The 12 daily puzzles (003–014) span THREE distinct tactical lessons so the
 * rotation doesn't feel samey (owner ruling, 2026-07-27):
 *   - FOCUS-FIRE   — kill the right enemy, ignore the bait the AI grabs.
 *   - REACH        — step into range first, then fire.
 *   - PULL COMBO   — Shadow Grasp yanks a far target into your melee's reach.
 * The rotation interleaves them so consecutive days alternate archetype.
 * puzzle-901 (camouflage special-picker) is also in rotation; puzzle-902 is an
 * expert puzzle — registered/shareable but excluded from the daily rotation.
 */
import type { PuzzleDefinition } from './types.js';
/** Every registered puzzle, keyed by id. */
export declare const PUZZLES: Record<string, PuzzleDefinition>;
/**
 * Daily rotation, in order — the featured puzzle cycles by UTC-day index.
 *
 * 50 entries, RENUMBERED 1-50 on 2026-09-01: DAY N IS PUZZLE N, so this array
 * is just PUZZLE_001..PUZZLE_050 in order and the spacing solve below is baked
 * into the numbering itself. Consequence: A NEW PUZZLE CANNOT BE APPENDED. To
 * add one, re-run the solve and renumber, or accept where its number puts it.
 * Retired-but-registered puzzles live at puzzle-9NN, where NN is their original
 * authoring number (puzzle-957 is the old #57). PZ3 is CLOSED at this count;
 * more can be added later — the format is not exhausted.
 *
 * ⚠ EVERY ID APPEARS EXACTLY ONCE. The rotation is what "before it repeats"
 * MEANS, and a puzzle re-used as a spacer does not space anything: on
 * 2026-08-31 this array held 68 entries and 49 unique ids, so 18 puzzles came
 * back around day 30 instead of day 49.
 *
 * Ordered by a constraint solve, not by hand — every spacing is CYCLIC (day 50
 * wraps to day 1), which hand-ordering kept getting wrong:
 *   · no two 3-turn puzzles adjacent   (23 of 50 are 3-turn)
 *   · same ANSWER >= 5 days apart      (grasp x6, freeze x6, arrow x4 ...)
 *   · pickers >= 4 apart               (8 pickers)
 *   · fate-queue puzzles >= 3 apart    (#14 #26 #32 #38 #48 — the disclosure
 *     banner is itself a tell)
 *   · deliberate near-clones >= 10 apart (3/21, 9/20, 15/34, 25/42, 30/46,
 *     32/48)
 *
 * TWO PUZZLES WERE CUT on 2026-09-01 (now puzzle-957 and puzzle-962). Their
 * skeleton — "the unit blocking your archer's line is your own, step it aside"
 * — cannot be built under this engine: a unit may act and THEN move in the same
 * turn, so clearing the line costs nothing, and `goalScore` measures distance in
 * Chebyshev, where a one-tile diagonal sidestep does not change the range
 * either. Both measured depth 0. Do not re-author this shape without first
 * making the sidestep cost something the goal function can see. #34, #15 and
 * #11 replaced them.
 *
 * CLOSED answers (do not author more): freeze · grasp · purify.
 * Piercing is still ALWAYS a decoy and must be an ANSWER somewhere before the
 * picker returns to the ranger. Every picker keeps the #7 rule: the DEFAULT
 * loadout is the most tempting DECOY, never the answer.
 */
export declare const PUZZLE_ROTATION: PuzzleDefinition[];
/**
 * The US-Eastern calendar day of `date` as 'YYYY-MM-DD'. This is the ONE day
 * key for puzzles: the daily flips on it, and streak credit is keyed by it
 * (client and server), so a 9 PM solve credits the day whose puzzle it was.
 */
export declare function easternDateStr(date?: Date): string;
/** True for a real calendar date 'YYYY-MM-DD' (rejects 2026-02-31). */
export declare function isValidDayKey(day: string): boolean;
/** The featured puzzle for an Eastern day key 'YYYY-MM-DD'. */
export declare function dailyPuzzleForDay(day: string): PuzzleDefinition | undefined;
/** Shift a day key by whole days. */
export declare function addDays(day: string, delta: number): string;
/**
 * Map a stored streak day for `puzzleId` onto the Eastern day key, or null if
 * it cannot be a real daily solve of that puzzle.
 *
 * COMPATIBILITY (audit 2026-12-04 #1): clients before this fix credited the
 * UTC date, which is the Eastern date or the day after it (an evening solve).
 * Exactly one of {day, day-1} has `puzzleId` as its daily (rotation > 1), so
 * a legacy UTC key is recovered losslessly and an Eastern key is unchanged.
 */
export declare function normalizeDailyDay(puzzleId: string, day: string): string | null;
/**
 * The puzzle featured on a given US-Eastern calendar day. Deterministic
 * worldwide: the index is the day number in America/New_York modulo the
 * rotation length, so every player sees the same puzzle for the same Eastern
 * date and the daily flips at midnight Eastern (owner ruling 2026-09-12 —
 * the previous UTC keying flipped the puzzle at 5 PM Pacific).
 * An invalid date falls back to now rather than returning undefined.
 */
export declare function getDailyPuzzle(date?: Date): PuzzleDefinition;
//# sourceMappingURL=index.d.ts.map