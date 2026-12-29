import type { PuzzleDefinition } from '../types.js';
/**
 * Puzzle #37 — "Shut the Gate" (BLOCKED PATH, #41's channel on a new axis).
 *
 * MOV-3: enemies block movement completely. The enemy Ranger is backed into the
 * south edge with a Wisp holding the one square in front of it. Your Rogue has
 * 16 and needs 14, and cannot get there: the two remaining squares beside the
 * Ranger are five steps around the Wisp against four movement. The Sorcerer's
 * Flame Blast can reach the Ranger for 10 — four short — or kill the Wisp, which
 * scores nothing and opens the road.
 *
 * Runs north-south where #41 ran east-west, and swaps who holds the door: there
 * the opener was a Ranger's basic Arrow, here a Sorcerer's Flame Blast, with the
 * Wisp tuned to 9 so exactly one shot opens it (Ignite's 5 does not).
 *
 * Ignite is the Sorcerer's special ON PURPOSE. Flame Jet would put 16 on the
 * Ranger and simply win, which is the whole reason the loadout is not free
 * choice here — see trap #14 on enumerating a trapped action's alternatives.
 *
 * Slack: 16 against 14. Vocabulary 1. Tier-0 fate. 2v2.
 */
export declare const PUZZLE_037: PuzzleDefinition;
//# sourceMappingURL=puzzle-037.d.ts.map