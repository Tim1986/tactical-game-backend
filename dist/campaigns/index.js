"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isShelfCampaign = exports.shelfCampaigns = exports.SHELF_CAMPAIGN_SLUGS = exports.CAMPAIGNS = void 0;
const lantern_js_1 = require("./lantern.js");
const goblinopolis_js_1 = require("./goblinopolis.js");
const moonberry_js_1 = require("./moonberry.js");
const sealeddeep_js_1 = require("./sealeddeep.js");
const unlitbeacon_js_1 = require("./unlitbeacon.js");
exports.CAMPAIGNS = {
    [lantern_js_1.lanternCampaign.slug]: lantern_js_1.lanternCampaign,
    [goblinopolis_js_1.goblinopolisCampaign.slug]: goblinopolis_js_1.goblinopolisCampaign,
    [moonberry_js_1.moonberryCampaign.slug]: moonberry_js_1.moonberryCampaign,
    [sealeddeep_js_1.sealedDeepCampaign.slug]: sealeddeep_js_1.sealedDeepCampaign,
    [unlitbeacon_js_1.unlitBeaconCampaign.slug]: unlitbeacon_js_1.unlitBeaconCampaign,
};
/**
 * Campaigns the CLIENT offers on the shelf.
 *
 * ⚠ SEPARATE FROM `CAMPAIGNS` ON PURPOSE. The registry above must stay
 * COMPLETE — the balance harnesses (buildBattery, campaignSim, calibrate)
 * enumerate it, and the remaining Stage-2 walks for the other four campaigns
 * are impossible if they vanish from it. Hiding a campaign is a SHELF
 * decision, not a registry decision.
 *
 * Owner call 2026-09-02: ALL FIVE. The four redesigned campaigns certified
 * on 2026-09-02 (each campaign's notes file has the table) and the owner
 * unlocked them for playtesting. His ledger outranks the tables — expect
 * rungs to move as he plays.
 */
exports.SHELF_CAMPAIGN_SLUGS = [
    lantern_js_1.lanternCampaign.slug,
    goblinopolis_js_1.goblinopolisCampaign.slug,
    moonberry_js_1.moonberryCampaign.slug,
    sealeddeep_js_1.sealedDeepCampaign.slug,
    unlitbeacon_js_1.unlitBeaconCampaign.slug,
];
/** Campaigns to show on the shelf, in registry order. */
const shelfCampaigns = () => exports.SHELF_CAMPAIGN_SLUGS.map((slug) => exports.CAMPAIGNS[slug]).filter(Boolean);
exports.shelfCampaigns = shelfCampaigns;
/** True if a slug is currently offered. In-progress runs of a HIDDEN campaign
 *  still resolve through `CAMPAIGNS`, so an existing save is never bricked —
 *  it simply cannot be started fresh. */
const isShelfCampaign = (slug) => exports.SHELF_CAMPAIGN_SLUGS.includes(slug);
exports.isShelfCampaign = isShelfCampaign;
//# sourceMappingURL=index.js.map