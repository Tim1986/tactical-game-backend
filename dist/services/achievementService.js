"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getAchievementsForUser = getAchievementsForUser;
exports.evaluateAchievements = evaluateAchievements;
exports.drainPendingAchievements = drainPendingAchievements;
const pool_js_1 = require("../db/pool.js");
const logger_js_1 = require("../utils/logger.js");
const notificationService_js_1 = require("./notificationService.js");
const leaderboardService_js_1 = require("./leaderboardService.js");
// ---------------------------------------------------------------
// Get all achievements for a user (unlocked + locked)
// ---------------------------------------------------------------
async function getAchievementsForUser(userId) {
    const result = await (0, pool_js_1.query)(`SELECT ad.slug, ad.name, ad.description, ad.icon_key, ad.sort_order,
            ua.unlocked_at
     FROM achievement_definitions ad
     LEFT JOIN user_achievements ua
       ON ua.achievement_slug = ad.slug AND ua.user_id = $1
     ORDER BY ad.sort_order ASC`, [userId]);
    return result.rows.map((r) => ({
        slug: r.slug,
        name: r.name,
        description: r.description,
        iconKey: r.icon_key,
        sortOrder: r.sort_order,
        unlockedAt: r.unlocked_at ?? null,
    }));
}
// ---------------------------------------------------------------
// Evaluate and unlock any newly-earned achievements for a user.
// Called after any event that could trigger an achievement.
// Returns slugs of newly unlocked achievements.
// ---------------------------------------------------------------
async function evaluateAchievements(userId) {
    // Load all definitions and already-earned slugs in parallel
    const [defsResult, earnedResult, statsResult, streakResult] = await Promise.all([
        (0, pool_js_1.query)(`SELECT slug, name, condition FROM achievement_definitions`),
        (0, pool_js_1.query)(`SELECT achievement_slug FROM user_achievements WHERE user_id = $1`, [userId]),
        (0, pool_js_1.query)(`SELECT
         u.elo,
         COUNT(m.id)                                                          AS match_count,
         COUNT(m.id) FILTER (WHERE m.winner_id = $1)                         AS win_count,
         COUNT(m.id) FILTER (WHERE m.winner_id = $1 AND m.is_pve = FALSE)    AS pvp_win_count
       FROM users u
       LEFT JOIN matches m
         ON (m.player_one_id = $1 OR m.player_two_id = $1) AND m.status = 'completed'
       WHERE u.id = $1
       GROUP BY u.elo`, [userId]),
        // Last 5 completed PvP matches in order — used to compute win streaks
        (0, pool_js_1.query)(`SELECT winner_id
       FROM matches
       WHERE (player_one_id = $1 OR player_two_id = $1)
         AND status = 'completed'
         AND is_pve = FALSE
       ORDER BY completed_at DESC
       LIMIT 5`, [userId]),
    ]);
    const earnedSlugs = new Set(earnedResult.rows.map((r) => r.achievement_slug));
    const stats = statsResult.rows[0] ?? { elo: 1200, match_count: '0', win_count: '0', pvp_win_count: '0' };
    const matchCount = parseInt(stats.match_count, 10);
    const winCount = parseInt(stats.win_count, 10);
    const pvpWinCount = parseInt(stats.pvp_win_count, 10);
    const elo = stats.elo;
    // Compute streak lengths from the ordered result (DESC = most recent first)
    const recentPvp = streakResult.rows;
    function pvpStreakAtLeast(n) {
        if (recentPvp.length < n)
            return false;
        for (let i = 0; i < n; i++) {
            if (recentPvp[i].winner_id !== userId)
                return false;
        }
        return true;
    }
    const newlyUnlocked = [];
    for (const def of defsResult.rows) {
        if (earnedSlugs.has(def.slug))
            continue;
        const cond = def.condition;
        let qualifies = false;
        if (cond.type === 'match_count' && cond.threshold !== undefined) {
            qualifies = matchCount >= cond.threshold;
        }
        else if (cond.type === 'win_count' && cond.threshold !== undefined) {
            qualifies = winCount >= cond.threshold;
        }
        else if (cond.type === 'win_count_pvp' && cond.threshold !== undefined) {
            qualifies = pvpWinCount >= cond.threshold;
        }
        else if (cond.type === 'win_streak' && cond.threshold !== undefined) {
            qualifies = pvpStreakAtLeast(cond.threshold);
        }
        else if (cond.type === 'elo_reached' && cond.threshold !== undefined) {
            qualifies = elo >= cond.threshold;
        }
        else if (cond.type === 'pve_difficulty_clear') {
            qualifies = false;
        }
        else if (cond.type === 'leaderboard_top_n' && cond.n !== undefined) {
            qualifies = await (0, leaderboardService_js_1.isUserInTopN)(userId, cond.n);
        }
        if (qualifies) {
            newlyUnlocked.push(def.slug);
        }
    }
    if (newlyUnlocked.length === 0)
        return [];
    // Insert with notified_at NULL so the client can drain and show banners
    // Audit 6: only rows THIS call inserted get a push (a concurrent evaluation
    // that lost the ON CONFLICT race stays silent).
    const inserted = await (0, pool_js_1.withTransaction)(async (client) => {
        const out = [];
        for (const slug of newlyUnlocked) {
            const r = await client.query(`INSERT INTO user_achievements (user_id, achievement_slug, notified_at)
         VALUES ($1, $2, NULL)
         ON CONFLICT DO NOTHING
         RETURNING achievement_slug`, [userId, slug]);
            if (r.rows.length > 0)
                out.push(slug);
        }
        return out;
    });
    if (inserted.length === 0)
        return [];
    logger_js_1.logger.info({ userId, newlyUnlocked: inserted }, 'Achievements unlocked');
    // Fire-and-forget push notifications
    for (const slug of inserted) {
        const def = defsResult.rows.find((d) => d.slug === slug);
        if (def) {
            setImmediate(() => {
                void (0, notificationService_js_1.notifyUser)(userId, 'ACHIEVEMENT_UNLOCKED', {
                    achievementSlug: slug,
                    achievementName: def.name,
                });
            });
        }
    }
    return inserted;
}
// ---------------------------------------------------------------
// Drain pending achievement notifications for a user.
// Returns achievements unlocked since last drain, then marks them notified.
// Safe to call multiple times — idempotent after first drain.
// ---------------------------------------------------------------
async function drainPendingAchievements(userId) {
    const result = await (0, pool_js_1.query)(`UPDATE user_achievements ua
     SET notified_at = NOW()
     FROM achievement_definitions ad
     WHERE ua.achievement_slug = ad.slug
       AND ua.user_id = $1
       AND ua.notified_at IS NULL
     RETURNING ua.achievement_slug, ad.name, ad.description, ad.icon_key`, [userId]);
    return result.rows.map((r) => ({
        slug: r.achievement_slug,
        name: r.name,
        description: r.description,
        iconKey: r.icon_key,
    }));
}
//# sourceMappingURL=achievementService.js.map