/**
 * Campaign progress document (AUD-A22): what a player has EARNED in campaigns, kept on the account so a new
 * phone or the Steam build does not start from zero. Never in-progress runs.
 *
 * Merge rule (same as the app's src/campaign/progressSync.ts, keep the two in step): additive only.
 * Completions, achievements and reward skins are unions; a trophy keeps its EARLIEST unlock time.
 * Nothing a client sends can remove progress the server already holds.
 */
export declare const PROGRESS_VERSION = 1;
export declare const DIFFICULTIES: readonly ["easy", "medium", "hard", "nightmare"];
export type Difficulty = typeof DIFFICULTIES[number];
export interface CampaignProgressEntry {
    completed: Difficulty[];
    achievements: string[];
    skinIds: string[];
}
export interface ProgressDoc {
    v: number;
    campaigns: Record<string, CampaignProgressEntry>;
    /** Cross-campaign trophies (the app's globalAchievementStore): slug -> ISO unlock time. */
    trophies: Record<string, string>;
}
/** Size caps: far above today's content (6 campaigns, ~10 achievements each, 5 trophies). */
export declare const LIMITS: {
    campaigns: number;
    perList: number;
    trophies: number;
    slugLen: number;
};
export declare function emptyProgress(): ProgressDoc;
/** Validates a client document. Returns null when anything is malformed or over a cap (whole request rejected). */
export declare function parseProgress(input: unknown): ProgressDoc | null;
export declare function mergeProgress(a: ProgressDoc, b: ProgressDoc): ProgressDoc;
/** Stored rows were written by this module, but parse defensively: a bad row reads as empty, never 500s. */
export declare function readStored(data: unknown): ProgressDoc;
//# sourceMappingURL=campaignProgress.d.ts.map