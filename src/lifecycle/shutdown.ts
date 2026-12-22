/**
 * AUD-A30: graceful shutdown on SIGTERM/SIGINT.
 *
 * Order: stop accepting connections (server.close) and drop idle keep-alive sockets,
 * stop background jobs, wait for in-flight requests up to `timeoutMs` (then force-close
 * the rest), drain the pg pool, flush Sentry, exit. Each step is logged.
 *
 * Railway: the SIGTERM->SIGKILL buffer is RAILWAY_DEPLOYMENT_DRAINING_SECONDS, default 0,
 * so this only gets its full window if that variable is set above the 10 s default here.
 * The server has no websockets (HTTP polling only); nothing else to close.
 */
import type { Server } from 'http';
import { logger } from '../utils/logger.js';

export interface ShutdownDeps {
  server: Server;
  stopJobs: () => void;
  closePool: () => Promise<void>;
  flush?: () => Promise<void>;
  exit?: (code: number) => void;
  timeoutMs?: number;
}

export function createShutdown(deps: ShutdownDeps): (signal: string) => Promise<void> {
  const { server, stopJobs, closePool, flush, exit = (c) => process.exit(c), timeoutMs = 10_000 } = deps;
  let running: Promise<void> | null = null;
  return (signal: string) => {
    if (running) { logger.warn({ signal }, 'Shutdown already in progress'); return running; }
    running = (async () => {
      let code = 0;
      logger.info({ signal, timeoutMs }, 'Shutdown: stop accepting connections');
      const closed = new Promise<void>((resolve) => server.close(() => resolve()));
      server.closeIdleConnections?.();
      try { stopJobs(); logger.info('Shutdown: background jobs stopped'); }
      catch (err) { code = 1; logger.error({ err }, 'Shutdown: stopping jobs failed'); }
      let timer: NodeJS.Timeout | undefined;
      const timedOut = await Promise.race([
        closed.then(() => false),
        new Promise<boolean>((r) => { timer = setTimeout(() => r(true), timeoutMs); timer.unref?.(); }),
      ]);
      clearTimeout(timer);
      if (timedOut) {
        code = 1;
        logger.warn({ timeoutMs }, 'Shutdown: in-flight requests did not finish in time; forcing connections closed');
        server.closeAllConnections?.();
      } else {
        logger.info('Shutdown: in-flight requests finished, HTTP server closed');
      }
      try { await closePool(); logger.info('Shutdown: database pool drained'); }
      catch (err) { code = 1; logger.error({ err }, 'Shutdown: pool drain failed'); }
      if (flush) { try { await flush(); } catch { /* best effort */ } }
      logger.info({ code }, 'Shutdown: exiting');
      exit(code);
    })();
    return running;
  };
}
