/**
 * goblinopolis.ts — "The Bell of Goblinopolis" (PAID).
 *
 * ═══ GROUND-UP REDESIGN 2026-08-24 (TRILOGY_REDESIGN.md §4) ═══════════════
 * Was a 5-encounter teaser built on the trilogy's shared skeleton (festival →
 * theft → pincer ambush → gate brute → boss-plus-healer). Now a full L1→10
 * album: 12 encounters, forks at L6 and L9.
 *
 * THE DRIVER CHANGED, and that is the point. Nobody steals anything. Amrun's
 * flood-bell simply CRACKED, the only foundry that can cast a replacement is
 * in Goblinopolis, and the rain season is three weeks out. The campaign is a
 * DELIVERY — one of the two structures CAMPAIGN_BEATS §6 lists as never used
 * — and the whole map is the obstacle. The trilogy's stolen-object driver now
 * belongs to Lantern alone (§2 bans 1 and 2, repaid by giving each beat to
 * exactly one campaign).
 *
 * VILLAIN: Undersecretary Snagg, a middle-clerk whose entire authority exists
 * only while the delivery is stalled. Not evil — LOAD-BEARING. If the bell
 * moves, he goes back to filing. Menacing the way a records office is
 * menacing, which is the register this campaign has always been best at and
 * never fully committed to.
 *
 * TWIST: "the permission always existed." The last permit needs the Warboss's
 * seal — and Gurm signed it years ago, a standing order that bells always pass
 * ("wars are loud enough"). Snagg has been sitting on the signed form the
 * entire campaign. This retires Gurm as a boss (the old twist, "a schemer
 * played both sides", is spent 2/3 across the trilogy and is retired
 * everywhere) and keeps him as its best cameo.
 *
 * ENDING: not a boss. Snagg falls MID-campaign at e9, and the finale is the
 * race the whole story promised — rain falling, lower town flooding, get the
 * bell up the tower and ring it. CAMPAIGN_BEATS §7.6 asked for a finale that
 * is not a boss fight; this is one.
 *
 * ⚠ ART: this campaign has NO tile theme yet. Its whole setting is urban and
 * the shipped set is crypt/cave/forest/snow/ice — town/interior/canal tiles
 * are requested in TILE_ART_SPEC.md v2. Every encounter below is authored so
 * that adding `theme: 'town' | 'interior' | 'canal'` later is a one-line
 * change per encounter; the fiction already names which one it wants.
 *
 * BALANCE: hpScaleOverride values are PROVISIONAL except where a reused
 * encounter's D2 numbers are noted. The battery is the balance pass.
 */
import { CampaignDefinition } from './types.js';
export declare const goblinopolisCampaign: CampaignDefinition;
//# sourceMappingURL=goblinopolis.d.ts.map