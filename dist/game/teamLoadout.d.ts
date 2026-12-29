export interface LoadoutChoice {
    specialSlug: string;
    passiveSlug: string | null;
    skinSetNum?: number;
}
export declare function applyLoadoutRule<T extends LoadoutChoice>(classSlugs: (string | undefined)[], choices: T[], perUnit?: boolean): T[];
//# sourceMappingURL=teamLoadout.d.ts.map