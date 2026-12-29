import type { PuzzleDefinition } from '../types.js';
/**
 * Puzzle #19 — "The Narrow Shelf" (BLOCKED PATH, slow finisher).
 *
 * The same MOV-3 lock as #41/#37/#31, tightened by giving the job to a
 * Barbarian: three movement instead of the Rogue's four, so the box does not
 * need to be as deep. The enemy Cleric is wedged against the east edge with a
 * Wisp on the only square the Barbarian can reach; every other square that
 * would let Whirlwind touch it is four steps away against three.
 *
 * ⚠ REBUILT 2026-08-22 for the RING Whirlwind. Whirlwind used to hit only the
 * 4 cardinal tiles, so the Barbarian at (4,2) had to stand on (6,2) — the
 * Wisp's square — and the block was airtight. As an 8-tile ring it can also
 * strike from the DIAGONALS (6,1) and (6,3), both three steps from (4,2), so
 * the Wisp stopped mattering and the puzzle collapsed to goal-greedy. The
 * Barbarian therefore starts at (3,2): from there (6,2) is exactly three steps
 * and (6,1)/(6,3) are four, so the Wisp's square is once again the ONLY tile
 * that puts the Cleric inside the ring.
 *
 * The Arrow is the whole puzzle. It must be spent on the WISP (11 against 10 —
 * Pinning Shot's 7 will not do it), which opens the shelf for a 16-damage
 * Whirlwind. Spend it on the Cleric instead and the Barbarian has nowhere to
 * stand.
 *
 * Why chip damage cannot substitute: the Cleric sits at 14 of 50, under the
 * brain's 40% heal threshold, so it restores 27 the moment it gets a turn.
 * Both player units act before it (initiative below), so the kill has to land
 * as one burst on turn 1 or not at all.
 *
 * Note the Barbarian's Whirlwind is safe to use here only because nothing of
 * yours ends up adjacent to it (ABL-10: every area ability hits allies too) —
 * and "adjacent" now means all 8 tiles. The Ranger at (4,5) is three away from
 * the Barbarian's landing square, so it stays clear.
 *
 * Slack: 16 against 14, not an exact sum. Vocabulary 1. Tier-0 fate. 2v2.
 */
export declare const PUZZLE_019: PuzzleDefinition;
//# sourceMappingURL=puzzle-019.d.ts.map