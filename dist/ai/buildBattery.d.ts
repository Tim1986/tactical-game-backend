import { CampaignUnitChoice } from '../campaigns/runtime.js';
import { CampaignDifficulty, CampaignDefinition } from '../campaigns/types.js';
/** A build below this is "walled" — it cannot progress, and the party is
 *  locked for the whole campaign so it cannot re-comp around the problem.
 *  Owner-accepted 2026-08-18 as a best guess: reasoned from the difficulty
 *  philosophy, NOT calibrated from play. If a WALLS verdict ever looks wrong,
 *  check the named walled builds the report prints —
 *  incoherent parties mean this cap is too tight; parties a player would
 *  actually field mean the cell really is bricking them. */
export declare const WALL_FLOOR: Record<CampaignDifficulty, number>;
/**
 * Tolerated share of sampled builds below the wall floor — SCALED BY DIFFICULTY
 * (owner call, 2026-08-18). Some builds having a rough fight is IDENTITY (the
 * comp metagame); many hitting a wall is a bug — but "many" means something
 * different at each difficulty, and a flat 15% got that wrong.
 *
 * Why it had to scale: measured across six of campaign 2's encounters, the
 * hpScale that CENTRES a nightmare mean in its 15-45% band also puts 28-64% of
 * builds under the floor. That is arithmetic, not bad content — a 30% mean over
 * a bimodal build distribution NECESSARILY leaves a large share near 0%. Under a
 * flat cap, the only way to pass nightmare was to make it not-nightmare.
 *
 * So the cap now encodes the actual design intent per difficulty:
 *  - easy/medium: strict. The party is LOCKED for the whole campaign and cannot
 *    re-comp around a wall, so a wall here is a dead run — the thing floors exist
 *    to prevent.
 *  - hard: loosened. Some comps should genuinely struggle.
 *  - nightmare: loose. The owner's bar is "only beatable with certain
 *    strategies", which literally describes a high wall share. Selectivity is
 *    the product here, not a defect. The ACCEPTANCE floor still guarantees a
 *    real subset of builds cracks every cell, so "loose" never means
 *    "unsolvable".
 */
export declare const MAX_WALL_SHARE: Record<CampaignDifficulty, number>;
export interface SampledBuild {
    slugs: string[];
    choices: CampaignUnitChoice[];
    boonKeys: string[];
    label: string;
}
/**
 * Boon-granting choice nodes a player MUST already have passed to be standing
 * at `encounterId` — i.e. the only boons that encounter's cell may hand out.
 *
 * ⚠ This exists because of a real bug (2026-08-21). `sampleBuild` used to walk
 * EVERY choice node in the campaign and apply the whole boon set to every cell,
 * so an encounter was fought with rewards from choices that happen later in the
 * story. Measured on unlitbeacon e1/nightmare/melee at L1: 43% with no boons
 * (correct), 73% with one, 88% with both — the entire gap between this tool's
 * 86% for that cell and campaignSim's 29%. `startShielded: 'all'` alone is
 * worth ~30 points at L1, where nobody has a special yet.
 *
 * A choice node counts as "before" the encounter iff it can still REACH the
 * encounter node — computed on the reversed edge set, so it is correct for
 * branching graphs and not just the linear chains the trilogy happens to use.
 * The node itself is excluded: you make a choice on the way TO a fight, and
 * its reward lands on the next one.
 */
export declare function boonChoicesBefore(campaign: CampaignDefinition, encounterId: string): string[][];
/** Draw one legal build: comp (four distinct classes), a loadout per unit, and
 *  the fork state EARNED BY THIS POINT in the story. Level gates which loadout
 *  parts exist, matching choicesForLevel; `encounterId` gates the boons. */
export declare function sampleBuild(rng: () => number, campaign: CampaignDefinition, level: number, encounterId: string): SampledBuild;
export interface CellRow {
    campaign: string;
    encounter: string;
    difficulty: CampaignDifficulty;
    level: number;
    builds: {
        label: string;
        winRate: number;
    }[];
}
/**
 * ACCEPTANCE — judge the GOOD teams, not the average team.
 * (Owner, 2026-08-21: "I don't care about weak teams doing poorly, I care about
 * how better teams do... if 50% of possible teams on nightmare have less than
 * 5% wins, that's fine, get good, play better teams. But there needs to be a
 * subset of good teams that can meet those percents, different demands for how
 * many of those teams need to be successful, based on difficulty level.")
 *
 * ⚠ THIS REPLACED A MEAN-IN-BAND CHECK, and the replacement is the point.
 * The old check asked whether the AVERAGE sampled build sat in a win-rate band.
 * That is the wrong question twice over: a pile of hopeless comps drags a cell
 * that is well-tuned for good comps, and the bands themselves were calibrated
 * against the mean of campaignSim's three representative parties — which,
 * measured over all 70 legal comps on unlitbeacon e1, sit at percentiles 57,
 * 26 and 19, a mean 12.3 points BELOW the true comp-space mean. Every band
 * verdict inherited that bias. Asking a question about the distribution's
 * upper half sidesteps the anchor problem entirely.
 *
 * Two bounds per cell:
 *   FLOOR   — at least `share` of sampled builds must reach win rate `target`.
 *             Weak builds failing costs the cell nothing; that IS the comp
 *             metagame. This subsumes the old nightmare solvability check
 *             (which demanded exactly one build clear 40%) by demanding a real
 *             subset instead of a single lucky draw.
 *   CEILING — the MEDIAN build must not exceed `ceiling`, or the cell is soft
 *             no matter how the good builds do. Without this, "10% of builds
 *             beat 40%" passes trivially on a fight everyone wins.
 */
export declare const ACCEPTANCE: Record<CampaignDifficulty, {
    target: number;
    share: number;
    ceiling: number;
}>;
/**
 * EARLY-ENCOUNTER RELAXATION (owner, 2026-08-21: "for the first 2 rounds it
 * should be easier. should still require decent play, but you don't have all
 * your tools, it'll be boring to get stuck there").
 *
 * Keyed on LEVEL, not encounter index, because level is the actual cause: at
 * L1 nobody has a special, at L2 only the hero and first companion do (see
 * choicesForLevel). That covers e1-e2 in the 5-encounter trilogy and e1-e3 in
 * the 12-encounter campaigns, whose e3 is also L2.
 *
 * BOTH bounds loosen, roughly halfway to the next-easier tier. The ceiling has
 * to move too: a fight deliberately made gentler would otherwise be flagged
 * TOO EASY for complying.
 */
export declare const ACCEPTANCE_EARLY: Record<CampaignDifficulty, {
    target: number;
    share: number;
    ceiling: number;
}>;
/** L<=2 — the party does not have its full kit yet. */
export declare const isEarlyEncounter: (level: number) => boolean;
//# sourceMappingURL=buildBattery.d.ts.map