import type { PuzzleDefinition } from '../types.js';
/**
 * Puzzle #40 — "Let It Burn" (ANSWER: ignore the free kill entirely).
 *
 * The first puzzle to use PRE-APPLIED BURNING, which the doc has called "great
 * material" since the v2 rework without a single puzzle spending it.
 *
 * STA-2: burning deals 7 at the START of the burning unit's turn, before it
 * acts — "a unit can die to its own burn before it gets to act." The enemy
 * Acolyte is on 6 and burning. It is already dead; it just does not know yet.
 *
 * Both enemies have to die and you have three turns, which is exactly enough to
 * put 42 into the Warden's 35 — but only if you spend all three on the Warden.
 * The Acolyte is the trap: a one-shot kill sitting in the open, worth 10000 to
 * any scoring function and irresistible to a human reading the board. Take it
 * and you have burned a third of your budget on a unit the fire was going to
 * finish on its own, and the Warden lives on 8.
 *
 * The winning first move is Longshot into the Warden — the enemy you CANNOT
 * kill this turn, while a free kill stands next to it.
 *
 * Why this is a fair trap rather than a gotcha: everything needed is on screen.
 * The Acolyte's health, its burning icon, and the rule that burning ticks at the
 * start of its turn are all visible before you move, and the initiative strip
 * shows its slot arriving before your third turn.
 *
 * Both search-cost rules from #23 apply: the Ranger is ROOTED (range 8, no
 * reason to move) to keep the 3-turn search tractable, and neither enemy carries
 * a freeze or a root, so nothing can delete the third turn.
 *
 * Slack: 15 + 16 + 11 = 42 against 40, and the Acolyte's 6 against a 7-point
 * tick. Note the third shot is an ARROW, not a second Longshot — specials are
 * once per match, which is #23's lesson and is now part of the budget.
 *
 * Vocabulary 1 (burning ticks at the start of its victim's turn). Tier-0 fate.
 * 2v2, three turns.
 */
export declare const PUZZLE_040: PuzzleDefinition;
//# sourceMappingURL=puzzle-040.d.ts.map