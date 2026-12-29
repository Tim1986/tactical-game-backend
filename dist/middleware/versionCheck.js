"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.compareVersions = compareVersions;
exports.requireAppVersion = requireAppVersion;
const index_js_1 = require("../config/index.js");
const response_js_1 = require("../utils/response.js");
/** Compare dotted numeric versions. Returns <0 if a<b, 0 if equal, >0 if a>b; NaN if either is malformed. */
function compareVersions(a, b) {
    const pa = a.trim().split('.'), pb = b.trim().split('.');
    if (![...pa, ...pb].every((p) => /^\d+$/.test(p)))
        return NaN;
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const d = Number(pa[i] ?? 0) - Number(pb[i] ?? 0);
        if (d !== 0)
            return d;
    }
    return 0;
}
/** Owner 12-22: REQUIRED_APP_VERSION is a minimum. Older (or missing/malformed) clients are refused; newer pass. */
function requireAppVersion(req, res, next) {
    const required = index_js_1.config.game.requiredAppVersion;
    if (!required) {
        next();
        return;
    }
    const clientVersion = req.headers['x-app-version'];
    const cmp = clientVersion ? compareVersions(clientVersion, required) : NaN;
    if (!(cmp >= 0)) {
        response_js_1.Errors.upgradeRequired(res, required);
        return;
    }
    next();
}
//# sourceMappingURL=versionCheck.js.map