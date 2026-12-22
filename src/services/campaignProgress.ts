/**
 * Campaign progress document (AUD-A22): what a player has EARNED in campaigns, kept on the account so a new
 * phone or the Steam build does not start from zero. Never in-progress runs.
 *
 * Merge rule (same as the app's src/campaign/progressSync.ts, keep the two in step): additive only.
 * Completions, achievements and reward skins are unions; a trophy keeps its EARLIEST unlock time.
 * Nothing a client sends can remove progress the server already holds.
 */
export const PROGRESS_VERSION = 1;
export const DIFFICULTIES = ['easy', 'medium', 'hard', 'nightmare'] as const;
export type Difficulty = typeof DIFFICULTIES[number];

export interface CampaignProgressEntry { completed: Difficulty[]; achievements: string[]; skinIds: string[] }
export interface ProgressDoc {
  v: number;
  campaigns: Record<string, CampaignProgressEntry>;
  /** Cross-campaign trophies (the app's globalAchievementStore): slug -> ISO unlock time. */
  trophies: Record<string, string>;
}

/** Size caps: far above today's content (6 campaigns, ~10 achievements each, 5 trophies). */
export const LIMITS = { campaigns: 64, perList: 64, trophies: 64, slugLen: 64 };
const SLUG_RE = /^[a-z0-9][a-z0-9_.:-]{0,63}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/;

export function emptyProgress(): ProgressDoc { return { v: PROGRESS_VERSION, campaigns: {}, trophies: {} }; }

function slugList(v: unknown, max: number): string[] | null {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > max) return null;
  if (!v.every((x) => typeof x === 'string' && SLUG_RE.test(x))) return null;
  return [...new Set(v as string[])];
}

/** Validates a client document. Returns null when anything is malformed or over a cap (whole request rejected). */
export function parseProgress(input: unknown): ProgressDoc | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const o = input as Record<string, unknown>;
  const out = emptyProgress();
  const camps = o.campaigns ?? {};
  if (typeof camps !== 'object' || camps === null || Array.isArray(camps)) return null;
  const entries = Object.entries(camps as Record<string, unknown>);
  if (entries.length > LIMITS.campaigns) return null;
  for (const [slug, raw] of entries) {
    if (!SLUG_RE.test(slug) || !raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const r = raw as Record<string, unknown>;
    const completed = slugList(r.completed, DIFFICULTIES.length);
    const achievements = slugList(r.achievements, LIMITS.perList);
    const skinIds = slugList(r.skinIds, LIMITS.perList);
    if (!completed || !achievements || !skinIds) return null;
    if (!completed.every((d) => (DIFFICULTIES as readonly string[]).includes(d))) return null;
    out.campaigns[slug] = { completed: completed as Difficulty[], achievements, skinIds };
  }
  const tro = o.trophies ?? {};
  if (typeof tro !== 'object' || tro === null || Array.isArray(tro)) return null;
  const tEntries = Object.entries(tro as Record<string, unknown>);
  if (tEntries.length > LIMITS.trophies) return null;
  for (const [slug, at] of tEntries) {
    if (!SLUG_RE.test(slug) || typeof at !== 'string' || !ISO_RE.test(at) || Number.isNaN(Date.parse(at))) return null;
    out.trophies[slug] = at;
  }
  return out;
}

const union = <T extends string>(a: T[], b: T[]): T[] => [...new Set([...a, ...b])].sort();

export function mergeProgress(a: ProgressDoc, b: ProgressDoc): ProgressDoc {
  const out = emptyProgress();
  for (const slug of new Set([...Object.keys(a.campaigns), ...Object.keys(b.campaigns)])) {
    const x = a.campaigns[slug] ?? { completed: [], achievements: [], skinIds: [] };
    const y = b.campaigns[slug] ?? { completed: [], achievements: [], skinIds: [] };
    out.campaigns[slug] = {
      completed: union(x.completed, y.completed).sort((p, q) => DIFFICULTIES.indexOf(p) - DIFFICULTIES.indexOf(q)),
      achievements: union(x.achievements, y.achievements),
      skinIds: union(x.skinIds, y.skinIds),
    };
  }
  for (const slug of new Set([...Object.keys(a.trophies), ...Object.keys(b.trophies)])) {
    const p = a.trophies[slug], q = b.trophies[slug];
    out.trophies[slug] = !p ? q : !q ? p : (Date.parse(p) <= Date.parse(q) ? p : q);
  }
  return out;
}

/** Stored rows were written by this module, but parse defensively: a bad row reads as empty, never 500s. */
export function readStored(data: unknown): ProgressDoc { return parseProgress(data) ?? emptyProgress(); }
