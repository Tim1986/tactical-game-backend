import type { PuzzleDefinition } from '../types.js';
/**
 * Puzzle #8 — "Keep the Flame" (TEMPO — an ally heals the target).
 *
 * #22's channel with the finish moved to a line ability. The enemy Cleric acts
 * between your units and returns 27 to the Ranger, more than the Sorcerer's
 * Flame Jet can take off. Freeze the Cleric and the 16 is enough against 14.
 *
 * Geometry constraints worth copying: the Cleric is at FULL health so it values
 * its charge above itself (trap #1), and it is deliberately off the Sorcerer's
 * RANK — Flame Jet is a line ability, so the Sorcerer and the Ranger must share
 * a row for the shot to exist at all, and putting the Cleric on that row would
 * have made it collateral and changed the puzzle into something else.
 *
 * Slack: 16 against 14. Vocabulary 2. Tier-0 fate. 2v2.
 */
export declare const PUZZLE_008: PuzzleDefinition;
//# sourceMappingURL=puzzle-008.d.ts.map