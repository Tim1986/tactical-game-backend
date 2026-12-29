import type { PuzzleDefinition } from '../types.js';
/**
 * Puzzle #9 — "The Long Road" (THREE TURNS).
 *
 * ⚠ DELIBERATE SPACED NEAR-CLONE of #20 (re-dressing licence, recorded with
 * #25). Same bones — a free kill that costs the ground you needed — on a
 * different chassis: a sword and a bolt instead of an axe and a blast.
 *
 * The Bulwark is rooted six tiles away, which is exactly two full moves with
 * nothing spare. The Ember is on 7 and burning, two steps off that road; the
 * fire kills it on its own slot whether the Fighter walks over or not.
 *
 * A turn holds one move. Step aside to take the free kill and the second move
 * ends three tiles short of the swing.
 *
 * Cost channel (trap #15 / #22 / #24): the bait is a whole enemy, worth
 * `kills * 10000` under `eliminate_all`, against a correct opening of a Fighter
 * walking across an empty board.
 *
 * ⚠ 21 = 11 + 10 exactly, and the Fighter's special is spent so an uncastable
 * ability cannot generate cosmetic winning ideas (the #20 lesson).
 *
 * Vocabulary 2. Tier-0 fate.
 */
export declare const PUZZLE_009: PuzzleDefinition;
//# sourceMappingURL=puzzle-009.d.ts.map