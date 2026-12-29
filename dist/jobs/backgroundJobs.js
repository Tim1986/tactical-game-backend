"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.startBackgroundJobs = startBackgroundJobs;
const node_cron_1 = __importDefault(require("node-cron"));
const matchmakingService_js_1 = require("../services/matchmakingService.js");
const leaderboardService_js_1 = require("../services/leaderboardService.js");
const friendService_js_1 = require("../services/friendService.js");
const index_js_1 = require("../config/index.js");
const logger_js_1 = require("../utils/logger.js");
const sentry_js_1 = require("../observability/sentry.js");
/** Starts all jobs; returns a stop function (called by graceful shutdown, AUD-A30). */
function startBackgroundJobs() {
    const matchmakingIntervalMs = index_js_1.config.game.matchmakingIntervalSeconds * 1000;
    const matchmakingJob = setInterval(() => {
        (0, matchmakingService_js_1.runMatchmakingJob)().catch((err) => { logger_js_1.logger.error({ err }, 'Matchmaking job failed'); (0, sentry_js_1.captureError)(err, { msg: 'Matchmaking job failed' }); });
    }, matchmakingIntervalMs);
    logger_js_1.logger.info({ intervalSeconds: index_js_1.config.game.matchmakingIntervalSeconds }, 'Matchmaking job started');
    const deadlineTask = node_cron_1.default.schedule('*/5 * * * *', () => {
        (0, matchmakingService_js_1.runDeadlineEnforcer)().catch((err) => { logger_js_1.logger.error({ err }, 'Deadline enforcer job failed'); (0, sentry_js_1.captureError)(err, { msg: 'Deadline enforcer job failed' }); });
    });
    logger_js_1.logger.info('Deadline enforcer started (every 5 minutes)');
    // Refresh leaderboard snapshot once per day at 00:05 UTC
    const dailyTask = node_cron_1.default.schedule('5 0 * * *', () => {
        (0, leaderboardService_js_1.refreshLeaderboardSnapshot)().catch((err) => { logger_js_1.logger.error({ err }, 'Leaderboard refresh failed'); (0, sentry_js_1.captureError)(err, { msg: 'Leaderboard refresh failed' }); });
        (0, friendService_js_1.pruneFriendRequests)().catch((err) => { logger_js_1.logger.error({ err }, 'Friend request prune failed'); (0, sentry_js_1.captureError)(err, { msg: 'Friend request prune failed' }); });
    });
    logger_js_1.logger.info('Leaderboard daily refresh started (00:05 UTC)');
    return () => {
        clearInterval(matchmakingJob);
        deadlineTask.stop();
        dailyTask.stop();
        logger_js_1.logger.info('Background jobs stopped');
    };
}
//# sourceMappingURL=backgroundJobs.js.map