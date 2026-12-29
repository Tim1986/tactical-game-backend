/**
 * simPlacement.ts — the placement a competent player would actually pick.
 *
 * WHY THIS EXISTS. `buildEncounterState`'s default placement is slot-order:
 * party slot i takes tile i. That default is not neutral, it is INVERTED —
 * in every Unlit Beacon encounter tiles 0-1 are the BACK rank and 2-3 the
 * FRONT, while party order runs hero -> companions. So the default marches
 * the hero to the back and shoves whatever was picked fourth (often the
 * caster) into the enemy's face.
 *
 * Live play fixed this with player agency (the placement picker). The SIM had
 * no such fix and kept fighting from the inverted default, which made every
 * campaign number a floor rather than an estimate — and a floor set by a
 * mistake no player would make twice. e2 read "medium-to-hard" against the
 * default and "very easy" once the owner placed by hand (2026-08-31): a full
 * difficulty band of measurement error, entirely from opening squares.
 *
 * ⚠ THIS IS A SIM-ONLY HEURISTIC. It is deliberately NOT wired into
 * `buildEncounterState`'s default, because changing that would silently
 * re-place units for live play and take the choice away from the player. The
 * sims pass it explicitly; the app passes what the player picked.
 *
 * ⚠ IT MODELS A COMPETENT OPENING, NOT AN OPTIMAL ONE. Melee forward, ranged
 * back is the first thing any player does and the last thing the default did.
 * It is not a search — it does not consider terrain, hazards, objective tiles,
 * or which enemy is the threat. Sim numbers produced with it are still a
 * floor relative to a thoughtful human; they are simply no longer a floor set
 * by an obvious blunder.
 */
import type { BoardPosition } from '../types/matchState.js';
/** Reach of a unit's basic attack: 1 for melee, 4-6 for the ranged classes.
 *  Read off the FIRST ability, which is the at-will attack for every class;
 *  specials are excluded on purpose (a Barbarian's Whirlwind is range 0 and a
 *  Cleric's Heal is range 2, neither of which says where the unit stands). */
export declare function basicReach(slug: string): number;
/**
 * `placementOrder` putting melee on the tiles nearest the enemy and ranged on
 * the tiles furthest from it.
 *
 * Returns a permutation of the SAME tile indices the default would have used
 * (`0..n-1`), so the party's footprint on the board is unchanged and only the
 * assignment within it moves. That keeps a re-run comparable to the runs
 * before it in every respect except the one being fixed.
 */
export declare function frontlineOrder(partySlugs: string[], playerPlacement: readonly BoardPosition[], enemyPlacement?: readonly BoardPosition[]): number[];
//# sourceMappingURL=simPlacement.d.ts.map