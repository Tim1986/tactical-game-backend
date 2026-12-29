"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.basicReach = basicReach;
exports.frontlineOrder = frontlineOrder;
const defaultData_js_1 = require("./defaultData.js");
/** Reach of a unit's basic attack: 1 for melee, 4-6 for the ranged classes.
 *  Read off the FIRST ability, which is the at-will attack for every class;
 *  specials are excluded on purpose (a Barbarian's Whirlwind is range 0 and a
 *  Cleric's Heal is range 2, neither of which says where the unit stands). */
function basicReach(slug) {
    const def = defaultData_js_1.DEFAULT_UNITS[slug];
    const first = def?.abilities?.[0];
    const ability = Object.values(defaultData_js_1.DEFAULT_ABILITIES).find((a) => a.slug === first);
    return ability?.range ?? 1;
}
function manhattan(a, b) {
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}
/**
 * `placementOrder` putting melee on the tiles nearest the enemy and ranged on
 * the tiles furthest from it.
 *
 * Returns a permutation of the SAME tile indices the default would have used
 * (`0..n-1`), so the party's footprint on the board is unchanged and only the
 * assignment within it moves. That keeps a re-run comparable to the runs
 * before it in every respect except the one being fixed.
 */
function frontlineOrder(partySlugs, playerPlacement, enemyPlacement = []) {
    const n = partySlugs.length;
    const tiles = playerPlacement.slice(0, n);
    if (tiles.length < n) {
        throw new Error(`frontlineOrder: ${n} party slots but only ${tiles.length} placement tiles`);
    }
    // ⚠ NO ENEMIES, NO FRONT. An encounter with nothing to fight (e8 is a pure
    // objective room) has no direction to be forward in, and inventing one —
    // "advance along +x" was the first attempt — is not a heuristic, it is a
    // guess dressed as one. Measured: it cost e8 fifty points of win rate
    // against the plain default. When the information isn't there, change
    // nothing and leave the default alone.
    if (enemyPlacement.length === 0)
        return tiles.map((_, i) => i);
    // "Forward" = close to the enemy.
    const frontness = (t) => -Math.min(...enemyPlacement.map((e) => manhattan(t, e)));
    // Most-forward tile first. Ties broken deterministically so the whole
    // function is a pure permutation of its input — a sim that re-seeds must
    // reproduce the same board.
    const byFront = tiles
        .map((t, i) => ({ i, t }))
        .sort((a, b) => frontness(b.t) - frontness(a.t) || a.t.x - b.t.x || a.t.y - b.t.y || a.i - b.i);
    // Shortest reach first — melee wants the front, artillery wants the back.
    const bySlot = partySlugs
        .map((slug, i) => ({ i, reach: basicReach(slug) }))
        .sort((a, b) => a.reach - b.reach || a.i - b.i);
    const order = new Array(n);
    bySlot.forEach((slot, k) => { order[slot.i] = byFront[k].i; });
    return order;
}
//# sourceMappingURL=simPlacement.js.map