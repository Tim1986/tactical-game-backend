import { CampaignDifficulty } from '../campaigns/types.js';
import type { BoardPosition } from '../types/matchState.js';
/** Every permutation of 0..n-1, in a fixed order so a re-run is reproducible. */
export declare function permutations(n: number): number[][];
export interface OpeningResult {
    order: number[];
    winRate: number;
    marginHpPct: number;
    marginSurvivors: number;
}
export interface PlacementSearchResult {
    encounterId: string;
    difficulty: CampaignDifficulty;
    partyName: string;
    partySlugs: string[];
    openings: OpeningResult[];
    best: OpeningResult;
    worst: OpeningResult;
    median: number;
    spread: number;
    /** Where the openings the sims have actually been using land in the sweep.
     *  rank 1 = best of all openings. */
    frontline: {
        order: number[];
        winRate: number;
        rank: number;
    };
    slotOrder: {
        order: number[];
        winRate: number;
        rank: number;
    };
}
export declare function searchPlacements(campaignSlug: string, encounterId: string, difficulty: CampaignDifficulty, partyName: string, partySlugs: string[], games: number): PlacementSearchResult;
/** Tiles, front-to-back, as a human-readable opening: "barbarian>rogue>sorcerer>warlock". */
export declare function describeOpening(partySlugs: string[], order: number[], playerPlacement: readonly BoardPosition[], enemyTiles: readonly BoardPosition[]): string;
//# sourceMappingURL=placementSearch.d.ts.map