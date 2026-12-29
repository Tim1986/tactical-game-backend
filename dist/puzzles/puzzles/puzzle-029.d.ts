import type { PuzzleDefinition } from '../types.js';
/**
 * Puzzle #29 — "Field Dressing" (TEMPO, #47's channel, longer reach).
 *
 * TRN-6: a frozen unit's slot is skipped entirely. The enemy Fighter is on 12
 * with First Aid ready and acts between your two units. The Wizard's Ice Blast
 * is the biggest number on the board and hands the Fighter a turn it uses to put
 * 18 back on; Longshot then falls short.
 *
 * Differs from #47 in the shape of the finish rather than the trap: there the
 * Rogue had to walk into contact, so the Fighter's position mattered. Here the
 * Ranger is already in range from across the board, which strips the puzzle down
 * to the pure tempo question — the geometry has nothing left to say, and the only
 * thing on the table is whether you spend the first turn dealing damage or
 * denying a turn.
 *
 * Slack: 15 against 12. Vocabulary 2. Tier-0 fate. 2v1, per trap #9.
 *
 * Retune 2026-08-24: the Wizard starts at (0,4) [was (3,4)] so Freeze needs a
 * move first — random lines were stumbling into freeze-then-longshot 15% of
 * the time against the <5% bar. Line unchanged, luck removed.
 */
export declare const PUZZLE_029: PuzzleDefinition;
//# sourceMappingURL=puzzle-029.d.ts.map