"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.errorHandler = errorHandler;
exports.notFoundHandler = notFoundHandler;
const logger_js_1 = require("../utils/logger.js");
const response_js_1 = require("../utils/response.js");
const sentry_js_1 = require("../observability/sentry.js");
function errorHandler(err, req, res, 
// Express requires all 4 params even if next is unused
_next) {
    // body-parser errors: client fault. Answer 400/413 without Sentry and never log err.body (audit S3).
    const type = err?.type;
    if (type === 'entity.parse.failed' || type === 'entity.too.large') {
        const tooLarge = type === 'entity.too.large';
        logger_js_1.logger.warn({ path: req.path, method: req.method, type }, 'Rejected request body');
        res.status(tooLarge ? 413 : 400).json({
            success: false,
            error: { code: tooLarge ? 'PAYLOAD_TOO_LARGE' : 'INVALID_JSON', message: tooLarge ? 'Request body too large' : 'Malformed JSON body' },
        });
        return;
    }
    logger_js_1.logger.error({ err, path: req.path, method: req.method }, 'Unhandled error');
    (0, sentry_js_1.captureError)(err, { path: req.path, method: req.method });
    if (res.headersSent)
        return;
    response_js_1.Errors.internal(res);
}
function notFoundHandler(req, res) {
    res.status(404).json({
        success: false,
        error: {
            code: 'NOT_FOUND',
            message: `Route not found: ${req.method} ${req.path}`,
        },
    });
}
//# sourceMappingURL=errorHandler.js.map