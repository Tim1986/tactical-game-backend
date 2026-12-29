/**
 * balancePanels.ts — FIXED, versioned build panels for campaign balance.
 *
 * The whole point is calibratability: the owner turns sim numbers into human
 * difficulty ("60% here = harder end of medium"), and that mapping only holds
 * if the measuring stick never changes. These panels are the stick. Change a
 * panel and every number measured with it goes stale — bump PANEL_VERSION and
 * say so in the run artifacts.
 *
 * Two tiers, two questions:
 *   NORMIE  — "is medium manageable for a sensible non-optimizer?" First-listed
 *             options everywhere, intuitive comps, story-driven boon picks.
 *   SEEDS   — starting points for buildSearch's ascent (NOT an answer by
 *             themselves). Curated for coverage: every class appears, every
 *             archetype from referenceParties.json is represented.
 */
import type { CampaignUnitChoice, DeepGiftSlug } from '../campaigns/runtime.js';
import type { CampaignDefinition } from '../campaigns/types.js';
export declare const PANEL_VERSION = 1;
export interface UnitBuild {
    slug: string;
    special: string;
    passive: string;
    gift: DeepGiftSlug;
}
export interface Build {
    name: string;
    units: UnitBuild[];
    boons: string[];
}
export declare const U: (slug: string, special: string, passive: string, gift: DeepGiftSlug) => UnitBuild;
/** Level-gate a full build exactly as choicesForLevel gates defaults:
 *  main + first companion at L2/L4/L7, the rest at L3/L5/L8. */
export declare function choicesAt(level: number, units: UnitBuild[]): CampaignUnitChoice[];
/** The boons this build has AT this encounter — only forks the player has
 *  already passed count. Passing a build's full boon list to an early
 *  encounter is the exact +30pt inflation bug buildBattery fixed 2026-08-21;
 *  every tool routes through here so it cannot recur. */
export declare function boonsFor(campaign: CampaignDefinition, encounterId: string, chosen: string[]): string[];
/** NORMIE panel — what a reasonable player who reads nothing twice builds.
 *  First-listed special+passive per class, gift = the obvious flavor pick,
 *  boons = the first-listed / most story-appealing option at each fork.
 *  Boon slots are per-campaign, so normie boons are resolved at run time:
 *  "take the FIRST option at every fork". */
export declare const NORMIE_COMPS: {
    name: string;
    slugs: string[];
}[];
/** ARCHETYPE SEEDS for buildSearch — informed picks, all 8 classes covered.
 *  These are starting points; the ascent owns the final answer. */
export declare const ARCHETYPE_SEEDS: Build[];
//# sourceMappingURL=balancePanels.d.ts.map