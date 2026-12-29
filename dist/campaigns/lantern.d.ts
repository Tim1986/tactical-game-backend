/**
 * lantern.ts — "The Lantern of Elmsworth", the FREE campaign.
 *
 * ═══ GROUND-UP REDESIGN 2026-08-24 (TRILOGY_REDESIGN.md §3) ═══════════════
 * Was a 5-encounter teaser sharing one skeleton with Goblinopolis and
 * Moonberry (CAMPAIGN_BEATS.md §1: "the same campaign wearing three coats of
 * paint"). Now a FULL L1→10 album, 12 encounters, forks at L6 and L9 — given
 * away whole, because the strongest ad for the paid shelf is a complete free
 * record rather than a demo cut.
 *
 * WHAT THIS CAMPAIGN IS FOR, beyond itself: it is the storefront. Its twelve
 * encounters use TWELVE DISTINCT PALETTE TYPES — every type the grammar has
 * except `novel` — so a new player meets the entire vocabulary of the game
 * before they are asked to pay for anything.
 *
 * The trilogy's shared beats are repaid here rather than repeated: Lantern is
 * now the ONLY campaign allowed the festival-theft driver and the pincer
 * tutorial (CAMPAIGN_BEATS §2 bans 1, 2, 5 — honored by giving them to exactly
 * one campaign instead of three).
 *
 * THE TWIST, and why the campaign is no longer a straight fetch quest: the
 * goblins' own hearth-flame, the Emberheart, died a month ago. Grubnash stole
 * light because his warren is going dark and he is too proud to ask a human
 * town for embers. The party learns this at e9 — an ACT before the finale —
 * so the last third is played knowing that carrying the lantern home, exactly
 * as ordered, leaves a thousand goblins in the cold. (Twist shape: "the
 * villain's crime has a true need under it" — distinct from Goblinopolis's
 * "the permission always existed" and Moonberry's "the prize was never in the
 * vault", and it retires the trilogy's spent schemer twist entirely.)
 *
 * LEVEL GRAPH (owner 12-04): the live game builds the party at `run.level`, which
 * advances ONLY at `levelup` nodes — while sims build at `encounter.level`.
 * There is a stop before every level (L6/L9 included, before the forks), and
 * tests/campaignRunLevel.test.ts walks every path to assert the two agree.
 *
 * BALANCE: hpScaleOverride values on reused encounters are their D2-certified
 * numbers as STARTING POINTS ONLY — the party level under several of them
 * changed, so nothing transfers. New encounters carry provisional scales
 * marked PROVISIONAL. The full battery is the balance pass, not this file.
 */
import { CampaignDefinition } from './types.js';
export declare const lanternCampaign: CampaignDefinition;
//# sourceMappingURL=lantern.d.ts.map