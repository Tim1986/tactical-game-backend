import type { PuzzleDefinition } from '../types.js';
/**
 * Puzzle #7 — "Three Hands of the Warlock" (CAMOUFLAGE — the loadout is the
 * puzzle, and only one of three specials solves it).
 *
 * The second puzzle ever to use `specialChoices`, and the first since puzzle-901. The
 * Warlock offers Fear, Shadow Grasp and Essence Drain, and the player commits
 * before a piece moves. Only Shadow Grasp wins — it is the one that PULLS
 * (ABL-13), dragging the Sorcerer two tiles into the Barbarian's reach. Fear
 * roots without moving anything; Essence Drain is the biggest number and does
 * nothing about the distance.
 *
 * Why this matters beyond one puzzle (two-poles doc): a unit carrying ONE
 * special telegraphs the solution — "the Warlock has Grasp, so this is the pull
 * puzzle." Every puzzle from puzzle-902 to #29 reads that way. Burying the answer among
 * two live decoys puts the deduction back on the intro screen where the player
 * has to weigh three tools against a board.
 *
 * The trap survives even after the right pick, which is what stops this being a
 * pure loadout quiz: Demon Blast is the Warlock's BASIC and hits for 11, more
 * than Grasp's 9, so the greedy player who chose correctly still throws the
 * bigger number, leaves the Sorcerer at range, and strands the Barbarian.
 *
 * Slack: 9 + 13 against 20 (Grasp + the Barbarian's Axe). Vocabulary 2 (a pull drags toward the caster; enemies
 * out of reach cannot be attacked). Tier-0 fate. 2v1, per trap #9.
 */
export declare const PUZZLE_007: PuzzleDefinition;
//# sourceMappingURL=puzzle-007.d.ts.map