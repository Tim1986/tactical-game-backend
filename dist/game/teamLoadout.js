"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.applyLoadoutRule = applyLoadoutRule;
/**
 * Same-class loadout rule (rulebook PAS-11, flag PER_UNIT_LOADOUTS in
 * config/gameData.ts). With the flag ON every unit keeps its own special and
 * passive. With it OFF, a later unit of a class takes the first one's choice,
 * which is the pre-2026-12-02 "shared" behaviour. Pure; no I/O.
 */
const gameData_js_1 = require("../config/gameData.js");
function applyLoadoutRule(classSlugs, choices, perUnit = gameData_js_1.PER_UNIT_LOADOUTS) {
    if (perUnit)
        return choices;
    const first = new Map();
    return choices.map((c, i) => {
        const slug = classSlugs[i];
        if (!slug || !c)
            return c;
        const f = first.get(slug);
        if (!f) {
            first.set(slug, c);
            return c;
        }
        return { ...c, specialSlug: f.specialSlug, passiveSlug: f.passiveSlug };
    });
}
//# sourceMappingURL=teamLoadout.js.map