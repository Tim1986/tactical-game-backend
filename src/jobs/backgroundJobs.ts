import cron from 'node-cron';
import { runMatchmakingJob, runDeadlineEnforcer } from '../services/matchmakingService.js';
import { refreshLeaderboardSnapshot } from '../services/leaderboardService.js';
import { pruneFriendRequests } from '../services/friendService.js';
import { config } from '../config/index.js';
import { logger } from '../utils/logger.js';
import { captureError } from '../observability/sentry.js';

/** Starts all jobs; returns a stop function (called by graceful shutdown, AUD-A30). */
export function startBackgroundJobs(): () => void {
  const matchmakingIntervalMs = config.game.matchmakingIntervalSeconds * 1000;
  const matchmakingJob = setInterval(() => {
    runMatchmakingJob().catch((err: unknown) => { logger.error({ err }, 'Matchmaking job failed'); captureError(err, { msg: 'Matchmaking job failed' }); });
  }, matchmakingIntervalMs);
  logger.info({ intervalSeconds: config.game.matchmakingIntervalSeconds }, 'Matchmaking job started');

  const deadlineTask = cron.schedule('*/5 * * * *', () => {
    runDeadlineEnforcer().catch((err: unknown) => { logger.error({ err }, 'Deadline enforcer job failed'); captureError(err, { msg: 'Deadline enforcer job failed' }); });
  });
  logger.info('Deadline enforcer started (every 5 minutes)');

  // Refresh leaderboard snapshot once per day at 00:05 UTC
  const dailyTask = cron.schedule('5 0 * * *', () => {
    refreshLeaderboardSnapshot().catch((err: unknown) => { logger.error({ err }, 'Leaderboard refresh failed'); captureError(err, { msg: 'Leaderboard refresh failed' }); });
    pruneFriendRequests().catch((err: unknown) => { logger.error({ err }, 'Friend request prune failed'); captureError(err, { msg: 'Friend request prune failed' }); });
  });
  logger.info('Leaderboard daily refresh started (00:05 UTC)');

  return () => {
    clearInterval(matchmakingJob);
    deadlineTask.stop();
    dailyTask.stop();
    logger.info('Background jobs stopped');
  };
}
