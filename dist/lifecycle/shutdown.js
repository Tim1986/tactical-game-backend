"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createShutdown = createShutdown;
const logger_js_1 = require("../utils/logger.js");
function createShutdown(deps) {
    const { server, stopJobs, closePool, flush, exit = (c) => process.exit(c), timeoutMs = 10_000 } = deps;
    let running = null;
    return (signal) => {
        if (running) {
            logger_js_1.logger.warn({ signal }, 'Shutdown already in progress');
            return running;
        }
        running = (async () => {
            let code = 0;
            logger_js_1.logger.info({ signal, timeoutMs }, 'Shutdown: stop accepting connections');
            const closed = new Promise((resolve) => server.close(() => resolve()));
            server.closeIdleConnections?.();
            try {
                stopJobs();
                logger_js_1.logger.info('Shutdown: background jobs stopped');
            }
            catch (err) {
                code = 1;
                logger_js_1.logger.error({ err }, 'Shutdown: stopping jobs failed');
            }
            let timer;
            const timedOut = await Promise.race([
                closed.then(() => false),
                new Promise((r) => { timer = setTimeout(() => r(true), timeoutMs); timer.unref?.(); }),
            ]);
            clearTimeout(timer);
            if (timedOut) {
                code = 1;
                logger_js_1.logger.warn({ timeoutMs }, 'Shutdown: in-flight requests did not finish in time; forcing connections closed');
                server.closeAllConnections?.();
            }
            else {
                logger_js_1.logger.info('Shutdown: in-flight requests finished, HTTP server closed');
            }
            try {
                await closePool();
                logger_js_1.logger.info('Shutdown: database pool drained');
            }
            catch (err) {
                code = 1;
                logger_js_1.logger.error({ err }, 'Shutdown: pool drain failed');
            }
            if (flush) {
                try {
                    await flush();
                }
                catch { /* best effort */ }
            }
            logger_js_1.logger.info({ code }, 'Shutdown: exiting');
            exit(code);
        })();
        return running;
    };
}
//# sourceMappingURL=shutdown.js.map