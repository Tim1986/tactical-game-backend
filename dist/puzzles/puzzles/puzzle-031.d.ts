import type { PuzzleDefinition } from '../types.js';
/**
 * Puzzle #31 — "Both Hands" (BLOCKED PATH with TWO doors — only one is real).
 *
 * The escalation of #41/#37: the enemy Warlock is walled by two bodies, and the
 * shot only opens one of them. Killing the wrong one leaves the Rogue exactly as
 * stranded as killing neither — the Brute's square is four steps from the Rogue,
 * the Acolyte's is six, and the Rogue has four.
 *
 * So the puzzle adds a DISCRIMINATION on top of the blocked-path idea: not "spend
 * the shot on a door instead of the target", but "work out which of two doors is
 * the one you can actually walk through". Distance, not damage, decides it — and
 * the Acolyte is the softer, more tempting target of the two.
 *
 * Slack: 16 against 13. Vocabulary 1. Tier-0 fate. 2v3.
 */
export declare const PUZZLE_031: PuzzleDefinition;
//# sourceMappingURL=puzzle-031.d.ts.map