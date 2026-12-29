import type { PuzzleDefinition } from '../types.js';
/**
 * Puzzle #26 — "One Goes Wide" (v2 texture: THE FATE QUEUE — the first puzzle
 * in the rotation where a MISS is the thing you play around).
 *
 * Owner question, 2026-08-31: "seems like a lot of puzzles are assuming all
 * hits land. Have we done any where some hits are gonna miss, and you need to
 * work around that?" Answer at the time: no. Every puzzle from #16 on ships
 * `rollScript: []` (deterministic hit); only the deregistered arithmetic
 * batch-puzzle-901 pair ever scripted a miss, and there the miss was a subtraction to
 * perform, not a thing to play around.
 *
 * THE DEVICE. `rollScript` is a FIFO QUEUE consumed by the whole board — one
 * entry per blockable roll, in the order the rolls happen (types.ts). A
 * scripted miss is therefore not attached to an attack, it is attached to a
 * POSITION IN TIME, and the player chooses who walks into it. The miss is a
 * resource, and it has to be spent on a blow that does not matter.
 *
 * THE TRAP. The Sentinel is on 10 and the Wizard's Ice Blast is 10 — the kill
 * is on the board from turn one. The Barbarian can reach the Sentinel too:
 * three steps to (4,5) puts Ground Slam's ring over it for 9. That is the
 * greedy play and it is the losing one, because Ground Slam is UNBLOCKABLE —
 * it rolls no die, so it does not spend the wide roll. The Sentinel drops to 1,
 * the Wizard's blast goes wide on the fate, and it survives on one health.
 *
 * THE ANSWER. Walk AWAY from the Sentinel and hit the Husk: a plain swing at a
 * 52-health bystander accomplishes nothing except rolling the die that was
 * always going to miss. The Ice Blast then lands for exactly 10.
 *
 * Cost channel (trap #15): invisible to a solver scoring damage dealt to the
 * goal. The correct first move deals ZERO to the target — the proven shape —
 * while the greedy alternative deals a visible NINE. This is the fourth proven
 * cost channel (own unit dies #5 · target leaves reach #33 · tempo #16/#47 ·
 * path stays shut #41) and the first that spends a DIE.
 *
 * ⚠ WHY GROUND SLAM AND NOT WHIRLWIND. Both reach the Husk, but Whirlwind is
 * BLOCKABLE: it would roll, eat the miss, and hand the player four extra
 * winning first moves (measured — the solver went from 1 distinct idea to 5,
 * against a bar of 2). The unblockable special is what makes the greedy line
 * genuinely unable to pay the fate.
 *
 * ⚠ FAIRNESS. The script is disclosed in full on the intro and the in-match
 * banner, per types.ts: "Never hide the script — fairness depends on it." A
 * puzzle whose trick is a miss the player could not have known about is a
 * cheat, not a puzzle.
 *
 * Both player turns resolve before either enemy slot, so no enemy roll can jump
 * the queue and eat the miss the player is planning around. That ordering is
 * load-bearing.
 *
 * Solver (2026-08-31): 1 distinct idea · goal-greedy FAILS · depth 1 ·
 * near-miss 1 (the Sentinel survives on one health — the close-call hook) ·
 * random 1.0%. PASS.
 *
 * Vocabulary 2 (a scripted miss; unblockable does not roll). Tier-1 fate —
 * the first in the rotation. 2v2, per trap #9.
 */
export declare const PUZZLE_026: PuzzleDefinition;
//# sourceMappingURL=puzzle-026.d.ts.map