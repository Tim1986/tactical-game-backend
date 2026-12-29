"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.skinRouter = void 0;
const express_1 = require("express");
const auth_js_1 = require("../middleware/auth.js");
const response_js_1 = require("../utils/response.js");
const skinEarnService_js_1 = require("../services/skinEarnService.js");
/**
 * GET /skins/earned  online-play skin progress for this account (MODEL-9):
 * { matchesPerSkin, countedMatches, perClass: { <classSlug>: { counted, earned, nextIn } } }.
 * The app maps `earned` to concrete skins (it knows which art exists).
 */
exports.skinRouter = (0, express_1.Router)();
exports.skinRouter.use(auth_js_1.requireAuth);
exports.skinRouter.get('/earned', async (req, res) => {
    (0, response_js_1.sendSuccess)(res, await (0, skinEarnService_js_1.getSkinEarning)(req.user.id));
});
//# sourceMappingURL=skins.js.map