import type { PuzzleDefinition } from '../types.js';
/**
 * Puzzle #34 — "Waste the Arrow" (THREE TURNS: the SHIELD channel — a new one).
 *
 * A shield negates the first damaging hit that lands — the whole hit, damage and
 * any effect it carries, even an unblockable one — and then breaks (DGE-5). So
 * against a shielded enemy the biggest thing you own is the WORST thing to lead
 * with: it is spent in full on a hit that deals nothing.
 *
 * The Wardbearer is on 15 and shielded. Fifteen is exactly one Longshot, and the
 * Longshot only exists once. The plain arrow deals eleven and could never finish
 * her — which is precisely what makes it the right thing to throw away.
 *
 * Arrow into the ward (nothing), the Axeman puts the Cur down, Longshot into the
 * Wardbearer for fifteen. Both enemies dead on the last turn.
 *
 * Cost channel (trap #15 / #22 / #24) — but the cost is NOT a smaller number
 * this time, it is a wasted TURN. Turn one deals literally zero damage, which is
 * the least attractive play on the board and the only winning one.
 *
 * ⚠ THE TRAP IS A FREE KILL AT MAXIMUM RANGE. The Cur sits eight tiles out —
 * Longshot's exact reach, and two tiles past the plain arrow's — so goal-greedy
 * opens by Longshotting the Cur, which is a real kill for real damage and scores
 * higher than anything else on the board (trap #24: under `eliminate_all` a kill
 * is worth a hundred points of damage). It also spends the only thing that can
 * ever get through the ward. The Axeman's thirteen is then eaten by the shield
 * and the last arrow lands for eleven: the Wardbearer ends the puzzle on FOUR.
 *
 * ⚠ THE ORDER OF THE TWO WASTED HITS MATTERS AND IS THE WHOLE PUZZLE. Feed the
 * ward the Longshot instead of the arrow and the arithmetic inverts — 13 into
 * the Cur, 11 left for a 15-health target. Only the cheap hit is affordable as
 * a sacrifice.
 *
 * ⚠ 15 = one Longshot, 13 = one Axe, both exact. There is no slack anywhere and
 * that is deliberate: the shield already gives the player a free unit of tempo
 * to spend, so the numbers underneath it have to be tight or the sacrifice
 * stops costing anything.
 *
 * ⚠ THE ARCHER IS ROOTED so the row cannot be re-solved by walking, and both
 * enemies are ROOTED so the geometry the two ranges depend on cannot drift.
 *
 * Vocabulary 2 (a shield eats one whole hit; a shot you only get once).
 * Tier-0 fate.
 */
export declare const PUZZLE_034: PuzzleDefinition;
//# sourceMappingURL=puzzle-034.d.ts.map