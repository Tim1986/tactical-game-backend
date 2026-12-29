"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.pool = void 0;
exports.query = query;
exports.withTransaction = withTransaction;
exports.pingDatabase = pingDatabase;
exports.checkDatabaseConnection = checkDatabaseConnection;
const pg_1 = require("pg");
const index_js_1 = require("../config/index.js");
const logger_js_1 = require("../utils/logger.js");
const sentry_js_1 = require("../observability/sentry.js");
const afterCommit_js_1 = require("./afterCommit.js");
// Single shared pool — never create more than one.
exports.pool = new pg_1.Pool({
    connectionString: index_js_1.config.db.url,
    max: 20, // max connections in pool
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
});
exports.pool.on('error', (err) => {
    logger_js_1.logger.error({ err }, 'Unexpected error on idle database client');
    (0, sentry_js_1.captureError)(err, { kind: 'pgPoolIdle' });
});
// Convenience wrapper: run a single query from the pool
async function query(text, params) {
    const start = Date.now();
    const result = await exports.pool.query(text, params);
    const duration = Date.now() - start;
    logger_js_1.logger.debug({ query: text, duration, rows: result.rowCount }, 'Executed query');
    return result;
}
// Convenience wrapper: run multiple queries in a transaction
async function withTransaction(fn) {
    const client = await exports.pool.connect();
    try {
        await client.query('BEGIN');
        (0, afterCommit_js_1.beginAfterCommit)(client);
        const result = await fn(client);
        await client.query('COMMIT');
        (0, afterCommit_js_1.flushAfterCommit)(client);
        return result;
    }
    catch (err) {
        (0, afterCommit_js_1.discardAfterCommit)(client);
        await client.query('ROLLBACK');
        throw err;
    }
    finally {
        client.release();
    }
}
/**
 * Cheap liveness probe for GET /health: SELECT 1, failing after `timeoutMs`
 * so a hung pool answers 503 quickly instead of hanging the monitor.
 */
async function pingDatabase(timeoutMs = 2000) {
    let timer;
    const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(false), timeoutMs); });
    const ping = exports.pool.query('SELECT 1').then(() => true, () => false);
    try {
        return await Promise.race([ping, timeout]);
    }
    finally {
        clearTimeout(timer);
    }
}
// Health check — used on startup and by health endpoint
async function checkDatabaseConnection() {
    const result = await query('SELECT NOW()');
    logger_js_1.logger.info({ time: result.rows[0].now }, 'Database connection verified');
}
//# sourceMappingURL=pool.js.map