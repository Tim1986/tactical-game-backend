"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LIMITS = exports.DIFFICULTIES = exports.PROGRESS_VERSION = void 0;
exports.emptyProgress = emptyProgress;
exports.parseProgress = parseProgress;
exports.mergeProgress = mergeProgress;
exports.readStored = readStored;
/**
 * Campaign progress document (AUD-A22): what a player has EARNED in campaigns, kept on the account so a new
 * phone or the Steam build does not start from zero. Never in-progress runs.
 *
 * Merge rule (same as the app's src/campaign/progressSync.ts, keep the two in step): additive only.
 * Completions, achievements and reward skins are unions; a trophy keeps its EARLIEST unlock time.
 * Nothing a client sends can remove progress the server already holds.
 */
exports.PROGRESS_VERSION = 1;
exports.DIFFICULTIES = ['easy', 'medium', 'hard', 'nightmare'];
/** Size caps: far above today's content (6 campaigns, ~10 achievements each, 5 trophies). */
exports.LIMITS = { campaigns: 64, perList: 64, trophies: 64, slugLen: 64 };
const SLUG_RE = /^[a-z0-9][a-z0-9_.:-]{0,63}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/;
function emptyProgress() { return { v: exports.PROGRESS_VERSION, campaigns: {}, trophies: {} }; }
function slugList(v, max) {
    if (v === undefined)
        return [];
    if (!Array.isArray(v) || v.length > max)
        return null;
    if (!v.every((x) => typeof x === 'string' && SLUG_RE.test(x)))
        return null;
    return [...new Set(v)];
}
/** Validates a client document. Returns null when anything is malformed or over a cap (whole request rejected). */
function parseProgress(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input))
        return null;
    const o = input;
    const out = emptyProgress();
    const camps = o.campaigns ?? {};
    if (typeof camps !== 'object' || camps === null || Array.isArray(camps))
        return null;
    const entries = Object.entries(camps);
    if (entries.length > exports.LIMITS.campaigns)
        return null;
    for (const [slug, raw] of entries) {
        if (!SLUG_RE.test(slug) || !raw || typeof raw !== 'object' || Array.isArray(raw))
            return null;
        const r = raw;
        const completed = slugList(r.completed, exports.DIFFICULTIES.length);
        const achievements = slugList(r.achievements, exports.LIMITS.perList);
        const skinIds = slugList(r.skinIds, exports.LIMITS.perList);
        if (!completed || !achievements || !skinIds)
            return null;
        if (!completed.every((d) => exports.DIFFICULTIES.includes(d)))
            return null;
        out.campaigns[slug] = { completed: completed, achievements, skinIds };
    }
    const tro = o.trophies ?? {};
    if (typeof tro !== 'object' || tro === null || Array.isArray(tro))
        return null;
    const tEntries = Object.entries(tro);
    if (tEntries.length > exports.LIMITS.trophies)
        return null;
    for (const [slug, at] of tEntries) {
        if (!SLUG_RE.test(slug) || typeof at !== 'string' || !ISO_RE.test(at) || Number.isNaN(Date.parse(at)))
            return null;
        out.trophies[slug] = at;
    }
    return out;
}
const union = (a, b) => [...new Set([...a, ...b])].sort();
function mergeProgress(a, b) {
    const out = emptyProgress();
    for (const slug of new Set([...Object.keys(a.campaigns), ...Object.keys(b.campaigns)])) {
        const x = a.campaigns[slug] ?? { completed: [], achievements: [], skinIds: [] };
        const y = b.campaigns[slug] ?? { completed: [], achievements: [], skinIds: [] };
        out.campaigns[slug] = {
            completed: union(x.completed, y.completed).sort((p, q) => exports.DIFFICULTIES.indexOf(p) - exports.DIFFICULTIES.indexOf(q)),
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
function readStored(data) { return parseProgress(data) ?? emptyProgress(); }
//# sourceMappingURL=campaignProgress.js.map