"use strict";
/**
 * rulebookSpec.ts — executable checks for every rule in rulebook.ts.
 *
 * Each check is keyed by a rule id and throws on failure (plain assertions,
 * no test-framework dependency). Thin wrappers run this battery in BOTH
 * repos:
 *   - backend/tests/rulebook.test.ts        (server engine)
 *   - mobile/tests/rulebook.test.ts         (mobile/engine synced copy)
 * The backend wrapper also meta-checks that every rule id in rulebook.ts
 * has at least one check here — a rule without a test fails CI.
 *
 * Keep checks BEHAVIORAL: drive the same public entry points the game uses
 * (processTurn, executeAbility, reachableFrom, buildUnitInstance), so a
 * regression anywhere in the pipeline trips the rule.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.RULE_CHECKS = void 0;
exports.runRulebookChecks = runRulebookChecks;
const turnProcessor_js_1 = require("./turnProcessor.js");
const abilityExecutor_js_1 = require("./abilityExecutor.js");
const abilityExecutor_js_2 = require("./abilityExecutor.js");
const winCondition_js_1 = require("./winCondition.js");
const boardUtils_js_1 = require("./boardUtils.js");
const geometry_js_1 = require("../ai/geometry.js");
const initialState_js_1 = require("./initialState.js");
const teamLoadout_js_1 = require("./teamLoadout.js");
const gameData_js_1 = require("../config/gameData.js");
const runtime_js_1 = require("../campaigns/runtime.js");
const sealeddeep_js_1 = require("../campaigns/sealeddeep.js");
const abilityOverrides_js_1 = require("./abilityOverrides.js");
const abilityExecutor_js_3 = require("./abilityExecutor.js");
const defaultData_js_1 = require("../ai/defaultData.js");
const boardUtils_js_2 = require("./boardUtils.js");
const encounterFlow_js_1 = require("./encounterFlow.js");
// defaultData's UnitDefinition is the slim AI-facing shape; buildUnitInstance
// wants the full one. The fields it reads all exist on both.
const defOf = (slug) => defaultData_js_1.DEFAULT_UNITS[slug];
// ─── Assertion + fixture helpers ─────────────────────────────────────────────
function assert(cond, msg) {
    if (!cond)
        throw new Error(`Assertion failed: ${msg}`);
}
function assertThrows(fn, match, msg) {
    try {
        fn();
    }
    catch (e) {
        const m = e instanceof Error ? e.message : String(e);
        assert(m.toLowerCase().includes(match.toLowerCase()), `${msg} — threw "${m}", expected message containing "${match}"`);
        return;
    }
    throw new Error(`Assertion failed: ${msg} — expected an error, none thrown`);
}
const P1 = 'player-one';
const P2 = 'player-two';
let _seq = 0;
function mkUnit(owner, x, y, over = {}) {
    return {
        instanceId: `u${++_seq}`, definitionSlug: 'fighter', ownerPlayerId: owner,
        position: { x, y }, currentHealth: 100, maxHealth: 100,
        armorClass: 6, // dodge 0% — checks opt into dodge explicitly
        movementRange: 3, abilities: ['test_hit'], passives: [],
        isAlive: true, hasMovedThisTurn: false, hasActedThisTurn: false,
        cooldowns: { test_hit: 0 }, statusEffects: [],
        ...over,
    };
}
/** Legacy (no-initiative) state: processTurn runs actions directly for the submitter. */
function mkLegacyState(units, active = P1) {
    return {
        board: { width: 8, height: 8 }, units, turnNumber: 1, roundNumber: 1,
        activePlayerId: active, phase: 'action',
    };
}
/** Round-2+ initiative state: fixed order, activeUnitId = order[slot]. */
function mkInitiativeState(units, order, slot = 0) {
    const active = units.find((u) => u.instanceId === order[slot]);
    return {
        board: { width: 8, height: 8 }, units, turnNumber: 9, roundNumber: 2,
        activePlayerId: active?.ownerPlayerId ?? P1, phase: 'action',
        initiative: { order, slot, round1FirstPlayerId: P1, activeUnitId: order[slot], isRound1: false },
    };
}
function mkAbility(over = {}) {
    return {
        id: 'ab-test', slug: 'test_hit', name: 'Test Hit', description: '',
        targetingType: 'single', range: 8, areaRadius: 0, cooldownTurns: 0,
        effects: [{ type: 'damage', formula: 'flat', value: 10 }],
        ...over,
    };
}
function cast(ability, caster, target, allUnits, pushDestination) {
    const events = [];
    const state = mkLegacyState(allUnits ?? [caster, target]);
    (0, abilityExecutor_js_1.executeAbility)({ state, caster, targetPosition: target.position, ability, events, pushDestination });
    return events;
}
/** Cast at a bare TILE rather than at a unit — placed AoEs, rings, leaps. */
function castAt(ability, caster, targetPosition, allUnits) {
    const events = [];
    (0, abilityExecutor_js_1.executeAbility)({ state: mkLegacyState(allUnits), caster, targetPosition, ability, events });
    return events;
}
const has = (u, slug) => u.statusEffects.some((se) => se.slug === slug);
const at = (list, x, y) => list.some((p) => p.x === x && p.y === y);
// ─── The battery ─────────────────────────────────────────────────────────────
exports.RULE_CHECKS = [
    // ── BRD ────────────────────────────────────────────────────────────────────
    {
        rule: 'BRD-1', name: 'board is 8×8 minus 4 corners = 60 tiles; corners and off-board are illegal',
        run: () => {
            let count = 0;
            for (let x = 0; x < 8; x++)
                for (let y = 0; y < 8; y++)
                    if ((0, boardUtils_js_1.isInBounds)({ x, y }))
                        count++;
            assert(count === 60, `expected 60 playable tiles, got ${count}`);
            for (const c of [[0, 0], [0, 7], [7, 0], [7, 7]]) {
                assert(!(0, boardUtils_js_1.isInBounds)({ x: c[0], y: c[1] }), `corner (${c[0]},${c[1]}) must be out of bounds`);
                assert((0, boardUtils_js_1.isCorner)(c[0], c[1]) && (0, geometry_js_1.isCorner)(c[0], c[1]), 'boardUtils.isCorner and geometry.isCorner must agree');
            }
            assert(!(0, boardUtils_js_1.isInBounds)({ x: -1, y: 3 }) && !(0, boardUtils_js_1.isInBounds)({ x: 8, y: 3 }), 'off-board tiles out of bounds');
            // a corner is never reachable nor on a path
            const u = mkUnit(P1, 1, 0);
            assert(!at((0, geometry_js_1.reachableFrom)(u.position, u, [u], 4), 0, 0), 'removed corner must never be reachable');
        },
    },
    {
        rule: 'BRD-2', name: 'cannot end a move on any occupied tile',
        run: () => {
            const mover = mkUnit(P1, 1, 1);
            const ally = mkUnit(P1, 2, 1);
            const enemy = mkUnit(P2, 1, 2);
            const state = mkLegacyState([mover, ally, enemy]);
            for (const dest of [ally.position, enemy.position]) {
                assertThrows(() => (0, turnProcessor_js_1.processTurn)(state, [{ type: 'MOVE', unitInstanceId: mover.instanceId, destination: dest }, { type: 'END_TURN' }], P1, P1, P2, new Map()), 'occupied', `move onto occupied tile (${dest.x},${dest.y}) must be rejected`);
            }
        },
    },
    // ── TRN ────────────────────────────────────────────────────────────────────
    {
        rule: 'TRN-1', name: 'round 1 alternating commits build the initiative order',
        run: () => {
            const state = mkRound1State();
            // First player commits one unit with a hold-position move; turn passes to the other player.
            const first = state.activePlayerId;
            const unit = state.units.find((u) => u.ownerPlayerId === first);
            const r = (0, turnProcessor_js_1.processTurn)(state, [{ type: 'MOVE', unitInstanceId: unit.instanceId, destination: unit.position }, { type: 'END_TURN' }], first, P1, P2, new Map());
            assert(r.updatedState.initiative.order[0] === unit.instanceId, 'committed unit must be first in initiative order');
            assert(r.updatedState.activePlayerId !== first, 'after a round-1 commit the other player is up');
        },
    },
    {
        rule: 'TRN-2', name: 'round 1 bare pass is illegal while a unit can still commit',
        run: () => {
            const state = mkRound1State();
            assertThrows(() => (0, turnProcessor_js_1.processTurn)(state, [{ type: 'END_TURN' }], state.activePlayerId, P1, P2, new Map()), 'commit', 'bare END_TURN in round 1 must be rejected');
        },
    },
    {
        rule: 'TRN-2', name: 'round 1: an all-frozen player is auto-skipped inside the previous submit',
        run: () => {
            // P2's whole side is frozen before round 1 begins. P1 commits normally;
            // the engine must skip P2's commit turns automatically — activePlayerId
            // returns to P1 after every P1 submit, P2 never receives a turn, and the
            // frozen units still land in the initiative order with ticked durations
            // (TRN-6: the skipped turn is not free).
            let state = mkRound1State();
            for (const u of state.units) {
                if (u.ownerPlayerId === P2)
                    u.statusEffects.push({ slug: 'frozen', turnsRemaining: 9, stacks: 1, sourceUnitInstanceId: u.instanceId });
            }
            let skips = 0;
            for (let i = 0; i < 4; i++) {
                assert(state.activePlayerId === P1, `P1 must hold every round-1 commit turn (iteration ${i})`);
                const committed = new Set(state.initiative.order);
                const unit = state.units.find((u) => u.ownerPlayerId === P1 && !committed.has(u.instanceId));
                const r = (0, turnProcessor_js_1.processTurn)(state, [{ type: 'MOVE', unitInstanceId: unit.instanceId, destination: unit.position }, { type: 'END_TURN' }], P1, P1, P2, new Map());
                skips += r.events.filter((e) => e.type === 'TURN_SKIPPED').length;
                state = r.updatedState;
            }
            assert(skips >= 4, `every P2 commit must appear as a TURN_SKIPPED event (saw ${skips})`);
            assert(!state.initiative.isRound1, 'round 1 must complete without P2 ever acting');
            assert(state.initiative.order.length === 8, 'all 8 units (4 frozen) must be in the final order');
            const p2Frozen = state.units.filter((u) => u.ownerPlayerId === P2);
            assert(p2Frozen.every((u) => u.statusEffects.some((se) => se.slug === 'frozen' && se.turnsRemaining < 9)), 'skipped frozen units must have TICKED durations — the skip is not free');
        },
    },
    {
        rule: 'TRN-3', name: 'after round 1 the order interleaves first player at 1,3,5,7 and stays fixed',
        run: () => {
            let state = mkRound1State();
            const firstPlayer = state.initiative.round1FirstPlayerId;
            for (let i = 0; i < 8; i++) {
                const pid = state.activePlayerId;
                const committed = new Set(state.initiative.order);
                const unit = state.units.find((u) => u.ownerPlayerId === pid && !committed.has(u.instanceId));
                state = (0, turnProcessor_js_1.processTurn)(state, [{ type: 'MOVE', unitInstanceId: unit.instanceId, destination: unit.position }, { type: 'END_TURN' }], pid, P1, P2, new Map()).updatedState;
            }
            const init = state.initiative;
            assert(!init.isRound1 && init.order.length === 8, 'all 8 commits must end round 1');
            const ownerOf = (id) => state.units.find((u) => u.instanceId === id).ownerPlayerId;
            for (let i = 0; i < 8; i++) {
                const expected = i % 2 === 0 ? firstPlayer : (firstPlayer === P1 ? P2 : P1);
                assert(ownerOf(init.order[i]) === expected, `slot ${i} must belong to ${expected}`);
            }
            assert(init.activeUnitId === init.order[0], 'round 2 starts at slot 0');
        },
    },
    {
        rule: 'TRN-4', name: 'a unit may move once and use one ability in the same turn',
        run: () => {
            const a = mkUnit(P1, 1, 1);
            const b = mkUnit(P2, 3, 1);
            const state = mkInitiativeState([a, b], [a.instanceId, b.instanceId]);
            const abilityMap = new Map([['test_hit', mkAbility({ isUnblockable: true })]]);
            const r = (0, turnProcessor_js_1.processTurn)(state, [
                { type: 'MOVE', unitInstanceId: a.instanceId, destination: { x: 2, y: 1 } },
                { type: 'USE_ABILITY', unitInstanceId: a.instanceId, abilitySlug: 'test_hit', target: b.position },
                { type: 'END_TURN' },
            ], P1, P1, P2, abilityMap);
            const target = r.updatedState.units.find((u) => u.instanceId === b.instanceId);
            assert(target.currentHealth === 90, 'move + ability in one turn must both apply');
        },
    },
    {
        rule: 'TRN-5', name: 'a dead unit has NO turn: silently passed over, costing no turn number and no log line',
        run: () => {
            const a = mkUnit(P1, 1, 1);
            const dead = mkUnit(P2, 2, 1, { isAlive: false, currentHealth: 0 });
            const c = mkUnit(P1, 3, 1);
            const d = mkUnit(P2, 4, 1);
            const state = mkInitiativeState([a, dead, c, d], [a.instanceId, dead.instanceId, c.instanceId, d.instanceId]);
            const before = state.turnNumber;
            const r = (0, turnProcessor_js_1.processTurn)(state, [{ type: 'END_TURN' }], P1, P1, P2, new Map());
            assert(r.updatedState.initiative.activeUnitId === c.instanceId, 'dead unit slot must be skipped');
            // Owner ruling 2026-08-28. The dead slot used to emit TURN_SKIPPED and
            // consume a turn number; by late game, and in campaigns where whole waves
            // lie dead, the log was mostly "defeated, turn skipped".
            assert(!r.events.some((e) => e.type === 'TURN_SKIPPED' && e.sourceUnitInstanceId === dead.instanceId), 'a dead unit must produce NO combat-log entry');
            assert(r.updatedState.turnNumber === before + 1, 'passing over a dead unit must cost no turn number — only the acting unit advances it');
        },
    },
    {
        rule: 'TRN-6', name: 'frozen slots are skipped; burning and durations still tick on the skipped turn',
        run: () => {
            const a = mkUnit(P1, 1, 1);
            const frozen = mkUnit(P2, 2, 1, {
                statusEffects: [
                    { slug: 'frozen', turnsRemaining: 1, stacks: 1, sourceUnitInstanceId: 'x' },
                    { slug: 'burning', turnsRemaining: 2, stacks: 1, sourceUnitInstanceId: 'x' },
                ],
            });
            const c = mkUnit(P1, 3, 1);
            const d = mkUnit(P2, 4, 1);
            const state = mkInitiativeState([a, frozen, c, d], [a.instanceId, frozen.instanceId, c.instanceId, d.instanceId]);
            const r = (0, turnProcessor_js_1.processTurn)(state, [{ type: 'END_TURN' }], P1, P1, P2, new Map());
            const f = r.updatedState.units.find((u) => u.instanceId === frozen.instanceId);
            assert(r.updatedState.initiative.activeUnitId === c.instanceId, 'frozen unit slot must be skipped');
            assert(f.currentHealth === 93, `burning must tick on the skipped turn (got HP ${f.currentHealth})`);
            assert(!has(f, 'frozen'), 'frozen duration must tick down on the skipped turn');
        },
    },
    {
        rule: 'TRN-7', name: 'charge is a second move as the action: once per turn, normal movement rules, available all rounds',
        run: () => {
            const a = mkUnit(P1, 1, 1);
            const b = mkUnit(P2, 7, 6);
            const ok = (0, turnProcessor_js_1.processTurn)(mkLegacyState([a, b]), [
                { type: 'MOVE', unitInstanceId: a.instanceId, destination: { x: 3, y: 1 } },
                { type: 'CHARGE', unitInstanceId: a.instanceId, destination: { x: 5, y: 1 } },
                { type: 'END_TURN' },
            ], P1, P1, P2, new Map());
            const moved = ok.updatedState.units.find((u) => u.instanceId === a.instanceId);
            assert(moved.position.x === 5 && moved.hasActedThisTurn, 'move + charge must reach 6 tiles and consume the action');
            assertThrows(() => (0, turnProcessor_js_1.processTurn)(mkLegacyState([mkUnit(P1, 1, 1), b]), [
                { type: 'CHARGE', unitInstanceId: 'u_x', destination: { x: 2, y: 1 } },
                { type: 'CHARGE', unitInstanceId: 'u_x', destination: { x: 3, y: 1 } },
                { type: 'END_TURN' },
            ], P1, P1, P2, new Map()), 'once', 'two charges in one turn must be rejected');
            // charge is available in round 11 (no longer restricted to first 10 rounds)
            const a2 = mkUnit(P1, 1, 1);
            const b2 = mkUnit(P2, 7, 6);
            const late = mkInitiativeState([a2, b2], [a2.instanceId, b2.instanceId], 0);
            late.roundNumber = 11;
            late.turnNumber = 81;
            const lateOk = (0, turnProcessor_js_1.processTurn)(late, [
                { type: 'CHARGE', unitInstanceId: a2.instanceId, destination: { x: 2, y: 1 } },
                { type: 'END_TURN' },
            ], P1, P1, P2, new Map());
            assert(lateOk.updatedState.units.find(u => u.instanceId === a2.instanceId).position.x === 2, 'charge must be allowed in round 11');
            // charge respects enemy blocking like a normal move
            const walled = mkUnit(P1, 0, 3, { movementRange: 2 });
            const wall1 = mkUnit(P2, 0, 4);
            const wall2 = mkUnit(P2, 1, 3);
            const wall3 = mkUnit(P2, 1, 4);
            assertThrows(() => (0, turnProcessor_js_1.processTurn)(mkLegacyState([walled, wall1, wall2, wall3]), [
                { type: 'CHARGE', unitInstanceId: walled.instanceId, destination: { x: 0, y: 5 } },
                { type: 'END_TURN' },
            ], P1, P1, P2, new Map()), 'reachable', 'charge through an enemy wall must be rejected');
        },
    },
    // ── MOV ────────────────────────────────────────────────────────────────────
    {
        rule: 'MOV-1', name: 'movement is orthogonal steps; a diagonal costs 2',
        run: () => {
            const u = mkUnit(P1, 3, 3, { movementRange: 1 });
            const tiles = (0, geometry_js_1.reachableFrom)(u.position, u, [u], 1);
            assert(at(tiles, 4, 3) && at(tiles, 2, 3) && at(tiles, 3, 4) && at(tiles, 3, 2), 'all 4 orthogonal neighbors reachable at range 1');
            assert(!at(tiles, 4, 4), 'diagonal must NOT be reachable at range 1');
            const two = (0, geometry_js_1.reachableFrom)(u.position, u, [u], 2);
            assert(at(two, 4, 4), 'diagonal reachable at range 2 (costs 2 steps)');
        },
    },
    {
        rule: 'MOV-2', name: 'allies can be moved through but not landed on',
        run: () => {
            const u = mkUnit(P1, 0, 3, { movementRange: 2 });
            const ally = mkUnit(P1, 0, 4);
            const tiles = (0, geometry_js_1.reachableFrom)(u.position, u, [u, ally], 2);
            assert(at(tiles, 0, 5), 'tile beyond an ally must be reachable (pass through)');
            assert(!at(tiles, 0, 4), 'the ally tile itself must not be a destination');
        },
    },
    {
        rule: 'MOV-3', name: 'enemies block movement completely — no pass-through, and the client path never crosses one',
        run: () => {
            const u = mkUnit(P1, 0, 3, { movementRange: 2 });
            const enemy = mkUnit(P2, 0, 4);
            const tiles = (0, geometry_js_1.reachableFrom)(u.position, u, [u, enemy], 2);
            assert(!at(tiles, 0, 4), 'enemy tile must not be a destination');
            assert(!at(tiles, 0, 5), 'tile whose only path crosses an enemy must be unreachable');
            // The step-path used for movement animation must respect the same rule.
            const walled = mkUnit(P1, 0, 3, { movementRange: 6 });
            const w1 = mkUnit(P2, 0, 4);
            const w2 = mkUnit(P2, 1, 4);
            const w3 = mkUnit(P2, 1, 3);
            const path = (0, geometry_js_1.findPath)(walled.position, { x: 0, y: 6 }, walled, [walled, w1, w2, w3]);
            assert(path === null || path.every((p) => !(p.x === 0 && p.y === 4) && !(p.x === 1 && p.y === 4) && !(p.x === 1 && p.y === 3)), 'findPath must never route through an enemy tile');
            const open = (0, geometry_js_1.findPath)(u.position, { x: 2, y: 3 }, u, [u, enemy]);
            assert(open !== null && open.length === 2, 'findPath must find the open route');
        },
    },
    {
        rule: 'MOV-4', name: 'rooted blocks moving and charging, but not holding position or acting',
        run: () => {
            const rooted = () => mkUnit(P1, 1, 1, { statusEffects: [{ slug: 'rooted', turnsRemaining: 1, stacks: 1, sourceUnitInstanceId: 'x' }] });
            const b = mkUnit(P2, 2, 1);
            let u = rooted();
            assertThrows(() => (0, turnProcessor_js_1.processTurn)(mkLegacyState([u, b]), [
                { type: 'MOVE', unitInstanceId: u.instanceId, destination: { x: 2, y: 2 } }, { type: 'END_TURN' },
            ], P1, P1, P2, new Map()), 'rooted', 'rooted move must be rejected');
            u = rooted();
            assertThrows(() => (0, turnProcessor_js_1.processTurn)(mkLegacyState([u, b]), [
                { type: 'CHARGE', unitInstanceId: u.instanceId, destination: { x: 2, y: 2 } }, { type: 'END_TURN' },
            ], P1, P1, P2, new Map()), 'rooted', 'rooted charge must be rejected');
            u = rooted();
            const hold = (0, turnProcessor_js_1.processTurn)(mkLegacyState([u, b]), [
                { type: 'MOVE', unitInstanceId: u.instanceId, destination: u.position }, { type: 'END_TURN' },
            ], P1, P1, P2, new Map());
            assert(hold.success, 'rooted hold-position must be allowed');
            u = rooted();
            const act = (0, turnProcessor_js_1.processTurn)(mkLegacyState([u, b]), [
                { type: 'USE_ABILITY', unitInstanceId: u.instanceId, abilitySlug: 'test_hit', target: b.position }, { type: 'END_TURN' },
            ], P1, P1, P2, new Map([['test_hit', mkAbility({ isUnblockable: true })]]));
            assert(act.updatedState.units[1].currentHealth === 90, 'rooted unit must still be able to use abilities');
        },
    },
    {
        rule: 'MOV-5', name: 'a unit may move at most once per turn',
        run: () => {
            const u = mkUnit(P1, 1, 1);
            const b = mkUnit(P2, 6, 6);
            assertThrows(() => (0, turnProcessor_js_1.processTurn)(mkLegacyState([u, b]), [
                { type: 'MOVE', unitInstanceId: u.instanceId, destination: { x: 2, y: 1 } },
                { type: 'MOVE', unitInstanceId: u.instanceId, destination: { x: 3, y: 1 } },
                { type: 'END_TURN' },
            ], P1, P1, P2, new Map()), 'already moved', 'second move in one turn must be rejected');
        },
    },
    // ── DGE ────────────────────────────────────────────────────────────────────
    {
        rule: 'DGE-1', name: 'the stated AC range 8-12 matches the actual roster',
        run: () => {
            // DGE-1 tells the player "Each unit has an Armor Class (AC) between 8 and
            // 12". That is a claim about the CHASSIS TABLE, not about engine
            // behaviour, and until 2026-08-23 nothing checked it — the rule text
            // could quietly become a lie the next time a class was tuned.
            //
            // This is not hypothetical. The unit-info pip scale carried the same kind
            // of hardcoded bound (AC_MIN 13 / AC_MAX 17, left over from an older stat
            // table) and rotted silently: every class in the game displayed a single
            // armour pip because the real range had moved entirely below the constant.
            // A number shown to players must be derived from the data or asserted
            // against it. This asserts.
            const acs = Object.values(defaultData_js_1.DEFAULT_UNITS).map((d) => d.armorClass);
            const lo = Math.min(...acs), hi = Math.max(...acs);
            assert(lo === 8 && hi === 12, `DGE-1 says AC runs 8-12 but the roster spans ${lo}-${hi} — update the rule TEXT and any UI that hardcodes the range (see src/components/statPips.ts in mobile)`);
        },
    },
    {
        rule: 'DGE-1', name: 'AC-based hit chance: d20+5 vs AC; each attack rolls fresh',
        run: () => {
            // AC 6 → 0% dodge: must always hit
            const caster = mkUnit(P1, 1, 1);
            const noAc = mkUnit(P2, 2, 1, { armorClass: 6 });
            for (let i = 0; i < 20; i++)
                cast(mkAbility(), caster, noAc);
            assert(noAc.currentHealth === Math.max(0, 100 - 20 * 10), 'AC 6 target (0% dodge) must be hit every time');
            // AC 26 → 100% dodge: must never be hit over many attacks
            const fullAc = mkUnit(P2, 2, 1, { armorClass: 26 });
            for (let i = 0; i < 20; i++)
                cast(mkAbility(), caster, fullAc);
            assert(fullAc.currentHealth === 100, 'AC 26 target (100% dodge) must never be hit');
        },
    },
    {
        rule: 'DGE-2', name: 'unblockable abilities always hit',
        run: () => {
            const caster = mkUnit(P1, 1, 1);
            const t = mkUnit(P2, 2, 1, { armorClass: 26 });
            cast(mkAbility({ isUnblockable: true }), caster, t);
            assert(t.currentHealth === 90, 'unblockable must hit even maximum-AC target');
        },
    },
    {
        rule: 'DGE-3', name: 'attacks on an exposed unit always hit',
        run: () => {
            const caster = mkUnit(P1, 1, 1);
            const t = mkUnit(P2, 2, 1, {
                armorClass: 26,
                statusEffects: [{ slug: 'exposed', turnsRemaining: 2, stacks: 1, sourceUnitInstanceId: 'x' }],
            });
            cast(mkAbility(), caster, t);
            assert(t.currentHealth === 90, 'exposed target must always be hit');
        },
    },
    {
        rule: 'DGE-4', name: 'multi-hit applies each damage effect independently',
        run: () => {
            const caster = mkUnit(P1, 1, 1);
            const t = mkUnit(P2, 2, 1);
            const twin = mkAbility({
                isMultiHit: true,
                effects: [
                    { type: 'damage', formula: 'flat', value: 9 },
                    { type: 'damage', formula: 'flat', value: 8 },
                ],
            });
            cast(twin, caster, t);
            assert(t.currentHealth === 83, `both hits must land (got HP ${t.currentHealth})`);
            // The check above builds its OWN ability with isMultiHit hard-coded, so it
            // passed even while DEFAULT_ABILITIES silently dropped the flag and every
            // offline/AI Twin Strike ran down the single-hit path (one roll for both
            // daggers). Assert the flag survives the real gameData → AbilityDefinition
            // conversion, and that the shipped ability actually rolls twice.
            const realTwin = defaultData_js_1.DEFAULT_ABILITIES.find((a) => a.slug === 'twin');
            assert(realTwin, 'twin must exist in DEFAULT_ABILITIES');
            assert(realTwin.isMultiHit === true, 'shipped Twin Strike must carry isMultiHit through defaultData');
            const atk = mkUnit(P1, 1, 1);
            const def = mkUnit(P2, 2, 1, { armorClass: 12 }); // AC > 6 so a dodge roll is actually made
            const state = mkLegacyState([atk, def]);
            state.rollLog = [];
            const events = [];
            (0, abilityExecutor_js_1.executeAbility)({ state, caster: atk, targetPosition: def.position, ability: realTwin, events });
            const resolved = events.filter((e) => e.type === 'DAMAGE_DEALT' || e.type === 'DODGED').length;
            assert(state.rollLog.length === resolved && resolved === 2, `Twin Strike must roll once per blow — got ${state.rollLog.length} roll(s) for ${resolved} resolution(s)`);
        },
    },
    {
        rule: 'DGE-5', name: 'a shield negates the next hit (even unblockable) and is consumed; multi-hit loses only its first hit',
        run: () => {
            const caster = mkUnit(P1, 1, 1);
            const shielded = () => mkUnit(P2, 2, 1, {
                statusEffects: [{ slug: 'shielded', turnsRemaining: 99, stacks: 1, sourceUnitInstanceId: 'x' }],
            });
            let t = shielded();
            const ev = cast(mkAbility({ isUnblockable: true }), caster, t);
            assert(t.currentHealth === 100 && !has(t, 'shielded'), 'shield must absorb an unblockable hit and be consumed');
            assert(ev.some((e) => e.type === 'SHIELD_ABSORBED'), 'absorption must emit SHIELD_ABSORBED');
            t = shielded();
            cast(mkAbility({
                isMultiHit: true, isUnblockable: true,
                effects: [
                    { type: 'damage', formula: 'flat', value: 9 },
                    { type: 'damage', formula: 'flat', value: 8 },
                ],
            }), caster, t);
            assert(t.currentHealth === 92 && !has(t, 'shielded'), 'shield must absorb only the FIRST hit of a multi-hit');
            // The absorbed hit takes its whole payload with it: a status carried by
            // the same damaging attack (Pinning Shot's root) must NOT land.
            t = shielded();
            cast(mkAbility({
                effects: [
                    { type: 'damage', formula: 'flat', value: 7 },
                    { type: 'apply_status', statusSlug: 'rooted', stacks: 1, durationTurns: 2 },
                ],
            }), caster, t);
            assert(t.currentHealth === 100 && !has(t, 'rooted') && !has(t, 'shielded'), 'a status on an absorbed damaging hit must be negated with it (no damage, no root, shield spent)');
            // ⚠ THE ATTACK MUST LAND FIRST (owner ruling 2026-08-28). A shielded unit
            // dodges like any other, so a MISS never touches the shield. Before this,
            // the shield resolved ahead of the roll — which made any attack on a
            // shielded unit functionally unblockable and let a player strip a Warded
            // target with their cheapest attack at no risk.
            // armorClass 26 = 100% dodge, so this is deterministic, not a 70% flake.
            const dodgy = mkUnit(P2, 2, 1, {
                armorClass: 26,
                statusEffects: [{ slug: 'shielded', turnsRemaining: 99, stacks: 1, sourceUnitInstanceId: 'x' }],
            });
            const evMiss = cast(mkAbility({}), caster, dodgy);
            assert(has(dodgy, 'shielded'), 'a DODGED attack must leave the shield standing');
            assert(dodgy.currentHealth === 100, 'a dodged attack deals no damage');
            assert(evMiss.some((e) => e.type === 'DODGED'), 'the dodge must be reported as a dodge, not an absorption');
            assert(!evMiss.some((e) => e.type === 'SHIELD_ABSORBED'), 'a dodged attack must not spend the shield');
        },
    },
    {
        rule: 'DGE-7', name: 'luck scores each roll by how unlikely it was, cancels between the sides, and never feeds back',
        run: () => {
            // 100% dodge and 0% dodge give deterministic outcomes, so the two ends of
            // the formula can be checked without touching Math.random.
            const caster = mkUnit(P1, 1, 1);
            const near = (a, b) => Math.abs(a - b) < 1e-9;
            // A CERTAIN miss (dodge 1.0): the attacker forfeits the 0% it was owed,
            // so nothing is lost — expected and actual agree exactly.
            const dodger = mkUnit(P2, 2, 1, { armorClass: 26 });
            const s1 = mkLegacyState([caster, dodger]);
            (0, abilityExecutor_js_1.executeAbility)({ state: s1, caster, targetPosition: dodger.position, ability: mkAbility({}), events: [] });
            assert(near(s1.luck?.[P1] ?? 0, 0), 'a miss that was certain to miss costs the attacker nothing');
            assert(near(s1.luck?.[P2] ?? 0, 0), 'and gains the target nothing');
            // Dodge 30% (AC 12): a landed hit is worth exactly the 0.30 it beat.
            const ac12 = mkUnit(P2, 2, 1, { armorClass: 12 });
            const s2 = mkLegacyState([caster, ac12]);
            const realRandom = Math.random;
            Math.random = () => 0.999; // above the miss chance -> hit
            try {
                (0, abilityExecutor_js_1.executeAbility)({ state: s2, caster, targetPosition: ac12.position, ability: mkAbility({}), events: [] });
            }
            finally {
                Math.random = realRandom;
            }
            assert(near(s2.luck?.[P1] ?? 0, (0, abilityExecutor_js_1.missChanceOf)(12)), 'a hit is worth the dodge chance it beat');
            assert(near((s2.luck?.[P1] ?? 0) + (s2.luck?.[P2] ?? 0), 0), 'the two sides must always cancel');
            assert(s2.luckRolls === 1, 'the roll count must track the rolls scored');
            // No roll, no luck: an unblockable hit involves no chance at all.
            const s3 = mkLegacyState([caster, mkUnit(P2, 2, 1, { armorClass: 12 })]);
            (0, abilityExecutor_js_1.executeAbility)({ state: s3, caster, targetPosition: { x: 2, y: 1 },
                ability: mkAbility({ isUnblockable: true }), events: [] });
            assert(s3.luck === undefined, 'an unblockable attack rolls nothing and scores nothing');
            // A record, not a correction: a lopsided score must not alter an outcome.
            const loaded = mkLegacyState([caster, mkUnit(P2, 2, 1, { armorClass: 26 })]);
            loaded.luck = { [P1]: -99, [P2]: 99 };
            const evLoaded = [];
            (0, abilityExecutor_js_1.executeAbility)({ state: loaded, caster, targetPosition: { x: 2, y: 1 }, ability: mkAbility({}), events: evLoaded });
            assert(evLoaded.some((e) => e.type === 'DODGED'), 'a 100% dodge must still dodge no matter how unlucky the attacker has been — luck never smooths');
        },
    },
    {
        rule: 'DGE-6', name: 'non-damaging abilities always land',
        run: () => {
            const caster = mkUnit(P1, 1, 1);
            const t = mkUnit(P2, 2, 1, { armorClass: 26, currentHealth: 50 });
            const ev = cast(mkAbility({ effects: [{ type: 'heal', formula: 'flat', value: 20 }] }), caster, t);
            assert(t.currentHealth === 70, 'heal must land on a max-AC target');
            assert(!ev.some((e) => e.type === 'ATTACK_MISSED'), 'no miss event for a non-damaging ability');
        },
    },
    // ── ABL ────────────────────────────────────────────────────────────────────
    {
        rule: 'ABL-1', name: 'one ability per turn; cooldown blocks reuse and ticks down each of the unit\'s turns',
        run: () => {
            const u = mkUnit(P1, 1, 1);
            const b = mkUnit(P2, 2, 1);
            const map = new Map([['test_hit', mkAbility({ isUnblockable: true, cooldownTurns: 2 })]]);
            assertThrows(() => (0, turnProcessor_js_1.processTurn)(mkLegacyState([u, b]), [
                { type: 'USE_ABILITY', unitInstanceId: u.instanceId, abilitySlug: 'test_hit', target: b.position },
                { type: 'USE_ABILITY', unitInstanceId: u.instanceId, abilitySlug: 'test_hit', target: b.position },
                { type: 'END_TURN' },
            ], P1, P1, P2, map), 'already used', 'second ability in one turn must be rejected');
            const u2 = mkUnit(P1, 1, 1);
            const r = (0, turnProcessor_js_1.processTurn)(mkLegacyState([u2, mkUnit(P2, 2, 1)]), [
                { type: 'USE_ABILITY', unitInstanceId: u2.instanceId, abilitySlug: 'test_hit', target: { x: 2, y: 1 } },
                { type: 'END_TURN' },
            ], P1, P1, P2, map);
            const after = r.updatedState.units[0];
            assert(after.cooldowns['test_hit'] === 2, 'cooldown must be set on use');
            const onCd = mkUnit(P1, 1, 1, { cooldowns: { test_hit: 2 } });
            assertThrows(() => (0, turnProcessor_js_1.processTurn)(mkLegacyState([onCd, mkUnit(P2, 2, 1)]), [
                { type: 'USE_ABILITY', unitInstanceId: onCd.instanceId, abilitySlug: 'test_hit', target: { x: 2, y: 1 } },
                { type: 'END_TURN' },
            ], P1, P1, P2, map), 'cooldown', 'ability on cooldown must be rejected');
            (0, abilityExecutor_js_2.tickUnitCooldowns)(after);
            const cdAfterTick = after.cooldowns['test_hit'];
            assert(cdAfterTick === 1, 'cooldown must tick down by 1 per own turn');
        },
    },
    {
        rule: 'ABL-2', name: 'ability range is Manhattan distance (diagonal counts as 2)',
        run: () => {
            const u = mkUnit(P1, 1, 1);
            const diag = mkUnit(P2, 2, 2);
            const map = new Map([['test_hit', mkAbility({ isUnblockable: true, range: 1 })]]);
            assertThrows(() => (0, turnProcessor_js_1.processTurn)(mkLegacyState([u, diag]), [
                { type: 'USE_ABILITY', unitInstanceId: u.instanceId, abilitySlug: 'test_hit', target: diag.position },
                { type: 'END_TURN' },
            ], P1, P1, P2, map), 'range', 'diagonal target must be out of range 1 (Manhattan 2)');
            const ortho = mkUnit(P2, 2, 1);
            const u2 = mkUnit(P1, 1, 1);
            const ok = (0, turnProcessor_js_1.processTurn)(mkLegacyState([u2, ortho]), [
                { type: 'USE_ABILITY', unitInstanceId: u2.instanceId, abilitySlug: 'test_hit', target: ortho.position },
                { type: 'END_TURN' },
            ], P1, P1, P2, map);
            assert(ok.updatedState.units[1].currentHealth === 90, 'orthogonal neighbor must be in range 1');
            // Line abilities are the exception: range runs in TILES along the ray
            // (Chebyshev), so a diagonal aim at full printed range is legal where
            // Manhattan counting would reject it.
            const shooter = mkUnit(P1, 1, 1, { abilities: ['test_line'] });
            const farDiag = mkUnit(P2, 4, 4); // chebyshev 3, manhattan 6
            const lineMap = new Map([['test_line', mkAbility({ slug: 'test_line', targetingType: 'line', range: 3, isUnblockable: true })]]);
            const lr = (0, turnProcessor_js_1.processTurn)(mkLegacyState([shooter, farDiag]), [
                { type: 'USE_ABILITY', unitInstanceId: shooter.instanceId, abilitySlug: 'test_line', target: farDiag.position },
                { type: 'END_TURN' },
            ], P1, P1, P2, lineMap);
            assert(lr.updatedState.units[1].currentHealth === 90, 'diagonal line target at chebyshev range must be legal and hit');
        },
    },
    {
        rule: 'ABL-3', name: 'single-target LOS: a living unit on the straight line blocks; non-aligned never blocked; pushes exempt',
        run: () => {
            const map = (ab) => new Map([[ab.slug, ab]]);
            const shooter = mkUnit(P1, 1, 1);
            const blocker = mkUnit(P2, 3, 1);
            const target = mkUnit(P2, 5, 1);
            assertThrows(() => (0, turnProcessor_js_1.processTurn)(mkLegacyState([shooter, blocker, target]), [
                { type: 'USE_ABILITY', unitInstanceId: shooter.instanceId, abilitySlug: 'test_hit', target: target.position },
                { type: 'END_TURN' },
            ], P1, P1, P2, map(mkAbility({ isUnblockable: true }))), 'line of sight', 'aligned shot through a unit must be blocked');
            const s2 = mkUnit(P1, 1, 1);
            const off = mkUnit(P2, 3, 2); // not on the line
            const t2 = mkUnit(P2, 5, 1);
            const okNonAligned = (0, turnProcessor_js_1.processTurn)(mkLegacyState([s2, off, t2]), [
                { type: 'USE_ABILITY', unitInstanceId: s2.instanceId, abilitySlug: 'test_hit', target: t2.position },
                { type: 'END_TURN' },
            ], P1, P1, P2, map(mkAbility({ isUnblockable: true })));
            assert(okNonAligned.updatedState.units[2].currentHealth === 90, 'off-line unit must not block');
            const s3 = mkUnit(P1, 1, 1);
            const b3 = mkUnit(P2, 3, 1);
            const t3 = mkUnit(P2, 5, 1);
            const push = mkAbility({ slug: 'test_push', isUnblockable: true, effects: [{ type: 'push', direction: 'away_from_caster', distance: 1 }] });
            const s3u = { ...s3, abilities: ['test_push'], cooldowns: { test_push: 0 } };
            const okPush = (0, turnProcessor_js_1.processTurn)(mkLegacyState([s3u, b3, t3]), [
                { type: 'USE_ABILITY', unitInstanceId: s3u.instanceId, abilitySlug: 'test_push', target: t3.position },
                { type: 'END_TURN' },
            ], P1, P1, P2, map(push));
            assert(okPush.success, 'push abilities must ignore LOS');
        },
    },
    {
        rule: 'ABL-4', name: 'health floors at 0 and the unit dies',
        run: () => {
            const caster = mkUnit(P1, 1, 1);
            const t = mkUnit(P2, 2, 1, { currentHealth: 5 });
            const ev = cast(mkAbility({ isUnblockable: true }), caster, t);
            assert(t.currentHealth === 0, 'HP must floor at 0, never negative');
            assert(!t.isAlive, 'unit at 0 HP must be dead');
            assert(ev.some((e) => e.type === 'UNIT_DIED'), 'death must emit UNIT_DIED');
        },
    },
    {
        rule: 'ABL-5', name: 'healing and lifesteal are capped at max health',
        run: () => {
            const caster = mkUnit(P1, 1, 1);
            const t = mkUnit(P2, 2, 1, { currentHealth: 95, maxHealth: 100 });
            cast(mkAbility({ effects: [{ type: 'heal', formula: 'flat', value: 20 }] }), caster, t);
            assert(t.currentHealth === 100, 'heal must cap at max health');
            const drainCaster = mkUnit(P1, 1, 1, { currentHealth: 96, maxHealth: 100 });
            const victim = mkUnit(P2, 2, 1);
            cast(mkAbility({ isUnblockable: true, effects: [{ type: 'lifesteal', formula: 'flat', value: 10, healValue: 8 }] }), drainCaster, victim);
            assert(victim.currentHealth === 90, 'lifesteal must deal its damage');
            assert(drainCaster.currentHealth === 100, 'lifesteal heal must cap at max health');
        },
    },
    {
        rule: 'ABL-6', name: 'execute abilities fail above the health threshold and work at or below it',
        run: () => {
            const caster = mkUnit(P1, 1, 1);
            const exec = mkAbility({ isUnblockable: true, effects: [{ type: 'damage', formula: 'flat', value: 99, healthThreshold: 15 }] });
            const high = mkUnit(P2, 2, 1, { currentHealth: 16 });
            const evFail = cast(exec, caster, high);
            assert(high.currentHealth === 16, 'execute must do nothing above the threshold');
            assert(evFail.some((e) => e.type === 'ATTACK_MISSED'), 'failed execute must be reported');
            const low = mkUnit(P2, 2, 1, { currentHealth: 15 });
            cast(exec, caster, low);
            assert(low.currentHealth === 0 && !low.isAlive, 'execute must kill at/below the threshold');
            // The window is TARGET LEGALITY, not just a fizzle: processTurn must
            // refuse the cast so the once-per-battle special is never spent for
            // nothing (owner 2026-08-28). The executor guard above stays as a
            // backstop; this is the gate the player actually meets.
            const exSlug = 'spec_execute';
            const exAb = mkAbility({ slug: exSlug, range: 1, isUnblockable: true,
                effects: [{ type: 'damage', formula: 'flat', value: 99, healthThreshold: 15 }] });
            const amap = new Map([[exSlug, exAb]]);
            const shooter = mkUnit(P1, 1, 1, { abilities: [exSlug], cooldowns: { [exSlug]: 0 } });
            const tooHealthy = mkUnit(P2, 2, 1, { currentHealth: 16, maxHealth: 40 });
            assertThrows(() => (0, turnProcessor_js_1.processTurn)(mkLegacyState([shooter, tooHealthy]), [
                { type: 'USE_ABILITY', unitInstanceId: shooter.instanceId, abilitySlug: exSlug, target: tooHealthy.position },
                { type: 'END_TURN' }
            ], P1, P1, P2, amap), 'execute threshold', 'an execute must be REFUSED against a target above the window');
            // In the window it is a legal cast.
            const killable = mkUnit(P2, 2, 1, { currentHealth: 15, maxHealth: 40 });
            const okShooter = mkUnit(P1, 1, 1, { abilities: [exSlug], cooldowns: { [exSlug]: 0 } });
            const okRes = (0, turnProcessor_js_1.processTurn)(mkLegacyState([okShooter, killable]), [
                { type: 'USE_ABILITY', unitInstanceId: okShooter.instanceId, abilitySlug: exSlug, target: killable.position },
                { type: 'END_TURN' }
            ], P1, P1, P2, amap);
            assert(!okRes.updatedState.units.find((u) => u.instanceId === killable.instanceId).isAlive, 'an execute inside the window must still be legal and lethal');
            // CAMPAIGN L6+: the 25%-of-max floor widens the window, so a target the
            // flat number would reject is legal when it is under a quarter of a big
            // pool (100 max, 24 current: above the flat 15, below the 25 floor).
            const pctAb = mkAbility({ slug: 'spec_execute_pct', range: 1, isUnblockable: true,
                effects: [{ type: 'damage', formula: 'flat', value: 99, healthThreshold: 15, healthThresholdPercent: 0.25 }] });
            const pctMap = new Map([['spec_execute_pct', pctAb]]);
            const bigTarget = mkUnit(P2, 2, 1, { currentHealth: 24, maxHealth: 100 });
            const pctShooter = mkUnit(P1, 1, 1, { abilities: ['spec_execute_pct'], cooldowns: { spec_execute_pct: 0 } });
            const pctRes = (0, turnProcessor_js_1.processTurn)(mkLegacyState([pctShooter, bigTarget]), [
                { type: 'USE_ABILITY', unitInstanceId: pctShooter.instanceId, abilitySlug: 'spec_execute_pct', target: bigTarget.position },
                { type: 'END_TURN' }
            ], P1, P1, P2, pctMap);
            assert(!pctRes.updatedState.units.find((u) => u.instanceId === bigTarget.instanceId).isAlive, 'the campaign 25% floor must widen the execute window, not narrow it');
        },
    },
    {
        rule: 'ABL-7', name: 'a push travels one cardinal direction; an exactly-diagonal target lets the caster pick',
        run: () => {
            const pushAb = mkAbility({ slug: 'test_push', isUnblockable: true, effects: [{ type: 'push', direction: 'away_from_caster', distance: 3 }] });
            // A push is CARDINAL, never diagonal: an exactly-diagonal target offers
            // both cardinals and the caster picks. Without a choice the first is used,
            // and either way one axis must stay put.
            const diagPusher = mkUnit(P1, 3, 3);
            let dp = mkUnit(P2, 4, 4);
            cast(pushAb, diagPusher, dp, [diagPusher, dp]);
            assert(dp.position.x === 4 || dp.position.y === 4, `diagonal push must travel one cardinal, not diagonally (got ${dp.position.x},${dp.position.y})`);
            dp = mkUnit(P2, 4, 4);
            cast(pushAb, diagPusher, dp, [diagPusher, dp], { x: 4, y: 7 });
            assert(dp.position.x === 4 && dp.position.y === 7, `caster's chosen cardinal must be honoured (got ${dp.position.x},${dp.position.y})`);
        },
    },
    {
        rule: 'ABL-16', name: 'a cooldown-setback hits every special but never the basic, and never goes below zero',
        run: () => {
            const singer = mkUnit(P1, 1, 1);
            const t = mkUnit(P2, 2, 1, { abilities: ['test_hit', 'spec_a', 'spec_b'], cooldowns: { test_hit: 0, spec_a: 0, spec_b: 3 } });
            const song = mkAbility({ slug: 'test_song', isUnblockable: true, effects: [{ type: 'modify_cooldown', abilitySlug: '*', delta: 2 }] });
            cast(song, singer, t, [singer, t]);
            assert(t.cooldowns.test_hit === 0, 'the basic attack is never set back');
            assert(t.cooldowns.spec_a === 2, 'a ready special becomes unready for the stated turns');
            assert(t.cooldowns.spec_b === 5, 'a special already cooling is set back further');
            const t2 = mkUnit(P2, 2, 1, { abilities: ['test_hit', 'spec_a'], cooldowns: { test_hit: 0, spec_a: 1 } });
            const hasten = mkAbility({ slug: 'test_hasten', isUnblockable: true, effects: [{ type: 'modify_cooldown', abilitySlug: '*', delta: -3 }] });
            cast(hasten, singer, t2, [singer, t2]);
            assert(t2.cooldowns.spec_a === 0, 'a cooldown never drops below zero');
        },
    },
    {
        rule: 'ABL-13', name: 'a pull drags toward the caster, diagonals cost two, and stops one tile short',
        run: () => {
            const puller = mkUnit(P1, 1, 1);
            let t = mkUnit(P2, 5, 1);
            const pull2 = mkAbility({ slug: 'test_pull', isUnblockable: true, effects: [{ type: 'pull', direction: 'toward_caster', distance: 2 }] });
            cast(pull2, puller, t, [puller, t]);
            assert(t.position.x === 3 && t.position.y === 1, 'orthogonal pull must draw the target 2 tiles toward the caster');
            // Diagonal pull counts each diagonal step as 2 tiles of the distance, so a
            // distance-2 pull moves ONE diagonal tile (not two) — a diagonal drag can
            // never cover more ground than a straight one of the same tile count.
            const dPuller = mkUnit(P1, 1, 1);
            let dt = mkUnit(P2, 5, 5);
            cast(pull2, dPuller, dt, [dPuller, dt]);
            assert(dt.position.x === 4 && dt.position.y === 4, `diagonal pull-2 must move exactly one diagonal tile (got ${dt.position.x},${dt.position.y})`);
            // With 1 budget left after a diagonal, the drag straightens along the
            // dominant axis: a distance-3 diagonal pull lands 1 diagonal + 1 straight.
            const d3Puller = mkUnit(P1, 1, 1);
            let d3t = mkUnit(P2, 5, 5);
            const pull3 = mkAbility({ slug: 'test_pull3', isUnblockable: true, effects: [{ type: 'pull', direction: 'toward_caster', distance: 3 }] });
            cast(pull3, d3Puller, d3t, [d3Puller, d3t]);
            assert(d3t.position.x === 3 && d3t.position.y === 4, `diagonal pull-3 must land 1 diagonal + 1 straight (got ${d3t.position.x},${d3t.position.y})`);
            // A diagonally-adjacent target CAN be pulled: it cuts the corner onto one
            // of the two tiles beside the caster, and the caster picks which.
            const adjPuller = mkUnit(P1, 3, 3);
            let ap = mkUnit(P2, 4, 4);
            cast(pull3, adjPuller, ap, [adjPuller, ap], { x: 4, y: 3 });
            assert(ap.position.x === 4 && ap.position.y === 3, `chosen corner-cut must be honoured (got ${ap.position.x},${ap.position.y})`);
            ap = mkUnit(P2, 4, 4);
            cast(pull3, adjPuller, ap, [adjPuller, ap], { x: 3, y: 4 });
            assert(ap.position.x === 3 && ap.position.y === 4, `the other corner-cut must also be reachable (got ${ap.position.x},${ap.position.y})`);
            // An out-of-set destination is ignored by the executor (turnProcessor
            // rejects it outright); the target must never teleport to it.
            ap = mkUnit(P2, 4, 4);
            cast(pull3, adjPuller, ap, [adjPuller, ap], { x: 7, y: 7 });
            assert(!(ap.position.x === 7 && ap.position.y === 7), 'a bogus displacement destination must never be honoured');
        },
    },
    {
        rule: 'ABL-14', name: 'displacement stops early at edges, removed corners, and occupied tiles',
        run: () => {
            const pusher = mkUnit(P1, 3, 3);
            const pushAb = mkAbility({ slug: 'test_push', isUnblockable: true, effects: [{ type: 'push', direction: 'away_from_caster', distance: 3 }] });
            // stops at board edge
            let t = mkUnit(P2, 3, 6);
            cast(pushAb, pusher, t, [pusher, t]);
            assert(t.position.x === 3 && t.position.y === 7, `push must stop at the edge (got ${t.position.x},${t.position.y})`);
            // stops before an occupied tile
            t = mkUnit(P2, 3, 4);
            const wall = mkUnit(P2, 3, 6);
            cast(pushAb, pusher, t, [pusher, t, wall]);
            assert(t.position.y === 5, 'push must stop on the last free tile before an occupant');
            // never lands on a removed corner
            const cornerPusher = mkUnit(P1, 3, 7);
            t = mkUnit(P2, 5, 7);
            cast(pushAb, cornerPusher, t, [cornerPusher, t]);
            assert(t.position.x === 6 && t.position.y === 7, 'push toward a removed corner must stop before it');
        },
    },
    {
        rule: 'ABL-8', name: 'AOE shape: blasts include diagonals; every arena AoE is a ring (parity sweep over all real AOE abilities)',
        run: () => {
            // Generic behavior: orthogonal hits the cardinal neighbor, never the diagonal.
            const orthoAb = mkAbility({ slug: 'test_ortho', targetingType: 'aoe', range: 0, areaRadius: 1, areaShape: 'orthogonal', isUnblockable: true });
            const caster = mkUnit(P1, 3, 3);
            const cardinal = mkUnit(P2, 3, 2);
            const diagonal = mkUnit(P2, 4, 4);
            const ev = cast(orthoAb, caster, caster, [caster, cardinal, diagonal]);
            assert(ev.some((e) => e.targetUnitInstanceId === cardinal.instanceId), 'orthogonal AOE must hit the cardinal neighbor');
            assert(!ev.some((e) => e.targetUnitInstanceId === diagonal.instanceId), 'orthogonal AOE must NOT hit the diagonal neighbor');
            const chebAb = mkAbility({ slug: 'test_cheb', targetingType: 'aoe', range: 0, areaRadius: 1, isUnblockable: true });
            const c2 = mkUnit(P1, 3, 3);
            const card2 = mkUnit(P2, 3, 2);
            const diag2 = mkUnit(P2, 4, 4);
            const ev2 = cast(chebAb, c2, c2, [c2, card2, diag2]);
            assert(ev2.some((e) => e.targetUnitInstanceId === card2.instanceId), 'default (chebyshev) AOE must hit the cardinal neighbor');
            assert(ev2.some((e) => e.targetUnitInstanceId === diag2.instanceId), 'default (chebyshev) AOE must hit the diagonal neighbor');
            // Data-level guard: EVERY arena AoE is a ring (owner ruling 2026-08-22 —
            // Whirlwind and Ground Slam joined the rings; 'orthogonal' and default
            // chebyshev survive in the engine only for campaign enemy content).
            for (const def of defaultData_js_1.DEFAULT_ABILITIES.filter((a) => a.targetingType === 'aoe')) {
                assert(def.areaShape === 'ring', `${def.slug} must have areaShape 'ring' — every arena AoE is a ring`);
            }
            // PARITY SWEEP: for EVERY real AOE ability, the engine's resolved hit set
            // must match the shared isInAoe predicate — this is the guard against the
            // engine and AI brain (which uses the same predicate) drifting apart.
            for (const def of defaultData_js_1.DEFAULT_ABILITIES.filter((a) => a.targetingType === 'aoe')) {
                const c = mkUnit(P1, 3, 3);
                const near = mkUnit(P2, 3, 2); // cardinal, dist 1
                const diag = mkUnit(P2, 4, 4); // diagonal, chebyshev 1
                const center = { x: 3, y: 3 };
                // Capture pre-cast positions — push effects mutate them during the cast.
                const startPositions = new Map([near, diag].map((u) => [u.instanceId, { ...u.position }]));
                const events = cast(def, c, c, [c, near, diag]);
                for (const enemy of [near, diag]) {
                    const pos = startPositions.get(enemy.instanceId);
                    const predicted = (0, boardUtils_js_2.isInAoe)(center, pos, def.areaRadius, def.areaShape);
                    const actual = events.some((e) => e.targetUnitInstanceId === enemy.instanceId);
                    assert(predicted === actual, `${def.slug}: engine hit=${actual} but isInAoe predicts ${predicted} for enemy at (${pos.x},${pos.y})`);
                }
            }
        },
    },
    {
        rule: 'ABL-15', name: 'single-target attacks are enemies-only; heals are allies-only',
        run: () => {
            // Owner report 2026-08-23: the Ranger could aim its Arrow at a teammate.
            // Nothing checked ownership — not the engine, not the targeting UI — so
            // "valid target" meant "any unit in range with line of sight".
            // Layout matters: an ally on the line between caster and enemy blocks
            // LOS, so the ally sits OFF the caster->enemy row.
            const caster = mkUnit(P1, 1, 1, { abilities: ['test_hit', 'test_heal'], cooldowns: { test_hit: 0, test_heal: 0 } });
            const ally = mkUnit(P1, 1, 2);
            const enemy = mkUnit(P2, 3, 1);
            const abilityMap = new Map([
                ['test_hit', mkAbility({ isUnblockable: true })],
                ['test_heal', mkAbility({ isUnblockable: true, effects: [{ type: 'heal', formula: 'flat', value: 5 }] })],
            ]);
            const state = mkInitiativeState([caster, ally, enemy], [caster.instanceId, enemy.instanceId, ally.instanceId]);
            assertThrows(() => (0, turnProcessor_js_1.processTurn)(state, [
                { type: 'USE_ABILITY', unitInstanceId: caster.instanceId, abilitySlug: 'test_hit', target: ally.position },
                { type: 'END_TURN' },
            ], P1, P1, P2, abilityMap), 'enemies', 'a harmful single-target ability must not be aimable at an ally');
            assertThrows(() => (0, turnProcessor_js_1.processTurn)(state, [
                { type: 'USE_ABILITY', unitInstanceId: caster.instanceId, abilitySlug: 'test_hit', target: caster.position },
                { type: 'END_TURN' },
            ], P1, P1, P2, abilityMap), 'enemies', 'a harmful single-target ability must not be aimable at YOURSELF');
            // The enemy remains a legal target — the rule narrows aiming, not the ability.
            const ok = (0, turnProcessor_js_1.processTurn)(state, [
                { type: 'USE_ABILITY', unitInstanceId: caster.instanceId, abilitySlug: 'test_hit', target: enemy.position },
                { type: 'END_TURN' },
            ], P1, P1, P2, abilityMap);
            assert(ok.success, 'an enemy must still be a legal single-target');
            // And the mirror: a heal may not be aimed at the other team.
            assertThrows(() => (0, turnProcessor_js_1.processTurn)(state, [
                { type: 'USE_ABILITY', unitInstanceId: caster.instanceId, abilitySlug: 'test_heal', target: enemy.position },
                { type: 'END_TURN' },
            ], P1, P1, P2, abilityMap), 'own units', 'a beneficial single-target ability must not be aimable at an enemy');
        },
    },
    {
        rule: 'ABL-9', name: 'line abilities sweep the FULL range past the tapped tile, stopping only at the board edge',
        run: () => {
            // Owner repro (C22b item 11): 5 units queued in a row, tap the 2nd — all
            // 5 must be hit. The ray used to stop at the tapped tile, hitting only 2.
            const caster = mkUnit(P1, 0, 3);
            const line = [1, 2, 3, 4, 5].map((x) => mkUnit(P2, x, 3));
            const ab = mkAbility({ slug: 'test_line', targetingType: 'line', range: 6, isUnblockable: true });
            const ev = cast(ab, caster, line[1], [caster, ...line]); // tap the SECOND unit
            for (const u of line) {
                assert(ev.some((e) => e.type === 'DAMAGE_DEALT' && e.targetUnitInstanceId === u.instanceId), `line ability must hit the unit at (${u.position.x},${u.position.y}) — the ray does not stop at the tapped tile`);
            }
            // Direction only: the ray extends the ability's full range from the caster.
            const tiles = (0, boardUtils_js_2.getLineTiles)({ x: 0, y: 3 }, { x: 1, y: 3 }, 6);
            assert(tiles.length === 6, `full-range ray must be 6 tiles, got ${tiles.length}`);
            assert(at(tiles, 6, 3), 'ray must reach the 6th tile even though the tap was at distance 1');
            // Stops at the board edge rather than running off it.
            const edge = (0, boardUtils_js_2.getLineTiles)({ x: 5, y: 3 }, { x: 6, y: 3 }, 6);
            assert(edge.every((t) => t.x <= 7), 'ray must not leave the board');
            assert(edge.length === 2, `ray from x=5 must stop at the edge (2 tiles), got ${edge.length}`);
            // Data guard: Piercing Shot stays a full-range line ability.
            const piercing = defaultData_js_1.DEFAULT_ABILITIES.find((a) => a.slug === 'piercing');
            assert(piercing?.targetingType === 'line', 'piercing must stay targetingType line');
            assert(piercing.range === 6, 'piercing must keep its 6-tile range');
        },
    },
    {
        rule: 'ABL-10', name: 'area and line abilities hit allies; a self-centred blast never hits its own caster',
        run: () => {
            // Whirlwind: hits the caster's ALLY standing cardinally adjacent.
            const wwDef = defaultData_js_1.DEFAULT_ABILITIES.find((a) => a.slug === 'whirlwind');
            const caster = mkUnit(P1, 3, 3);
            const ally = mkUnit(P1, 3, 2); // cardinal ally — must be hit
            const enemy = mkUnit(P2, 2, 3); // cardinal enemy — must be hit
            const ev = cast(wwDef, caster, caster, [caster, ally, enemy]);
            assert(ev.some((e) => e.targetUnitInstanceId === ally.instanceId), 'Whirlwind must hit the caster\'s own adjacent ally');
            assert(ev.some((e) => e.targetUnitInstanceId === enemy.instanceId), 'Whirlwind must hit the adjacent enemy');
            assert(!ev.some((e) => e.targetUnitInstanceId === caster.instanceId), 'a self-centred blast must never hit its own caster');
            // Piercing Shot: an ally standing in the ray takes the hit too.
            const shooter = mkUnit(P1, 0, 5);
            const allyInLine = mkUnit(P1, 1, 5);
            const foeBehind = mkUnit(P2, 2, 5);
            const lineAb = mkAbility({ slug: 'test_line2', targetingType: 'line', range: 6, isUnblockable: true });
            const ev2 = cast(lineAb, shooter, foeBehind, [shooter, allyInLine, foeBehind]);
            assert(ev2.some((e) => e.targetUnitInstanceId === allyInLine.instanceId), 'a line ability must hit an ally standing in the ray');
            assert(ev2.some((e) => e.targetUnitInstanceId === foeBehind.instanceId), 'a line ability must hit the enemy behind the ally (the ray does not stop at the first unit)');
            // Data guard: none of these may quietly gain excludeAllies.
            for (const slug of ['whirlwind', 'shockwave', 'piercing']) {
                const def = defaultData_js_1.DEFAULT_ABILITIES.find((a) => a.slug === slug);
                assert(!def?.excludeAllies, `${slug} must keep hitting allies (excludeAllies must stay falsy)`);
            }
        },
    },
    {
        rule: 'ABL-11', name: 'a ring blast covers its radius but spares the centre tile it was aimed at',
        run: () => {
            const ring = mkAbility({
                slug: 'test_ring', targetingType: 'aoe', range: 4, areaRadius: 1,
                areaShape: 'ring', isUnblockable: true,
                effects: [{ type: 'damage', formula: 'flat', value: 5 }],
            });
            const caster = mkUnit(P1, 0, 0);
            const eye = mkUnit(P1, 3, 3); // stands in the calm centre — spared
            const edge = mkUnit(P2, 3, 4); // orthogonal neighbour — hit
            const corner = mkUnit(P2, 4, 4); // diagonal neighbour — hit
            const ev = castAt(ring, caster, eye.position, [caster, eye, edge, corner]);
            assert(!ev.some((e) => e.targetUnitInstanceId === eye.instanceId), 'a ring must NOT hit the unit standing on the tile it was aimed at');
            assert(ev.some((e) => e.targetUnitInstanceId === edge.instanceId), 'a ring must hit the orthogonal neighbour of its centre');
            assert(ev.some((e) => e.targetUnitInstanceId === corner.instanceId), 'a ring must hit the diagonal neighbour of its centre');
        },
    },
    {
        rule: 'ABL-12', name: 'a leap relocates the caster over intervening units; the landing tile must be free',
        run: () => {
            const leap = mkAbility({
                slug: 'test_leap', targetingType: 'aoe', range: 3, areaRadius: 1,
                areaShape: 'ring', isUnblockable: true,
                effects: [
                    { type: 'move_self' },
                    { type: 'damage', formula: 'flat', value: 6 },
                ],
            });
            // Leaps OVER a blocker: the wall at (3,2) would stop a MOVE dead.
            const barb = mkUnit(P1, 3, 1);
            const wall = mkUnit(P2, 3, 2);
            const victim = mkUnit(P2, 4, 3);
            const ev = castAt(leap, barb, { x: 3, y: 3 }, [barb, wall, victim]);
            assert(barb.position.x === 3 && barb.position.y === 3, 'the caster must end the leap standing on the targeted tile');
            assert(ev.some((e) => e.type === 'UNIT_MOVED' && e.targetUnitInstanceId === barb.instanceId), 'a leap must emit UNIT_MOVED for the caster');
            // Blast is centred on the LANDING tile, not the take-off tile: the victim
            // adjacent to (3,3) is hit, and the caster in the calm eye is not.
            assert(ev.some((e) => e.targetUnitInstanceId === victim.instanceId), 'the blast must resolve around where the caster landed');
            assert(!ev.some((e) => e.type === 'DAMAGE_DEALT' && e.targetUnitInstanceId === barb.instanceId), 'the leaping caster must land in the calm eye of its own ring');
            // An occupied landing tile is declined outright — no move, no blast.
            const barb2 = mkUnit(P1, 1, 1);
            const squatter = mkUnit(P2, 1, 3);
            castAt(leap, barb2, squatter.position, [barb2, squatter]);
            assert(barb2.position.x === 1 && barb2.position.y === 1, 'a leap onto an occupied tile must not move the caster');
            // Anchor blocks being MOVED by someone else, never self-propelled travel.
            const anchored = mkUnit(P1, 5, 5, { passives: ['immovable'] });
            castAt(leap, anchored, { x: 5, y: 3 }, [anchored]);
            assert(anchored.position.y === 3, 'Anchor must not prevent a unit leaping under its own power');
            const stalwart = mkUnit(P1, 5, 5, { passives: ['stalwart'] });
            castAt(leap, stalwart, { x: 5, y: 3 }, [stalwart]);
            assert(stalwart.position.y === 3, 'Stalwart must not prevent a unit leaping under its own power');
        },
    },
    // ── STA ────────────────────────────────────────────────────────────────────
    {
        rule: 'STA-1', name: 'a status lasting N turns is in force for N of the victim\'s turns and drops at end of the Nth',
        run: () => {
            const u = mkUnit(P1, 1, 1, { statusEffects: [{ slug: 'weakened', turnsRemaining: 1, stacks: 1, sourceUnitInstanceId: 'x' }] });
            const ev = [];
            (0, abilityExecutor_js_2.applyStartOfTurnStatusDamage)(u, ev);
            assert(has(u, 'weakened'), 'status must still be in force at the start of the turn');
            (0, abilityExecutor_js_2.decrementStatusDurations)(u, ev);
            assert(!has(u, 'weakened'), '1-turn status must expire at end of that turn');
            const expiryRemoved = ev.find((e) => e.type === 'STATUS_REMOVED');
            assert(!!expiryRemoved, 'expiry must emit STATUS_REMOVED');
            // Natural expiry carries NO source — that is how the combat log tells it
            // apart from a deliberate cleanse (Purify) and keeps it silent. If this
            // ever gains a source, expiring debuffs would spam the log.
            assert(!expiryRemoved.sourceUnitInstanceId, 'expiry STATUS_REMOVED must have no source unit');
        },
    },
    {
        rule: 'STA-2', name: 'burning deals 7 per stack at start of turn, stacks cap at 3, and can kill before acting',
        run: () => {
            const u = mkUnit(P1, 1, 1, { statusEffects: [{ slug: 'burning', turnsRemaining: 2, stacks: 2, sourceUnitInstanceId: 'x' }] });
            (0, abilityExecutor_js_2.applyStartOfTurnStatusDamage)(u, []);
            assert(u.currentHealth === 86, '2 burning stacks must deal 14 at start of turn');
            // stack cap via applyStatus (reapply path)
            const caster = mkUnit(P1, 1, 1);
            const t = mkUnit(P2, 2, 1);
            const ignite = mkAbility({ isUnblockable: true, effects: [{ type: 'apply_status', statusSlug: 'burning', durationTurns: 2, stacks: 2 }] });
            cast(ignite, caster, t);
            cast(ignite, caster, t);
            assert(t.statusEffects.find((se) => se.slug === 'burning').stacks === 3, 'burning stacks must cap at 3');
            // lethal tick
            const dying = mkUnit(P1, 1, 1, { currentHealth: 7, statusEffects: [{ slug: 'burning', turnsRemaining: 1, stacks: 1, sourceUnitInstanceId: 'x' }] });
            const ev = [];
            (0, abilityExecutor_js_2.applyStartOfTurnStatusDamage)(dying, ev);
            assert(!dying.isAlive && ev.some((e) => e.type === 'UNIT_DIED'), 'a unit can die to its own burn before acting');
        },
    },
    {
        rule: 'STA-2', name: 'round 1: burn ticks only on the committed unit, once (an undone tentative pick never burns)',
        run: () => {
            // A tentative move of the burning unit that the player undoes never reaches
            // the engine; the turn that IS submitted commits a different unit. The
            // burning unit must be untouched by that turn, then burn exactly once when
            // it is itself committed.
            let state = mkRound1State();
            const mine = state.units.filter((u) => u.ownerPlayerId === P1);
            const burner = mine[0], other = mine[1];
            burner.statusEffects.push({ slug: 'burning', turnsRemaining: 3, stacks: 1, sourceUnitInstanceId: 'x' });
            const hp0 = burner.currentHealth;
            let r = (0, turnProcessor_js_1.processTurn)(state, [{ type: 'MOVE', unitInstanceId: other.instanceId, destination: other.position }, { type: 'END_TURN' }], P1, P1, P2, new Map());
            assert(r.updatedState.units.find((u) => u.instanceId === burner.instanceId).currentHealth === hp0, 'an uncommitted burning unit must not burn');
            state = r.updatedState;
            const foe = state.units.find((u) => u.ownerPlayerId === P2 && !state.initiative.order.includes(u.instanceId));
            r = (0, turnProcessor_js_1.processTurn)(state, [{ type: 'MOVE', unitInstanceId: foe.instanceId, destination: foe.position }, { type: 'END_TURN' }], P2, P1, P2, new Map());
            state = r.updatedState;
            const b = state.units.find((u) => u.instanceId === burner.instanceId);
            r = (0, turnProcessor_js_1.processTurn)(state, [{ type: 'MOVE', unitInstanceId: b.instanceId, destination: b.position }, { type: 'END_TURN' }], P1, P1, P2, new Map());
            const after = r.updatedState.units.find((u) => u.instanceId === burner.instanceId);
            assert(after.currentHealth === hp0 - 7, `committing the burning unit must burn it exactly once (got ${hp0 - after.currentHealth})`);
        },
    },
    {
        rule: 'STA-3', name: 'rooted: no move/charge, abilities still allowed',
        run: () => {
            // Same behavior as MOV-4 — asserted again under the status rule id so
            // retiring either rule keeps the other covered.
            const u = mkUnit(P1, 1, 1, { statusEffects: [{ slug: 'rooted', turnsRemaining: 1, stacks: 1, sourceUnitInstanceId: 'x' }] });
            const b = mkUnit(P2, 2, 1);
            assertThrows(() => (0, turnProcessor_js_1.processTurn)(mkLegacyState([u, b]), [
                { type: 'MOVE', unitInstanceId: u.instanceId, destination: { x: 1, y: 2 } }, { type: 'END_TURN' },
            ], P1, P1, P2, new Map()), 'rooted', 'rooted move must be rejected');
            const u2 = mkUnit(P1, 1, 1, { statusEffects: [{ slug: 'rooted', turnsRemaining: 1, stacks: 1, sourceUnitInstanceId: 'x' }] });
            const r = (0, turnProcessor_js_1.processTurn)(mkLegacyState([u2, mkUnit(P2, 2, 1)]), [
                { type: 'USE_ABILITY', unitInstanceId: u2.instanceId, abilitySlug: 'test_hit', target: { x: 2, y: 1 } },
                { type: 'END_TURN' },
            ], P1, P1, P2, new Map([['test_hit', mkAbility({ isUnblockable: true })]]));
            assert(r.updatedState.units[1].currentHealth === 90, 'rooted unit must still be able to use abilities');
        },
    },
    {
        rule: 'STA-4', name: 'frozen: cannot move or act',
        run: () => {
            const frozenFx = [{ slug: 'frozen', turnsRemaining: 1, stacks: 1, sourceUnitInstanceId: 'x' }];
            let u = mkUnit(P1, 1, 1, { statusEffects: frozenFx.map((f) => ({ ...f })) });
            const b = mkUnit(P2, 2, 1);
            assertThrows(() => (0, turnProcessor_js_1.processTurn)(mkLegacyState([u, b]), [
                { type: 'MOVE', unitInstanceId: u.instanceId, destination: { x: 1, y: 2 } }, { type: 'END_TURN' },
            ], P1, P1, P2, new Map()), 'frozen', 'frozen move must be rejected');
            u = mkUnit(P1, 1, 1, { statusEffects: frozenFx.map((f) => ({ ...f })) });
            assertThrows(() => (0, turnProcessor_js_1.processTurn)(mkLegacyState([u, b]), [
                { type: 'USE_ABILITY', unitInstanceId: u.instanceId, abilitySlug: 'test_hit', target: b.position }, { type: 'END_TURN' },
            ], P1, P1, P2, new Map([['test_hit', mkAbility()]])), 'frozen', 'frozen ability use must be rejected');
        },
    },
    {
        rule: 'STA-5', name: 'weakened reduces outgoing damage by 4, never below 0',
        run: () => {
            const weak = mkUnit(P1, 1, 1, { statusEffects: [{ slug: 'weakened', turnsRemaining: 1, stacks: 1, sourceUnitInstanceId: 'x' }] });
            const t = mkUnit(P2, 2, 1);
            cast(mkAbility({ isUnblockable: true }), weak, t);
            assert(t.currentHealth === 94, 'weakened 10-damage hit must deal 6');
            const t2 = mkUnit(P2, 2, 1);
            cast(mkAbility({ isUnblockable: true, effects: [{ type: 'damage', formula: 'flat', value: 3 }] }), weak, t2);
            assert(t2.currentHealth === 100, 'weakened damage must floor at 0');
        },
    },
    {
        rule: 'STA-6', name: 'reapplying a status keeps the longer duration and adds stacks up to 3',
        run: () => {
            const caster = mkUnit(P1, 1, 1);
            const t = mkUnit(P2, 2, 1);
            cast(mkAbility({ isUnblockable: true, effects: [{ type: 'apply_status', statusSlug: 'burning', durationTurns: 3, stacks: 1 }] }), caster, t);
            cast(mkAbility({ isUnblockable: true, effects: [{ type: 'apply_status', statusSlug: 'burning', durationTurns: 1, stacks: 1 }] }), caster, t);
            const burn = t.statusEffects.find((se) => se.slug === 'burning');
            assert(burn.turnsRemaining === 3, 'reapply must keep the longer duration');
            assert(burn.stacks === 2, 'reapply must add stacks');
        },
    },
    {
        rule: 'STA-7', name: 'only burning uses its stack count; weakened/frozen/rooted stacks are inert',
        run: () => {
            // Burning DOES scale with stacks: two stacks tick for 14, not 7.
            const burner = mkUnit(P2, 5, 5, { statusEffects: [{ slug: 'burning', turnsRemaining: 2, stacks: 2, sourceUnitInstanceId: 'x' }] });
            const before = burner.currentHealth;
            (0, abilityExecutor_js_2.applyStartOfTurnStatusDamage)(burner, []);
            assert(before - burner.currentHealth === 14, 'two burning stacks must tick for 14');
            // Weakened does NOT: two stacks still reduce outgoing damage by 4, not 8.
            const weak = mkUnit(P1, 1, 1, { statusEffects: [{ slug: 'weakened', turnsRemaining: 2, stacks: 2, sourceUnitInstanceId: 'x' }] });
            const t = mkUnit(P2, 2, 1);
            cast(mkAbility({ isUnblockable: true }), weak, t); // 10 base
            assert(t.currentHealth === 94, 'two weakened stacks must still reduce by only 4 (10 -> 6)');
        },
    },
    // ── PAS ────────────────────────────────────────────────────────────────────
    {
        rule: 'PAS-1', name: 'Swift adds 1 movement and is only offered to melee-basic classes',
        run: () => {
            const base = (0, initialState_js_1.buildUnitInstance)(defOf('rogue'), P1, { x: 1, y: 1 });
            const swift = (0, initialState_js_1.buildUnitInstance)(defOf('rogue'), P1, { x: 1, y: 1 }, { specialSlug: 'assassinate', passiveSlug: 'swift' });
            assert(swift.movementRange === base.movementRange + 1, 'swift must add exactly 1 movement');
            // Roster guard: Swift on ranged classes turns the endgame drain into a
            // guaranteed kiting win — it must only appear on melee-basic classes.
            for (const slug of ['ranger', 'wizard', 'sorcerer', 'warlock']) {
                const def = defaultData_js_1.DEFAULT_UNITS[slug];
                assert(!def.passiveOptions.some((p) => p.slug === 'swift'), `${slug} (ranged basic) must not offer Swift`);
            }
        },
    },
    {
        rule: 'PAS-3', name: 'Warded starts the match with a shield that negates the first hit, at a 2 HP cost',
        run: () => {
            const base = (0, initialState_js_1.buildUnitInstance)(defOf('cleric'), P1, { x: 1, y: 2 });
            const warded = (0, initialState_js_1.buildUnitInstance)(defOf('cleric'), P2, { x: 2, y: 1 }, { specialSlug: 'heal', passiveSlug: 'warded' });
            assert(warded.maxHealth === base.maxHealth - 2, 'warded must cost 2 maximum health');
            assert(has(warded, 'shielded'), 'warded unit must begin shielded');
            const caster = mkUnit(P1, 1, 1);
            cast(mkAbility({ isUnblockable: true }), caster, warded);
            assert(warded.currentHealth === warded.maxHealth && !has(warded, 'shielded'), 'the starting shield must negate the first hit');
        },
    },
    {
        rule: 'PAS-4', name: 'Thorns deals 3 to adjacent attackers whose hit lands; never to ranged, allies, or missed hits',
        run: () => {
            // mkUnit defaults to definitionSlug 'fighter', and Fighter's Thorns is 5
            // (THORNS_DAMAGE_BY_CLASS) — so spell the class out in both directions.
            const mkThorns = (x, y, slug = 'barbarian') => mkUnit(P2, x, y, { passives: ['thorns'], definitionSlug: slug });
            const hit = mkAbility({ isUnblockable: true }); // 10 damage
            // adjacent attacker takes the base 3 back off a non-Fighter
            let attacker = mkUnit(P1, 3, 2);
            let thorny = mkThorns(3, 3);
            const ev = cast(hit, attacker, thorny, [attacker, thorny]);
            assert(attacker.currentHealth === attacker.maxHealth - 3, 'adjacent attacker must take 3 thorns damage');
            // ...and 5 off a Fighter (per-class override, shipped 2026-08-22)
            const fAtk = mkUnit(P1, 3, 2);
            const fThorny = mkThorns(3, 3, 'fighter');
            cast(hit, fAtk, fThorny, [fAtk, fThorny]);
            assert(fAtk.currentHealth === fAtk.maxHealth - 5, "Fighter's thorns must deal 5");
            assert(ev.some((e) => e.message === 'Thorns'), 'thorns retaliation must be a visible event');
            // ranged (non-adjacent) attacker is safe
            attacker = mkUnit(P1, 3, 0);
            thorny = mkThorns(3, 3);
            cast(hit, attacker, thorny, [attacker, thorny]);
            assert(attacker.currentHealth === attacker.maxHealth, 'ranged attacker must not take thorns damage');
            // diagonal attacker is safe (adjacent means the 4 cardinal tiles)
            attacker = mkUnit(P1, 2, 2);
            thorny = mkThorns(3, 3);
            cast(hit, attacker, thorny, [attacker, thorny]);
            assert(attacker.currentHealth === attacker.maxHealth, 'diagonal attacker must not take thorns damage');
            // ring blast from a diagonal: HITS the thorny unit but never triggers
            // thorns (owner ruling 2026-08-22 — Thorns is reach, reach is adjacent).
            // Possible since Whirlwind/Ground Slam became rings.
            const ringer = mkUnit(P1, 2, 2);
            thorny = mkThorns(3, 3);
            const ringAb = mkAbility({ slug: 'test_ring', targetingType: 'aoe', range: 0, areaRadius: 1, areaShape: 'ring', isUnblockable: true });
            const rev = cast(ringAb, ringer, ringer, [ringer, thorny]);
            assert(rev.some((e) => e.targetUnitInstanceId === thorny.instanceId), 'ring from diagonal must hit the thorny unit');
            assert(ringer.currentHealth === ringer.maxHealth, 'a ring hit from a diagonal tile must NOT trigger thorns');
            // a dodged hit deals no thorns (shielded absorb: no damage landed either)
            attacker = mkUnit(P1, 3, 2);
            thorny = mkThorns(3, 3);
            thorny.statusEffects.push({ slug: 'shielded', turnsRemaining: 99, stacks: 1, sourceUnitInstanceId: thorny.instanceId });
            cast(hit, attacker, thorny, [attacker, thorny]);
            assert(attacker.currentHealth === attacker.maxHealth, 'an absorbed hit must not trigger thorns');
            // an attacker killed by its own thorns retaliation mid-turn must not
            // invalidate the rest of its queued turn (attack → move → end)
            const frail = mkUnit(P1, 3, 2, { currentHealth: 2 });
            const spiky = mkThorns(3, 3);
            const st = mkInitiativeState([frail, spiky], [frail.instanceId, spiky.instanceId], 0);
            const r = (0, turnProcessor_js_1.processTurn)(st, [
                { type: 'USE_ABILITY', unitInstanceId: frail.instanceId, abilitySlug: 'test_hit', target: { x: 3, y: 3 } },
                { type: 'MOVE', unitInstanceId: frail.instanceId, destination: { x: 3, y: 1 } },
                { type: 'END_TURN' },
            ], P1, P1, P2, new Map([['test_hit', hit]]));
            const frailAfter = r.updatedState.units.find((u) => u.instanceId === frail.instanceId);
            assert(!frailAfter.isAlive, 'the 2 HP attacker must die to thorns retaliation');
            assert(frailAfter.position.x === 3 && frailAfter.position.y === 2, 'the dead unit must not execute its queued move');
        },
    },
    {
        rule: 'PAS-5', name: 'Undying survives the first lethal hit at 1 HP, once, from any damage source',
        run: () => {
            // survives a lethal ability hit at exactly 1 HP, flag consumed
            let u = mkUnit(P2, 3, 3, { currentHealth: 5, passives: ['undying'] });
            const caster = mkUnit(P1, 3, 2);
            const ev = cast(mkAbility({ isUnblockable: true }), caster, u, [caster, u]);
            assert(u.isAlive && u.currentHealth === 1, 'undying unit must survive the lethal hit at 1 HP');
            assert(!u.passives.includes('undying'), 'undying must be consumed');
            assert(ev.some((e) => e.type === 'UNDYING_TRIGGERED'), 'surviving must emit UNDYING_TRIGGERED');
            // second lethal hit kills
            cast(mkAbility({ isUnblockable: true }), caster, u, [caster, u]);
            assert(!u.isAlive, 'a second lethal hit must kill — undying is once per match');
            // works against executes
            u = mkUnit(P2, 3, 3, { currentHealth: 5, passives: ['undying'] });
            cast(mkAbility({ isUnblockable: true, effects: [{ type: 'damage', formula: 'flat', value: 9999, healthThreshold: 18 }] }), caster, u, [caster, u]);
            assert(u.isAlive && u.currentHealth === 1, 'undying must survive an execute');
            // works against the burning tick
            u = mkUnit(P2, 3, 3, { currentHealth: 3, passives: ['undying'], statusEffects: [{ slug: 'burning', turnsRemaining: 2, stacks: 1, sourceUnitInstanceId: 'x' }] });
            const tickEv = [];
            (0, abilityExecutor_js_2.applyStartOfTurnStatusDamage)(u, tickEv);
            assert(u.isAlive && u.currentHealth === 1, 'undying must survive a lethal burning tick');
        },
    },
    {
        rule: 'PAS-7', name: 'Vengeful deals +3 while at or below half health',
        run: () => {
            const hit = mkAbility({ isUnblockable: true }); // 10 damage
            // above half: no bonus
            let v = mkUnit(P1, 3, 2, { passives: ['vengeful'] });
            let t = mkUnit(P2, 3, 3);
            cast(hit, v, t, [v, t]);
            assert(t.currentHealth === t.maxHealth - 10, 'no bonus above half health');
            // at half: +3
            v = mkUnit(P1, 3, 2, { passives: ['vengeful'] });
            v.currentHealth = Math.floor(v.maxHealth / 2);
            t = mkUnit(P2, 3, 3);
            cast(hit, v, t, [v, t]);
            assert(t.currentHealth === t.maxHealth - 13, 'vengeful must deal +3 at or below half health');
            // Barbarian's Vengeful is +4 (per-class override)
            const bv = mkUnit(P1, 3, 2, { definitionSlug: 'barbarian', passives: ['vengeful'] });
            bv.currentHealth = Math.floor(bv.maxHealth / 2);
            const bt = mkUnit(P2, 3, 3);
            cast(hit, bv, bt, [bv, bt]);
            assert(bt.currentHealth === bt.maxHealth - 14, 'barbarian vengeful must deal +4 at or below half health');
        },
    },
    {
        rule: 'PAS-8', name: 'Stalwart resists push/pull + rooted/weakened/exposed with feedback; frozen still applies; carries a per-class HP rider',
        run: () => {
            const caster = mkUnit(P1, 3, 2);
            const stal = mkUnit(P2, 3, 3, { passives: ['stalwart'] });
            for (const slug of ['rooted', 'weakened', 'exposed']) {
                const ev = cast(mkAbility({ slug: `t_${slug}`, isUnblockable: true, effects: [{ type: 'apply_status', statusSlug: slug, stacks: 1, durationTurns: 2 }] }), caster, stal, [caster, stal]);
                assert(!has(stal, slug), `stalwart must resist ${slug}`);
                assert(ev.some((e) => e.type === 'STATUS_RESISTED'), `resisting ${slug} must emit STATUS_RESISTED feedback`);
            }
            cast(mkAbility({ slug: 't_frz', isUnblockable: true, effects: [{ type: 'apply_status', statusSlug: 'frozen', stacks: 1, durationTurns: 1 }] }), caster, stal, [caster, stal]);
            assert(has(stal, 'frozen'), 'frozen must still apply through stalwart');
            // Merged Stalwart also blocks push/pull (absorbed the old Anchor).
            const pushEv = cast(mkAbility({ slug: 't_push', isUnblockable: true, effects: [{ type: 'push', direction: 'away_from_caster', distance: 2 }] }), caster, stal, [caster, stal]);
            assert(stal.position.x === 3 && stal.position.y === 3, 'stalwart unit must not be pushed');
            assert(pushEv.some((e) => e.type === 'PUSH_RESISTED'), 'a negated push must emit PUSH_RESISTED feedback');
            const pullEv = cast(mkAbility({ slug: 't_pull', isUnblockable: true, effects: [{ type: 'pull', direction: 'toward_caster', distance: 2 }] }), caster, stal, [caster, stal]);
            assert(stal.position.x === 3 && stal.position.y === 3, 'stalwart unit must not be pulled');
            assert(pullEv.some((e) => e.type === 'PUSH_RESISTED'), 'a negated pull must emit PUSH_RESISTED feedback');
            // Per-class HP rider: Wizard's Stalwart is +4 (varies by class).
            const wBase = (0, initialState_js_1.buildUnitInstance)(defOf('wizard'), P1, { x: 1, y: 1 });
            const wStal = (0, initialState_js_1.buildUnitInstance)(defOf('wizard'), P2, { x: 5, y: 5 }, { specialSlug: 'blizzard', passiveSlug: 'stalwart' });
            assert(wStal.maxHealth === wBase.maxHealth + 4, `wizard stalwart must carry +4 max health (got ${wStal.maxHealth - wBase.maxHealth})`);
        },
    },
    {
        rule: 'PAS-6', name: 'Opportunist deals +4 against targets with any status effect (Ranger +5)',
        run: () => {
            const opp = mkUnit(P1, 3, 2, { passives: ['opportunist'] });
            // clean target: base damage only
            let t = mkUnit(P2, 3, 3);
            cast(mkAbility({ isUnblockable: true }), opp, t, [opp, t]);
            assert(t.currentHealth === t.maxHealth - 10, 'no bonus against a clean target');
            // statused target: +4
            t = mkUnit(P2, 3, 3, { statusEffects: [{ slug: 'rooted', turnsRemaining: 1, stacks: 1, sourceUnitInstanceId: 'x' }] });
            cast(mkAbility({ isUnblockable: true }), opp, t, [opp, t]);
            assert(t.currentHealth === t.maxHealth - 14, 'opportunist must deal +4 against a statused target');
            // Ranger's Opportunist is +5 (per-class override)
            const rOpp = mkUnit(P1, 3, 2, { definitionSlug: 'ranger', passives: ['opportunist'] });
            const rt = mkUnit(P2, 3, 3, { statusEffects: [{ slug: 'rooted', turnsRemaining: 1, stacks: 1, sourceUnitInstanceId: 'x' }] });
            cast(mkAbility({ isUnblockable: true }), rOpp, rt, [rOpp, rt]);
            assert(rt.currentHealth === rt.maxHealth - 15, 'ranger opportunist must deal +5 against a statused target');
        },
    },
    {
        rule: 'PAS-9', name: 'Channeler deals +2 with abilities only on a turn the caster did not move',
        run: () => {
            // Roster guard, mirroring PAS-1: the rule text says "Offered to the
            // Wizard", which is a claim about the DATA. Unasserted numbers and
            // roster claims in player-facing text rot silently — see the DGE-1 AC-range
            // check for what that looks like when it happens.
            {
                const offering = Object.entries(defaultData_js_1.DEFAULT_UNITS)
                    .filter(([, d]) => d.passiveOptions.some((x) => x.slug === 'channeler'))
                    .map(([sl]) => sl);
                assert(offering.length === 1 && offering[0] === 'wizard', `PAS-9 says Channeler is offered to the Wizard, but the roster offers it to: ${offering.join(', ') || 'nobody'}`);
            }
            const still = mkUnit(P1, 3, 2, { passives: ['channeler'], hasMovedThisTurn: false });
            let t = mkUnit(P2, 3, 3);
            cast(mkAbility({ isUnblockable: true }), still, t, [still, t]);
            assert(t.currentHealth === t.maxHealth - 12, 'channeler must add +2 when the caster has not moved');
            const moved = mkUnit(P1, 3, 2, { passives: ['channeler'], hasMovedThisTurn: true });
            t = mkUnit(P2, 3, 3);
            cast(mkAbility({ isUnblockable: true }), moved, t, [moved, t]);
            assert(t.currentHealth === t.maxHealth - 10, 'channeler must add nothing on a turn the caster moved');
        },
    },
    {
        rule: 'PAS-10', name: 'Siphon heals the caster 1 when its ability damages an enemy, capped at max',
        run: () => {
            // Roster guard, mirroring PAS-1: the rule text says "Offered to the
            // Warlock", which is a claim about the DATA. Unasserted numbers and
            // roster claims in player-facing text rot silently — see the DGE-1 AC-range
            // check for what that looks like when it happens.
            {
                const offering = Object.entries(defaultData_js_1.DEFAULT_UNITS)
                    .filter(([, d]) => d.passiveOptions.some((x) => x.slug === 'siphon'))
                    .map(([sl]) => sl);
                assert(offering.length === 1 && offering[0] === 'warlock', `PAS-10 says Siphon is offered to the Warlock, but the roster offers it to: ${offering.join(', ') || 'nobody'}`);
            }
            const siph = mkUnit(P1, 3, 2, { passives: ['siphon'] });
            siph.currentHealth = 50;
            const t = mkUnit(P2, 3, 3);
            cast(mkAbility({ isUnblockable: true }), siph, t, [siph, t]);
            assert(siph.currentHealth === 51, 'siphon must heal 1 on damaging an enemy');
            // no overheal at full health
            const full = mkUnit(P1, 3, 2, { passives: ['siphon'] });
            const t2 = mkUnit(P2, 3, 3);
            cast(mkAbility({ isUnblockable: true }), full, t2, [full, t2]);
            assert(full.currentHealth === full.maxHealth, 'siphon must not heal above maximum');
            // Ruling 2026-12-04: Essence Drain (lifesteal) is ability damage too, so Siphon procs on it.
            const drainer = mkUnit(P1, 3, 2, { passives: ['siphon'] });
            drainer.currentHealth = 50;
            const t3 = mkUnit(P2, 3, 3);
            cast(mkAbility({ isUnblockable: true, effects: [{ type: 'lifesteal', formula: 'flat', value: 10, healValue: 8 }] }), drainer, t3, [drainer, t3]);
            assert(drainer.currentHealth === 50 + 8 + 1, 'siphon must heal 1 on top of lifesteal healing');
        },
    },
    // ── GFT (campaign Deep Gifts + Second Charge, E0) ─────────────────────────
    {
        rule: 'GFT-1', name: 'Gift of Fangs adds +1 per damage effect, including each hit of a multi-hit',
        run: () => {
            const g = mkUnit(P1, 3, 2, { passives: ['gift_damage'] });
            let t = mkUnit(P2, 3, 3);
            cast(mkAbility({ isUnblockable: true }), g, t, [g, t]);
            assert(t.currentHealth === 100 - (10 + abilityExecutor_js_3.GIFT_DAMAGE_BONUS), 'gift must add its bonus to a 10-damage effect');
            // multi-hit: two damage effects -> +1 EACH
            const g2 = mkUnit(P1, 3, 2, { passives: ['gift_damage'] });
            t = mkUnit(P2, 3, 3);
            cast(mkAbility({
                isUnblockable: true, isMultiHit: true,
                effects: [
                    { type: 'damage', formula: 'flat', value: 8 },
                    { type: 'damage', formula: 'flat', value: 8 },
                ],
            }), g2, t, [g2, t]);
            assert(t.currentHealth === 100 - (16 + 2 * abilityExecutor_js_3.GIFT_DAMAGE_BONUS), 'gift must add its bonus to EACH hit of a multi-hit');
            // no flag, no bonus
            const plain = mkUnit(P1, 3, 2);
            t = mkUnit(P2, 3, 3);
            cast(mkAbility({ isUnblockable: true }), plain, t, [plain, t]);
            assert(t.currentHealth === 100 - 10, 'no gift flag must mean no bonus');
        },
    },
    {
        rule: 'GFT-2', name: 'Gift of Stride grants +2 movement at campaign build',
        run: () => {
            const def = defaultData_js_1.DEFAULT_UNITS['fighter'];
            const base = (0, runtime_js_1.buildCampaignPlayerInstance)(def, P1, { x: 1, y: 1 }, 8, { specialSlug: 'shield_bash' });
            const gifted = (0, runtime_js_1.buildCampaignPlayerInstance)(def, P1, { x: 1, y: 1 }, 8, { specialSlug: 'shield_bash', deepGiftSlug: 'movement' });
            assert(gifted.movementRange === base.movementRange + runtime_js_1.GIFT_MOVEMENT_BONUS, 'Stride must add its bonus over the ungifted build');
        },
    },
    {
        rule: 'GFT-3', name: 'Gift of Stone grants +3 armor class at campaign build',
        run: () => {
            const def = defaultData_js_1.DEFAULT_UNITS['fighter'];
            const base = (0, runtime_js_1.buildCampaignPlayerInstance)(def, P1, { x: 1, y: 1 }, 8, { specialSlug: 'shield_bash' });
            const gifted = (0, runtime_js_1.buildCampaignPlayerInstance)(def, P1, { x: 1, y: 1 }, 8, { specialSlug: 'shield_bash', deepGiftSlug: 'armor' });
            assert(gifted.armorClass === base.armorClass + runtime_js_1.GIFT_ARMOR_BONUS, 'Stone must add its bonus over the ungifted build');
        },
    },
    {
        rule: 'GFT-6', name: 'campaign growth: field and Rogue rows exactly as the rule states; nothing below L6',
        run: () => {
            const row = (c) => [5, 6, 7, 8, 9, 10].map((l) => (0, runtime_js_1.campaignGrowthFor)(c, l)).map((g) => `${g.maxHp}/${g.basicDamage}`).join(' ');
            assert(row('fighter') === '0/0 3/0 3/1 6/1 9/1 9/2', `field row was ${row('fighter')}`);
            assert(row('rogue') === '0/0 3/0 5/0 7/0 9/0 9/1', `rogue row was ${row('rogue')}`);
            const def = defaultData_js_1.DEFAULT_UNITS['fighter'];
            const l5 = (0, runtime_js_1.buildCampaignPlayerInstance)(def, P1, { x: 1, y: 1 }, 5, { specialSlug: 'shield_bash' });
            const l10 = (0, runtime_js_1.buildCampaignPlayerInstance)(def, P1, { x: 1, y: 1 }, 10, { specialSlug: 'shield_bash' });
            assert(l10.maxHealth === l5.maxHealth + 9, 'L10 must carry +9 max HP over L5');
        },
    },
    {
        rule: 'GFT-7', name: 'campaign special damage starts at level 6 and covers damaging specials only',
        run: () => {
            assert(abilityOverrides_js_1.CAMPAIGN_TUNING_MIN_LEVEL === 6, 'tuning must start at level 6');
            for (const s of ['heal', 'fear', 'freeze', 'purify'])
                assert(!(s in abilityOverrides_js_1.CAMPAIGN_SPECIAL_DAMAGE), `${s} must not be tuned`);
            assert('whirlwind' in abilityOverrides_js_1.CAMPAIGN_SPECIAL_DAMAGE, 'damaging specials are tuned');
        },
    },
    {
        rule: 'GFT-8', name: 'boons apply to the whole party for the encounter: HP, movement, armor, shield',
        run: () => {
            const c = sealeddeep_js_1.sealedDeepCampaign;
            const enc = Object.keys(c.encounters)[0];
            const party = ['fighter', 'cleric'];
            const build = (boons) => (0, runtime_js_1.buildEncounterState)(c, enc, party, [undefined, undefined], 6, 'medium', P1, P2, undefined, boons).state.units.filter((u) => u.ownerPlayerId === P1);
            const base = build([]);
            assert(base.length === 2, 'party of two expected');
            const boosted = build(['seal_her_out', 'swift_footing', 'iron_resolve', 'stand_with_vessa']);
            base.forEach((b, i) => {
                const u = boosted[i];
                assert(u.maxHealth === b.maxHealth + (c.boons.seal_her_out.effects.partyMaxHp ?? 0), 'partyMaxHp must add to every unit');
                assert(u.movementRange === b.movementRange + 1, 'partyMovement must add to every unit');
                assert(u.armorClass === b.armorClass + 3, 'partyArmorClass must add to every unit');
                assert(has(u, 'shielded'), 'startShielded all must shield every unit');
            });
        },
    },
    {
        rule: 'GFT-5', name: 'room attrition: 1 damage per party turn once the door is open; on_clear rooms wait for the clear; enemies never tick',
        run: () => {
            const party = mkUnit(P1, 1, 1, { currentHealth: 40 });
            const foe = mkUnit(P2, 6, 6, { currentHealth: 40 });
            const mkSt = (mode, units) => ({
                board: { width: 8, height: 8 }, units, roundNumber: 1,
                encounterProgress: {
                    waves: [], rooms: [{}], exitDoors: [{ x: 7, y: 3 }], doorMode: mode,
                    partyIds: [party.instanceId], roomIndex: 0, roomEnteredRound: 0,
                },
            });
            (0, encounterFlow_js_1.applyRoomAttrition)(mkSt('on_clear', [party, foe]), party, []);
            assert(party.currentHealth === 40, 'a locked on_clear door must not tick');
            (0, encounterFlow_js_1.applyRoomAttrition)(mkSt('always', [party, foe]), party, []);
            assert(party.currentHealth === 40 - encounterFlow_js_1.ROOM_ATTRITION_DAMAGE && encounterFlow_js_1.ROOM_ATTRITION_DAMAGE === 1, 'an open door ticks 1');
            (0, encounterFlow_js_1.applyRoomAttrition)(mkSt('always', [party, foe]), foe, []);
            assert(foe.currentHealth === 40, 'enemies never take attrition');
        },
    },
    {
        rule: 'GFT-4', name: 'Second Charge: special usable twice (back to back allowed), third use rejected',
        run: () => {
            const map = new Map([['test_hit', mkAbility({ cooldownTurns: 99, isUnblockable: true })]]);
            const mk = () => mkUnit(P1, 1, 1, { extraCharges: { test_hit: 1 } });
            // use 1: spends the spare charge, cooldown stays 0
            let u = mk();
            let st = mkLegacyState([u, mkUnit(P2, 2, 1, { currentHealth: 100 })]);
            let r = (0, turnProcessor_js_1.processTurn)(st, [
                { type: 'USE_ABILITY', unitInstanceId: u.instanceId, abilitySlug: 'test_hit', target: { x: 2, y: 1 } },
                { type: 'END_TURN' },
            ], P1, P1, P2, map);
            let after = r.updatedState.units[0];
            assert((after.cooldowns['test_hit'] ?? 0) === 0, 'first use must NOT start the cooldown while a spare charge exists');
            assert((after.extraCharges?.['test_hit'] ?? 0) === 0, 'first use must consume the spare charge');
            // use 2 (back to back, next turn): allowed, cooldown NOW starts
            after.hasActedThisTurn = false;
            after.hasMovedThisTurn = false;
            st = mkLegacyState([after, mkUnit(P2, 2, 1, { currentHealth: 100 })]);
            r = (0, turnProcessor_js_1.processTurn)(st, [
                { type: 'USE_ABILITY', unitInstanceId: after.instanceId, abilitySlug: 'test_hit', target: { x: 2, y: 1 } },
                { type: 'END_TURN' },
            ], P1, P1, P2, map);
            after = r.updatedState.units[0];
            assert(after.cooldowns['test_hit'] === 99, 'second use must start the full cooldown — done for the encounter');
            // use 3: rejected, exactly like arena after its single use
            after.hasActedThisTurn = false;
            after.hasMovedThisTurn = false;
            assertThrows(() => (0, turnProcessor_js_1.processTurn)(mkLegacyState([after, mkUnit(P2, 2, 1)]), [
                { type: 'USE_ABILITY', unitInstanceId: after.instanceId, abilitySlug: 'test_hit', target: { x: 2, y: 1 } },
                { type: 'END_TURN' },
            ], P1, P1, P2, map), 'cooldown', 'third use must be rejected');
            // L10 build wires the charge on the SPECIAL only
            const built = (0, runtime_js_1.buildCampaignPlayerInstance)(defaultData_js_1.DEFAULT_UNITS['fighter'], P1, { x: 1, y: 1 }, 10, { specialSlug: 'shield_bash' });
            assert((built.extraCharges?.['shield_bash'] ?? 0) === 1, 'L10 build must grant one spare charge on the special');
            const l9 = (0, runtime_js_1.buildCampaignPlayerInstance)(defaultData_js_1.DEFAULT_UNITS['fighter'], P1, { x: 1, y: 1 }, 9, { specialSlug: 'shield_bash' });
            assert(l9.extraCharges === undefined, 'below L10 there must be no spare charge');
        },
    },
    // ── WIN ────────────────────────────────────────────────────────────────────
    // ── END ───────────────────────────────────────────────────────────────────
    {
        rule: 'END-1', name: 'round 11 emits ENDGAME_STARTED announcement',
        run: () => {
            const a = mkUnit(P1, 1, 1);
            const b = mkUnit(P2, 7, 6);
            // A round is one LAP of the initiative order (owner ruling 2026-08-28 —
            // dead slots no longer consume a turn number, so turnNumber/8 would
            // drift). Start on the LAST slot of round 10, so ending this turn wraps
            // the order and crosses into round 11.
            const state = mkInitiativeState([a, b], [a.instanceId, b.instanceId], 1);
            state.roundNumber = 10;
            state.turnNumber = 80;
            const r = (0, turnProcessor_js_1.processTurn)(state, [{ type: 'END_TURN' }], P2, P1, P2, new Map());
            const announced = r.events.some((e) => e.type === 'ENDGAME_STARTED');
            assert(announced, 'ENDGAME_STARTED must be emitted when the order wraps into round 11');
            // Must not emit again mid-round (this turn does not wrap).
            const r2 = (0, turnProcessor_js_1.processTurn)(r.updatedState, [{ type: 'END_TURN' }], P1, P1, P2, new Map());
            assert(!r2.events.some((e) => e.type === 'ENDGAME_STARTED'), 'ENDGAME_STARTED must not repeat on subsequent turns');
        },
    },
    {
        rule: 'END-2', name: 'retreating in round 11+ costs 1 HP; holding or advancing is free',
        run: () => {
            // Attacker starts at (1,1), enemy at (7,1) — distance 6
            const a = mkUnit(P1, 1, 1, { currentHealth: 20 });
            const b = mkUnit(P2, 7, 1);
            const state = mkInitiativeState([a, b], [a.instanceId, b.instanceId], 0);
            state.roundNumber = 11;
            state.turnNumber = 81;
            // Retreat (move away from enemy): (1,1) → (1,0), distance 7 > 6 → drain
            const retreatState = JSON.parse(JSON.stringify(state));
            const r = (0, turnProcessor_js_1.processTurn)(retreatState, [
                { type: 'MOVE', unitInstanceId: a.instanceId, destination: { x: 1, y: 0 } },
                { type: 'END_TURN' },
            ], P1, P1, P2, new Map());
            const afterRetreat = r.updatedState.units.find(u => u.instanceId === a.instanceId);
            assert(afterRetreat.currentHealth === 19, 'retreating must cost 1 HP');
            assert(r.events.some(e => e.type === 'ENDGAME_DRAIN'), 'ENDGAME_DRAIN event must be emitted');
            // Advance (move toward enemy): (1,1) → (2,1), distance 5 < 6 → no drain
            const advanceState = JSON.parse(JSON.stringify(state));
            const r2 = (0, turnProcessor_js_1.processTurn)(advanceState, [
                { type: 'MOVE', unitInstanceId: a.instanceId, destination: { x: 2, y: 1 } },
                { type: 'END_TURN' },
            ], P1, P1, P2, new Map());
            const afterAdvance = r2.updatedState.units.find(u => u.instanceId === a.instanceId);
            assert(afterAdvance.currentHealth === 20, 'advancing must not drain');
            // Hold position (no move): distance unchanged → no drain
            const holdState = JSON.parse(JSON.stringify(state));
            const r3 = (0, turnProcessor_js_1.processTurn)(holdState, [{ type: 'END_TURN' }], P1, P1, P2, new Map());
            const afterHold = r3.updatedState.units.find(u => u.instanceId === a.instanceId);
            assert(afterHold.currentHealth === 20, 'holding position must not drain');
        },
    },
    {
        rule: 'END-3', name: 'drain uses Manhattan distance; no drain before round 11',
        run: () => {
            const a = mkUnit(P1, 1, 1, { currentHealth: 20 });
            const b = mkUnit(P2, 7, 1);
            const state = mkInitiativeState([a, b], [a.instanceId, b.instanceId], 0);
            state.roundNumber = 10;
            state.turnNumber = 79;
            // Move away in round 10 — must NOT drain
            const r = (0, turnProcessor_js_1.processTurn)(JSON.parse(JSON.stringify(state)), [
                { type: 'MOVE', unitInstanceId: a.instanceId, destination: { x: 1, y: 0 } },
                { type: 'END_TURN' },
            ], P1, P1, P2, new Map());
            const after = r.updatedState.units.find(u => u.instanceId === a.instanceId);
            assert(after.currentHealth === 20, 'drain must not apply before round 11');
        },
    },
    {
        rule: 'WIN-1', name: 'a player loses when all their units are defeated',
        run: () => {
            const alive = mkUnit(P1, 1, 1);
            const dead = mkUnit(P2, 2, 1, { isAlive: false, currentHealth: 0 });
            const over = (0, winCondition_js_1.checkWinCondition)(mkLegacyState([alive, dead]), P1, P2);
            assert(over.isOver && over.winnerId === P1 && over.loserId === P2, 'wiping a team must end the match');
            const ongoing = (0, winCondition_js_1.checkWinCondition)(mkLegacyState([mkUnit(P1, 1, 1), mkUnit(P2, 2, 1)]), P1, P2);
            assert(!ongoing.isOver, 'match must continue while both sides have units');
        },
    },
    {
        rule: 'PAS-11', name: 'two units of the same class keep different specials and passives',
        run: () => {
            assert(gameData_js_1.PER_UNIT_LOADOUTS === true, 'PAS-11 text says each unit chooses its own loadout, but PER_UNIT_LOADOUTS is off');
            const f = defOf('fighter');
            const [s1, s2] = f.specialOptions;
            const [p1, p2] = f.passiveOptions.map((p) => p.slug);
            assert(!!s1 && !!s2 && !!p1 && !!p2, 'fighter needs two specials and two passives for this check');
            const st = (0, initialState_js_1.buildInitialState)('pA', 'pB', [f, f], [f, f], [{ x: 1, y: 2 }, { x: 1, y: 4 }], [{ x: 1, y: 2 }, { x: 1, y: 4 }], 'pA', [{ specialSlug: s1, passiveSlug: p1 }, { specialSlug: s2, passiveSlug: p2 }]);
            const mine = st.units.filter((u) => u.ownerPlayerId === 'pA');
            assert(mine[0].abilities.includes(s1) && !mine[0].abilities.includes(s2), 'twin 1 lost its own special');
            assert(mine[1].abilities.includes(s2) && !mine[1].abilities.includes(s1), 'twin 2 did not keep its different special');
            assert(mine[0].passiveSlug === p1 && mine[1].passiveSlug === p2, 'twins did not keep different passives');
            // The switch back to "shared" still works: the second twin copies the first.
            const shared = (0, teamLoadout_js_1.applyLoadoutRule)(['fighter', 'fighter'], [{ specialSlug: s1, passiveSlug: p1 }, { specialSlug: s2, passiveSlug: p2 }], false);
            assert(shared[1].specialSlug === s1 && shared[1].passiveSlug === p1, 'shared mode did not mirror the first twin');
        },
    },
];
// ─── Round-1 fixture (needs 4v4 with initiative) ─────────────────────────────
function mkRound1State() {
    const units = [
        mkUnit(P1, 1, 1), mkUnit(P1, 1, 3), mkUnit(P1, 1, 5), mkUnit(P1, 2, 6),
        mkUnit(P2, 6, 1), mkUnit(P2, 6, 3), mkUnit(P2, 6, 5), mkUnit(P2, 5, 6),
    ];
    return {
        board: { width: 8, height: 8 }, units, turnNumber: 1, roundNumber: 1,
        activePlayerId: P1, phase: 'action',
        initiative: { order: [], slot: 0, round1FirstPlayerId: P1, activeUnitId: null, isRound1: true },
    };
}
/** Run every check; returns failures (empty = all rules hold). */
function runRulebookChecks() {
    const failures = [];
    for (const check of exports.RULE_CHECKS) {
        try {
            check.run();
        }
        catch (e) {
            failures.push({ rule: check.rule, name: check.name, error: e instanceof Error ? e.message : String(e) });
        }
    }
    return failures;
}
//# sourceMappingURL=rulebookSpec.js.map