/**
 * Same-class loadout rule (rulebook PAS-11, flag PER_UNIT_LOADOUTS in
 * config/gameData.ts). With the flag ON every unit keeps its own special and
 * passive. With it OFF, a later unit of a class takes the first one's choice,
 * which is the pre-2026-12-02 "shared" behaviour. Pure; no I/O.
 */
import { PER_UNIT_LOADOUTS } from '../config/gameData.js';

export interface LoadoutChoice { specialSlug: string; passiveSlug: string | null; skinSetNum?: number }

export function applyLoadoutRule<T extends LoadoutChoice>(
  classSlugs: (string | undefined)[], choices: T[], perUnit: boolean = PER_UNIT_LOADOUTS,
): T[] {
  if (perUnit) return choices;
  const first = new Map<string, T>();
  return choices.map((c, i) => {
    const slug = classSlugs[i];
    if (!slug || !c) return c;
    const f = first.get(slug);
    if (!f) { first.set(slug, c); return c; }
    return { ...c, specialSlug: f.specialSlug, passiveSlug: f.passiveSlug };
  });
}
