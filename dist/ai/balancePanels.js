"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ARCHETYPE_SEEDS = exports.NORMIE_COMPS = exports.U = exports.PANEL_VERSION = void 0;
exports.choicesAt = choicesAt;
exports.boonsFor = boonsFor;
const buildBattery_js_1 = require("./buildBattery.js");
exports.PANEL_VERSION = 1;
const U = (slug, special, passive, gift) => ({ slug, special, passive, gift });
exports.U = U;
/** Level-gate a full build exactly as choicesForLevel gates defaults:
 *  main + first companion at L2/L4/L7, the rest at L3/L5/L8. */
function choicesAt(level, units) {
    return units.map((u, i) => {
        const early = i <= 1;
        return {
            specialSlug: level >= (early ? 2 : 3) ? u.special : undefined,
            passiveSlug: level >= (early ? 4 : 5) ? u.passive : undefined,
            deepGiftSlug: level >= (early ? 7 : 8) ? u.gift : undefined,
        };
    });
}
/** The boons this build has AT this encounter — only forks the player has
 *  already passed count. Passing a build's full boon list to an early
 *  encounter is the exact +30pt inflation bug buildBattery fixed 2026-08-21;
 *  every tool routes through here so it cannot recur. */
function boonsFor(campaign, encounterId, chosen) {
    const forks = (0, buildBattery_js_1.boonChoicesBefore)(campaign, encounterId);
    return chosen.filter((k) => forks.some((f) => f.includes(k)));
}
/** NORMIE panel — what a reasonable player who reads nothing twice builds.
 *  First-listed special+passive per class, gift = the obvious flavor pick,
 *  boons = the first-listed / most story-appealing option at each fork.
 *  Boon slots are per-campaign, so normie boons are resolved at run time:
 *  "take the FIRST option at every fork". */
exports.NORMIE_COMPS = [
    { name: 'N1 F/Rng/Cl/Wz', slugs: ['fighter', 'ranger', 'cleric', 'wizard'] },
    { name: 'N2 F/B/Rng/Cl', slugs: ['fighter', 'barbarian', 'ranger', 'cleric'] },
    { name: 'N3 F/B/Rog/Rng', slugs: ['fighter', 'barbarian', 'rogue', 'ranger'] },
    { name: 'N4 F/Cl/Wz/So', slugs: ['fighter', 'cleric', 'wizard', 'sorcerer'] },
    { name: 'N5 B/Rog/Wl/Cl', slugs: ['barbarian', 'rogue', 'warlock', 'cleric'] },
    { name: 'N6 Rng/Wz/So/Wl', slugs: ['ranger', 'wizard', 'sorcerer', 'warlock'] },
];
/** ARCHETYPE SEEDS for buildSearch — informed picks, all 8 classes covered.
 *  These are starting points; the ascent owns the final answer. */
exports.ARCHETYPE_SEEDS = [
    { name: 'ice-wall', boons: [], units: [(0, exports.U)('fighter', 'concussive', 'undying', 'armor'), (0, exports.U)('wizard', 'blizzard', 'stalwart', 'damage'), (0, exports.U)('ranger', 'pinning', 'opportunist', 'damage'), (0, exports.U)('cleric', 'heal', 'undying', 'armor')] },
    { name: 'classic+', boons: [], units: [(0, exports.U)('fighter', 'concussive', 'undying', 'armor'), (0, exports.U)('barbarian', 'whirlwind', 'thorns', 'armor'), (0, exports.U)('ranger', 'pinning', 'opportunist', 'damage'), (0, exports.U)('cleric', 'heal', 'undying', 'armor')] },
    { name: 'bruisers+', boons: [], units: [(0, exports.U)('fighter', 'concussive', 'undying', 'armor'), (0, exports.U)('fighter', 'shield_bash', 'thorns', 'armor'), (0, exports.U)('barbarian', 'whirlwind', 'thorns', 'armor'), (0, exports.U)('cleric', 'heal', 'warded', 'armor')] },
    { name: 'spellstorm', boons: [], units: [(0, exports.U)('sorcerer', 'ignite', 'undying', 'damage'), (0, exports.U)('sorcerer', 'flame_jet', 'opportunist', 'damage'), (0, exports.U)('warlock', 'drain', 'siphon', 'armor'), (0, exports.U)('cleric', 'heal', 'warded', 'armor')] },
    { name: 'grasp-spin', boons: [], units: [(0, exports.U)('warlock', 'grasp', 'stalwart', 'armor'), (0, exports.U)('barbarian', 'whirlwind', 'thorns', 'armor'), (0, exports.U)('barbarian', 'shockwave', 'thorns', 'armor'), (0, exports.U)('cleric', 'heal', 'warded', 'armor')] },
    { name: 'blade-rush', boons: [], units: [(0, exports.U)('rogue', 'expose', 'opportunist', 'damage'), (0, exports.U)('rogue', 'assassinate', 'swift', 'damage'), (0, exports.U)('sorcerer', 'ignite', 'undying', 'damage'), (0, exports.U)('cleric', 'heal', 'undying', 'armor')] },
    { name: 'wardens', boons: [], units: [(0, exports.U)('cleric', 'purify', 'stalwart', 'armor'), (0, exports.U)('wizard', 'freeze', 'stalwart', 'damage'), (0, exports.U)('fighter', 'shield_bash', 'undying', 'armor'), (0, exports.U)('ranger', 'longshot', 'thorns', 'damage')] },
    { name: 'skirmish', boons: [], units: [(0, exports.U)('ranger', 'pinning', 'opportunist', 'damage'), (0, exports.U)('rogue', 'dagger_toss', 'swift', 'movement'), (0, exports.U)('wizard', 'cold_snap', 'opportunist', 'damage'), (0, exports.U)('cleric', 'heal', 'undying', 'armor')] },
];
//# sourceMappingURL=balancePanels.js.map