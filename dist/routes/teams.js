"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.teamRouter = void 0;
const express_1 = require("express");
const zod_1 = require("zod");
const teamService = __importStar(require("../services/teamService.js"));
const userService = __importStar(require("../services/userService.js"));
const auth_js_1 = require("../middleware/auth.js");
const response_js_1 = require("../utils/response.js");
const fableTeams_js_1 = require("../config/fableTeams.js");
const boardUtils_js_1 = require("../game/boardUtils.js");
const uuidParams_js_1 = require("../middleware/uuidParams.js");
exports.teamRouter = (0, express_1.Router)();
(0, uuidParams_js_1.guardUuidParams)(exports.teamRouter, 'id'); // AUD-A29: bad ids answer 400, not a pg 500
exports.teamRouter.use(auth_js_1.requireAuth);
// ---------------------------------------------------------------
// Input schemas
// ---------------------------------------------------------------
// x max is 2, not 3: the deployment zone is the left three COLUMNS (x 0–2), which
// is what the team builder enforces and what planPlacement()/mirrorPlacement()
// assume. Accepting x=3 let an API caller save a team deployed mid-board — and a
// mirrored P2 team at x=4, right on the human zone's edge.
// The zone rule and the board's SHAPE are separate constraints. x<=2 alone still
// admitted (0,0) and (0,7) — two of the four removed corner tiles — so a saved
// team could deploy a unit onto a tile the board does not have (QA F-20).
const PlacementSchema = zod_1.z.array(zod_1.z.object({ x: zod_1.z.number().int().min(0).max(2), y: zod_1.z.number().int().min(0).max(7) })
    .refine(p => !(0, boardUtils_js_1.isCorner)(p.x, p.y), { message: 'placement cannot be a removed corner tile' })).length(4).optional();
const UnitCustomizationSchema = zod_1.z.object({
    specialSlug: zod_1.z.string(),
    passiveSlug: zod_1.z.string().nullable(),
    // Cosmetic passthrough. Bounded so a hostile client cannot store arbitrary
    // data on a team it will hand to another player's client, but deliberately
    // NOT checked against "does this set exist / is it complete" — art ships on
    // the client's own release cadence, and an unknown set must degrade to the
    // default rather than make a team unsaveable on an older build.
    skinSetNum: zod_1.z.number().int().min(1).max(99).optional(),
});
const CreateTeamSchema = zod_1.z.object({
    name: zod_1.z.string().min(1).max(40),
    unitIds: zod_1.z.array(zod_1.z.string().uuid()).length(4, 'Team must have exactly 4 units'),
    placement: PlacementSchema,
    unitCustomizations: zod_1.z.array(UnitCustomizationSchema).length(4).optional(),
});
const UpdateTeamSchema = zod_1.z.object({
    name: zod_1.z.string().min(1).max(40).optional(),
    unitIds: zod_1.z.array(zod_1.z.string().uuid()).length(4).optional(),
    placement: PlacementSchema,
    unitCustomizations: zod_1.z.array(UnitCustomizationSchema).length(4).optional(),
});
// Helper to get account level for the current user
async function getAccountLevel(userId) {
    const me = await userService.getMe(userId);
    return me?.accountLevel ?? 1;
}
// ---------------------------------------------------------------
// GET /teams
// ---------------------------------------------------------------
exports.teamRouter.get('/', async (req, res) => {
    const teams = await teamService.getUserTeams(req.user.id);
    (0, response_js_1.sendSuccess)(res, { teams });
});
// ---------------------------------------------------------------
// GET /teams/fable — Fable's own rosters, for the "Fable's Own Roster"
// picker. Static config, not user data, so no per-user query. Declared
// before any '/:id' route so 'fable' is never read as an id.
// ---------------------------------------------------------------
exports.teamRouter.get('/fable', async (_req, res) => {
    (0, response_js_1.sendSuccess)(res, {
        teams: fableTeams_js_1.FABLE_TEAMS.map((t) => ({
            id: t.id,
            name: t.name,
            style: t.style,
            slugs: t.slugs,
        })),
    });
});
// ---------------------------------------------------------------
// POST /teams
// ---------------------------------------------------------------
exports.teamRouter.post('/', async (req, res) => {
    const parsed = CreateTeamSchema.safeParse(req.body);
    if (!parsed.success) {
        response_js_1.Errors.validation(res, 'Invalid team data', parsed.error.flatten());
        return;
    }
    const accountLevel = await getAccountLevel(req.user.id);
    try {
        const team = await teamService.createTeam({
            ...parsed.data,
            userId: req.user.id,
            accountLevel,
        });
        (0, response_js_1.sendSuccess)(res, { team }, 201);
    }
    catch (err) {
        if (err instanceof teamService.TeamValidationError) {
            response_js_1.Errors.validation(res, err.message);
            return;
        }
        throw err;
    }
});
// ---------------------------------------------------------------
// PUT /teams/:id
// ---------------------------------------------------------------
exports.teamRouter.put('/:id', async (req, res) => {
    const parsed = UpdateTeamSchema.safeParse(req.body);
    if (!parsed.success) {
        response_js_1.Errors.validation(res, 'Invalid team data', parsed.error.flatten());
        return;
    }
    const accountLevel = await getAccountLevel(req.user.id);
    try {
        const team = await teamService.updateTeam({
            teamId: req.params.id,
            userId: req.user.id,
            accountLevel,
            ...parsed.data,
        });
        (0, response_js_1.sendSuccess)(res, { team });
    }
    catch (err) {
        if (err instanceof teamService.TeamNotFoundError) {
            response_js_1.Errors.notFound(res, 'Team');
            return;
        }
        if (err instanceof teamService.TeamValidationError) {
            response_js_1.Errors.validation(res, err.message);
            return;
        }
        throw err;
    }
});
// ---------------------------------------------------------------
// DELETE /teams/:id
// ---------------------------------------------------------------
exports.teamRouter.delete('/:id', async (req, res) => {
    try {
        await teamService.deleteTeam(req.params.id, req.user.id);
        (0, response_js_1.sendSuccess)(res, { message: 'Team deleted' });
    }
    catch (err) {
        if (err instanceof teamService.TeamNotFoundError) {
            response_js_1.Errors.notFound(res, 'Team');
            return;
        }
        throw err;
    }
});
//# sourceMappingURL=teams.js.map