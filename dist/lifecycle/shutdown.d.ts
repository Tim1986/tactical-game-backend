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
export interface ShutdownDeps {
    server: Server;
    stopJobs: () => void;
    closePool: () => Promise<void>;
    flush?: () => Promise<void>;
    exit?: (code: number) => void;
    timeoutMs?: number;
}
export declare function createShutdown(deps: ShutdownDeps): (signal: string) => Promise<void>;
//# sourceMappingURL=shutdown.d.ts.map