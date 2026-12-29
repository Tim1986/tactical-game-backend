import type { PuzzleDefinition } from '../types.js';
/**
 * Puzzle #14 — "Hold Your Fire" (FATE QUEUE, second facet: the HIT is the
 * resource, and a FREE ENEMY TURN spends it).
 *
 * #26 hands the player a wide roll to throw away. This inverts it: exactly ONE
 * blow lands all fight, it is the first one thrown, and the queue does not care
 * whose it is — including the enemy's.
 *
 * The Wizard shoots first and Ice Blast is the biggest number on the board: 10
 * into a 13-health Reaver, and it LANDS. That is the trap. Take the free ten,
 * the Reaver sits on 3, and every remaining blow in the fight goes wide.
 *
 * Passing is not the answer either, and this is the part that makes the puzzle:
 * the Reaver acts BETWEEN the player's two units. Give it a turn and it swings,
 * that swing is the first blow of the fight, and it eats the one landing roll.
 * So the Wizard must spend its turn taking the Reaver's TURN away — Freeze
 * deals no damage, rolls no die, and skips the slot (TRN-6). The Barbarian's 13
 * is then the first blow struck, against exactly 13.
 *
 * ⚠ FREEZE HERE DENIES A DIE, NOT A TURN. That is the new idea. #16/#47/#29 all
 * freeze to stop a heal or a kill; this one freezes to stop the enemy CONSUMING
 * A FATE the player needs. Same button, different currency.
 *
 * Cost channel (trap #15): the correct move deals ZERO while a visible TEN is
 * on the table — and the ten is not even wasted, it genuinely lands. Goal-greedy
 * banks real damage and loses anyway, which is a cleaner trap than #26's (where
 * greedy's shot was simply thrown away).
 *
 * ⚠ THE REAVER IS A BARBARIAN, NOT A SHIELD FIGHTER. Every option it has must
 * ROLL: with Shield Bash (unblockable) it could take its free turn without
 * touching the queue, and passing became a second answer — measured, the solver
 * reported "pass" as a winning first move. Both of a Barbarian's attacks are
 * blockable, so giving it a turn always costs a die.
 *
 * ⚠ THE PLAYER BARBARIAN CARRIES WHIRLWIND, NOT GROUND SLAM, for the mirror of
 * that reason: Ground Slam is unblockable, so greedy could shoot for 10 and slam
 * the last 3 off without ever paying the fate.
 *
 * ⚠ THE WIZARD IS ROOTED so the "walk somewhere and shoot from there" family
 * cannot fan out into dozens of winning ideas (TRN-4 — the trap that killed
 * three earlier candidates).
 *
 * ⚠ EXHAUSTED SCRIPT = HIT (types.ts), so the trailing misses are not
 * decoration: the script must cover every roll the board can produce.
 *
 * Solver (2026-08-31): 1 distinct idea · goal-greedy FAILS · depth 1 ·
 * near-miss 3 · random 1.0%. PASS.
 *
 * Vocabulary 2 (a scripted hit; a frozen unit rolls no die). Tier-1 fate. 2v2.
 */
export declare const PUZZLE_014: PuzzleDefinition;
//# sourceMappingURL=puzzle-014.d.ts.map