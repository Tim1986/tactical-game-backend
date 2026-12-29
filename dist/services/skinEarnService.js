"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SAME_OPPONENT_DAILY_CAP = exports.MIN_TURNS_FOR_FORFEIT = exports.MATCHES_PER_SKIN = void 0;
exports.computeSkinEarning = computeSkinEarning;
exports.getSkinEarning = getSkinEarning;
exports.recordOnlineMatchCredits = recordOnlineMatchCredits;
const pool_js_1 = require("../db/pool.js");
exports.MATCHES_PER_SKIN = 3;
exports.MIN_TURNS_FOR_FORFEIT = 3;
exports.SAME_OPPONENT_DAILY_CAP = 2;
/** Pure: apply the MODEL-9 rule to a player's credit rows (any order). */
function computeSkinEarning(rows) {
    const sorted = [...rows].sort((a, b) => new Date(a.finished_at).getTime() - new Date(b.finished_at).getTime()
        || a.match_id.localeCompare(b.match_id));
    const perOppDay = new Map();
    const counts = {};
    let countedMatches = 0;
    for (const r of sorted) {
        if (r.ended_by === 'forfeit' && r.turn_count < exports.MIN_TURNS_FOR_FORFEIT)
            continue;
        const day = new Date(r.finished_at).toISOString().slice(0, 10);
        const key = `${r.opponent_id}|${day}`;
        const n = perOppDay.get(key) ?? 0;
        if (n >= exports.SAME_OPPONENT_DAILY_CAP)
            continue;
        perOppDay.set(key, n + 1);
        countedMatches++;
        for (const slug of new Set(r.class_slugs))
            counts[slug] = (counts[slug] ?? 0) + 1;
    }
    const perClass = {};
    for (const [slug, counted] of Object.entries(counts)) {
        perClass[slug] = { counted, earned: Math.floor(counted / exports.MATCHES_PER_SKIN), nextIn: exports.MATCHES_PER_SKIN - (counted % exports.MATCHES_PER_SKIN) };
    }
    return { matchesPerSkin: exports.MATCHES_PER_SKIN, countedMatches, perClass };
}
async function getSkinEarning(userId) {
    const { rows } = await (0, pool_js_1.query)(`SELECT match_id, opponent_id, class_slugs, turn_count, ended_by, won, finished_at
       FROM online_match_credits WHERE user_id = $1`, [userId]);
    return computeSkinEarning(rows);
}
/**
 * Called from finalizeMatch inside its transaction, after the match row is completed. Writes one
 * row per human player of an ONLINE match. The caller wraps it in a savepoint: a failure here must
 * never undo a finished match.
 */
async function recordOnlineMatchCredits(client, m, comps, winnerId, turnCount, endedBy) {
    if (m.is_pve)
        return 0;
    const seats = [[m.player_one_id, m.player_two_id, comps.p1], [m.player_two_id, m.player_one_id, comps.p2]];
    for (const [uid, opp, slugs] of seats) {
        await client.query(`INSERT INTO online_match_credits (user_id, match_id, opponent_id, class_slugs, turn_count, ended_by, won)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (user_id, match_id) DO NOTHING`, [uid, m.id, opp, [...slugs], turnCount, endedBy, winnerId === uid]);
    }
    return 2;
}
//# sourceMappingURL=skinEarnService.js.map