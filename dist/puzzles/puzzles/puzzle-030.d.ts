import type { PuzzleDefinition } from '../types.js';
/**
 * Puzzle #30 — "Ashes Anyway" (THREE TURNS).
 *
 * ⚠ DELIBERATE SPACED NEAR-CLONE of #46, under the re-dressing licence recorded
 * with #25: one clone per skeleton, spaced by at least eight entries. Same
 * bones — a burning enemy that dies on its own slot, and a second enemy whose
 * health is exactly the player's three turns — on a different chassis: daggers
 * and a warlock instead of an axe and a wizard.
 *
 * The Ember is on 7 and burning; the fire takes exactly 7 at the start of its
 * turn, which arrives before the player's third. It is already dead.
 *
 * The Bulwark is on 43, which is Twin Strike, Eldritch Blast, and Twin Strike
 * again: 16 + 11 + 16, with nothing spare. Spend a turn killing something the
 * fire was going to kill for free and the Bulwark ends the puzzle on 16.
 *
 * Cost channel (trap #15 / #22 / #24): a free kill is worth `kills * 10000` to
 * the scorer, so `eliminate_all` is what makes the bait bite (trap #24), and
 * goal-greedy cannot refuse it.
 *
 * ⚠ ONE STACK, ONE TURN: two stacks would kill the Ember before its slot and
 * remove the temptation entirely.
 *
 * Vocabulary 2. Tier-0 fate.
 */
export declare const PUZZLE_030: PuzzleDefinition;
//# sourceMappingURL=puzzle-030.d.ts.map