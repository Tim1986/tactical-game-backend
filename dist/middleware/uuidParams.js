"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isUuid = exports.UUID_RE = void 0;
exports.guardUuidParams = guardUuidParams;
const response_js_1 = require("../utils/response.js");
/** RFC 4122-shaped (any version): what Postgres accepts for a uuid column. */
exports.UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v) => typeof v === 'string' && exports.UUID_RE.test(v);
exports.isUuid = isUuid;
/**
 * AUD-A29: route params that hit a uuid column must be uuids, or Postgres throws
 * `invalid input syntax for type uuid` and the client gets a 500. Registers
 * router.param guards so every route using `:name` answers 400 instead.
 */
function guardUuidParams(router, ...names) {
    for (const name of names) {
        router.param(name, (req, res, next, value) => {
            if (!(0, exports.isUuid)(value)) {
                (0, response_js_1.sendError)(res, 400, 'INVALID_ID', `Invalid ${name}`);
                return;
            }
            next();
        });
    }
}
//# sourceMappingURL=uuidParams.js.map