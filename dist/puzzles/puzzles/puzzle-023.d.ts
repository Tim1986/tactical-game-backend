import type { PuzzleDefinition } from '../types.js';
/**
 * Puzzle #23 — "The Long Road" (THREE TURNS, and the first `eliminate_all`).
 *
 * Every puzzle before this one is `eliminate_target` in two turns, for a
 * documented reason: trap #10 — two kills consume the whole two-turn budget and
 * leave nothing for the setup move that depth >= 1 requires. Three turns is
 * what un-walls it, and Fable measured the cost honestly at 15–370s per solver
 * run, which is slow but not the "intractable" the board used to claim.
 *
 * Both of them have to die. The Acolyte is on 12 and the Ranger can drop it from
 * anywhere on the board — which is exactly the move that loses. Spend a turn on
 * it and the Warden, left alone and hurt, spends its slot putting 27 back on
 * itself (trap #1: a wounded Cleric heals ITSELF, and here that is the trap
 * rather than the hazard). Your remaining turn cannot cover the difference.
 *
 * The Warden has to go first, and it takes BOTH of your first two turns to do
 * it: 28 health against Longshot's 15 and Expose Weakness's 16. Kill it before
 * its slot ever arrives and it never heals; the Acolyte is then a formality for
 * the third turn.
 *
 * The order is the whole puzzle, and it is invisible to goal-greedy for a
 * structural reason worth noting: for `eliminate_all` the solver scores a KILL
 * at 10000 against 100 per point of damage, so taking the free kill always
 * outranks chipping the healer. That is also how a human reads a board — clear
 * the one you can actually finish — which is what makes it a fair trap rather
 * than a gotcha.
 *
 * ⚠ THE COOLDOWN IS PART OF THE BUDGET, and it is easy to forget on a 3-turn
 * board. Longshot is a SPECIAL — cooldown 99, once per match — so the Ranger's
 * third turn is a plain Arrow for 11, not another 15. The first draft put the
 * Sorcerer on 12 and the puzzle came back NOT SOLVABLE with a near-miss of
 * exactly 1: the third shot was 11 against 12. On a two-turn puzzle each unit
 * acts once and this never comes up; from three turns on, a unit acts twice and
 * its special is gone the second time.
 *
 * Slack: 15 + 16 against 28 on the Cleric, and the Arrow's 11 against 9 on the
 * Sorcerer. Vocabulary 1 (a hurt Cleric heals itself).
 * Tier-0 fate. 2v2, three turns.
 */
export declare const PUZZLE_023: PuzzleDefinition;
//# sourceMappingURL=puzzle-023.d.ts.map