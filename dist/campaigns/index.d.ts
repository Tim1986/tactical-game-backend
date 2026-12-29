/**
 * campaigns/index.ts — Registry of installed campaigns.
 * Synced to mobile/engine/campaigns by sync-engine.js.
 */
import { CampaignDefinition } from './types.js';
export declare const CAMPAIGNS: Record<string, CampaignDefinition>;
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
export declare const SHELF_CAMPAIGN_SLUGS: readonly string[];
/** Campaigns to show on the shelf, in registry order. */
export declare const shelfCampaigns: () => CampaignDefinition[];
/** True if a slug is currently offered. In-progress runs of a HIDDEN campaign
 *  still resolve through `CAMPAIGNS`, so an existing save is never bricked —
 *  it simply cannot be started fresh. */
export declare const isShelfCampaign: (slug: string) => boolean;
//# sourceMappingURL=index.d.ts.map