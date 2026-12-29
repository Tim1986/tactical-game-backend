"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TurnValidationError = void 0;
exports.roundFromTurn = roundFromTurn;
exports.processTurn = processTurn;
exports.beginTurn = beginTurn;
exports.applyAction = applyAction;
exports.endTurn = endTurn;
exports.generateInstanceId = generateInstanceId;
let _evtSeq = 0;
function nextEventId() { return `e${Date.now().toString(36)}_${(++_evtSeq).toString(36)}`; }
const boardUtils_js_1 = require("./boardUtils.js");
const abilityTargeting_js_1 = require("./abilityTargeting.js");
const geometry_js_1 = require("../ai/geometry.js");
const abilityExecutor_js_1 = require("./abilityExecutor.js");
const abilityExecutor_js_2 = require("./abilityExecutor.js");
const winCondition_js_1 = require("./winCondition.js");
const encounterFlow_js_1 = require("./encounterFlow.js");
class TurnValidationError extends Error {
    constructor(message) { super(message); this.name = 'TurnValidationError'; }
}
exports.TurnValidationError = TurnValidationError;
/** LEGACY ONLY — matches created before the initiative system, which have no
 *  order to lap. Live matches count a round as one wrap of the initiative
 *  order (see the note at the round-2 transition); do not reintroduce this
 *  derivation there, because a dead slot no longer consumes a turn number. */
function roundFromTurn(turnNumber) {
    return Math.floor((turnNumber - 1) / 8) + 1;
}
// ─── Initiative helpers ───────────────────────────────────────────────────────
/**
 * After round 1 commitment is complete, build the canonical 8-slot interleaved order.
 * P1 (round1FirstPlayer) fills even indices 0,2,4,6; P2 fills odd indices 1,3,5,7.
 * Dead uncommitted units are appended at the end of their team's section.
 */
function buildFinalOrder(committed, units, round1FirstPlayerId, playerOneId, playerTwoId) {
    const p2Id = round1FirstPlayerId === playerOneId ? playerTwoId : playerOneId;
    const byOwner = (pid) => (id) => {
        const u = units.find((u) => u.instanceId === id);
        return u?.ownerPlayerId === pid;
    };
    const p1Committed = committed.filter(byOwner(round1FirstPlayerId));
    const p2Committed = committed.filter(byOwner(p2Id));
    const p1Dead = units
        .filter((u) => u.ownerPlayerId === round1FirstPlayerId && !u.isAlive && !committed.includes(u.instanceId))
        .map((u) => u.instanceId);
    const p2Dead = units
        .filter((u) => u.ownerPlayerId === p2Id && !u.isAlive && !committed.includes(u.instanceId))
        .map((u) => u.instanceId);
    const p1Full = [...p1Committed, ...p1Dead];
    const p2Full = [...p2Committed, ...p2Dead];
    const order = [];
    // CAMPAIGN (A5): a side can exceed 4 units (allies). Arena is always 4v4,
    // so extending the bound changes nothing there. Extras interleave on;
    // allies committed last land at the tail of the player's half.
    const bound = Math.max(4, p1Full.length, p2Full.length);
    for (let i = 0; i < bound; i++) {
        if (p1Full[i])
            order.push(p1Full[i]);
        if (p2Full[i])
            order.push(p2Full[i]);
    }
    return order;
}
/**
 * Advance the initiative slot, skipping dead and frozen units.
 * Ticks frozen units' effects as their slot is skipped.
 * Returns the new slot index, the activeUnitId at that slot, and whether a new round began.
 */
function advanceSlot(initiative, units, events) {
    const orderLen = initiative.order.length; // should be 8 here
    let slot = (initiative.slot + 1) % orderLen;
    let newRoundStarted = slot === 0;
    let skippedSlots = 0;
    for (let attempts = 0; attempts < orderLen; attempts++) {
        const uid = initiative.order[slot];
        const unit = units.find((u) => u.instanceId === uid);
        if (!unit || !unit.isAlive) {
            // ⚠ A DEAD UNIT HAS NO TURN AT ALL (owner ruling 2026-08-28, TRN-5).
            // No event and no turn number: its slot is passed over as if it were not
            // in the order. It used to emit TURN_SKIPPED and consume a turn, which by
            // late game — and in campaigns, where whole waves are dead — buried the
            // combat log under "defeated, turn skipped" lines nobody needed.
            // A FROZEN unit is the opposite case and still counts (see below): it is
            // alive and losing a turn, which is information the player wants.
            slot = (slot + 1) % orderLen;
            if (slot === 0)
                newRoundStarted = true;
            continue;
        }
        if (unit.skipFirstSlot) {
            // CAMPAIGN (A4): a surprised spawn sits out the slot it was woven into.
            delete unit.skipFirstSlot;
            events.push({ type: 'TURN_SKIPPED', sourceUnitInstanceId: uid, message: `${unit.definitionSlug} is caught off guard — turn skipped` });
            skippedSlots++;
            slot = (slot + 1) % orderLen;
            if (slot === 0)
                newRoundStarted = true;
            continue;
        }
        if (unit.statusEffects.some((se) => se.slug === 'frozen')) {
            // Tick effects for the frozen unit and skip their slot
            (0, abilityExecutor_js_1.tickUnitStatusEffects)(unit, events);
            events.push({
                type: 'TURN_SKIPPED',
                sourceUnitInstanceId: uid,
                message: `${unit.definitionSlug} is frozen — turn skipped`,
            });
            skippedSlots++;
            slot = (slot + 1) % orderLen;
            if (slot === 0)
                newRoundStarted = true;
            continue;
        }
        return { slot, activeUnitId: uid, newRoundStarted, skippedSlots };
    }
    // All dead/frozen — fallback (game should already be over)
    return { slot: 0, activeUnitId: initiative.order[0], newRoundStarted: false, skippedSlots };
}
// ─── Main processor ───────────────────────────────────────────────────────────
// ─── Phase internals ──────────────────────────────────────────────────────────
// The turn is expressed as three phases that MUTATE `ws` and push to `events`:
//   beginTurnInternal   — determine the acting unit, apply start-of-turn burn +
//                         flag reset ONCE, capture start position → ws.turnContext
//   applyGameActionInternal — process ONE MOVE/CHARGE/USE_ABILITY (server rolls)
//   finalizeTurnInternal — END_TURN: ticks, initiative advance, drain, win check,
//                         then clears ws.turnContext
// Single-shot `processTurn` composes all three in one call (byte-identical to the
// old monolith); online roll-on-demand calls them across separate HTTP requests,
// persisting ws.turnContext between them. Keep these in lock-step — there is ONE
// implementation of each rule.
/** Returns an early TurnResult if a start-of-turn status tick ended the match; else null. */
function beginTurnInternal(ws, gameActions, submittingPlayerId, playerOneId, playerTwoId, events) {
    const initiative = ws.initiative;
    const isRound1 = initiative.isRound1;
    // ── Determine acting unit ────────────────────────────────────────────────
    let actingUnit = null;
    let forcedCommit = false;
    if (isRound1) {
        if (gameActions.length === 0) {
            // Bare END_TURN is normally illegal in round 1 — but when EVERY
            // uncommitted unit is dead, frozen, or doomed to its own burning tick,
            // no legal committing action exists. Force-commit one (alive preferred)
            // without ticking it, so the player isn't hard-stuck.
            const committedIds = new Set(initiative.order);
            const uncommitted = ws.units.filter((u) => u.ownerPlayerId === submittingPlayerId && !committedIds.has(u.instanceId));
            const canCommit = (u) => u.isAlive
                && !u.statusEffects.some((se) => se.slug === 'frozen')
                && !(0, abilityExecutor_js_1.willDieToStartTick)(u);
            if (uncommitted.length === 0 || uncommitted.some(canCommit)) {
                throw new TurnValidationError('Must commit a unit in round 1 — move or use an ability');
            }
            actingUnit = uncommitted.find((u) => u.isAlive) ?? uncommitted[0];
            forcedCommit = true;
        }
        if (!forcedCommit) {
            const unitIds = new Set(gameActions.map((a) => a.unitInstanceId));
            if (unitIds.size !== 1)
                throw new TurnValidationError('All actions must reference the same unit');
            const actingUnitId = [...unitIds][0];
            actingUnit = ws.units.find((u) => u.instanceId === actingUnitId) ?? null;
            if (!actingUnit)
                throw new TurnValidationError('Unit not found');
            if (!actingUnit.isAlive)
                throw new TurnValidationError('Unit is dead');
            if (actingUnit.ownerPlayerId !== submittingPlayerId)
                throw new TurnValidationError('Unit does not belong to you');
            if (initiative.order.includes(actingUnitId))
                throw new TurnValidationError('Unit already in initiative order');
            if (actingUnit.statusEffects.some((se) => se.slug === 'frozen')) {
                throw new TurnValidationError('A frozen unit cannot join the initiative — choose another unit');
            }
        }
    }
    else {
        // Round 2+: active unit is predetermined
        const activeUnitId = initiative.activeUnitId;
        if (!activeUnitId)
            throw new TurnValidationError('No active unit');
        actingUnit = ws.units.find((u) => u.instanceId === activeUnitId) ?? null;
        if (!actingUnit)
            throw new TurnValidationError('Active unit not found');
        if (gameActions.length > 0) {
            for (const a of gameActions) {
                if (a.unitInstanceId !== activeUnitId) {
                    throw new TurnValidationError('Must act with the current initiative unit');
                }
            }
        }
    }
    // Every branch above either set actingUnit or threw.
    if (!actingUnit)
        throw new TurnValidationError('No acting unit');
    // ── Start-of-turn burn + reset flags for active unit ─────────────────────
    // Durations are decremented at END of this unit's turn (see finalize below),
    // so debuffs that gate the unit's OWN actions (rooted, weakened) are still in
    // force while it acts. Only burning DoT is applied here.
    // (Skipped for a forced round-1 commit: the unit never takes a turn — its
    // frozen slot is ticked by advanceSlot when the initiative reaches it.)
    if (!forcedCommit) {
        (0, abilityExecutor_js_1.applyStartOfTurnStatusDamage)(actingUnit, events);
        (0, abilityExecutor_js_1.resetUnitTurnFlags)(actingUnit);
        // Check if unit died from a status tick
        const afterTickWin = (0, winCondition_js_1.checkWinCondition)(ws, playerOneId, playerTwoId);
        if (afterTickWin.isOver) {
            events.push({ type: 'MATCH_OVER', winnerId: afterTickWin.winnerId ?? undefined, ...(afterTickWin.reason ? { message: afterTickWin.reason } : {}) });
            updateGoalStats(ws, events);
            return { success: true, updatedState: ws, events, matchOver: true, winnerId: afterTickWin.winnerId };
        }
    }
    else if (actingUnit.statusEffects.some((se) => se.slug === 'frozen')) {
        // A forced commit of a FROZEN unit is that unit's round-1 slot being skipped
        // by the freeze, so it ticks exactly like any other skipped frozen slot
        // (rulebook TRN-6: "status durations still tick on the skipped turn").
        // Without this the round-1 skip is free and a 2-turn freeze costs the unit
        // THREE turns — the round-1 slot plus two more ticked by advanceSlot.
        // (Other forced-commit causes — doomed-to-burn, dead — are not skipped
        // turns: those units still take a real turn later and tick then.)
        (0, abilityExecutor_js_1.tickUnitStatusEffects)(actingUnit, events);
        events.push({
            type: 'TURN_SKIPPED',
            sourceUnitInstanceId: actingUnit.instanceId,
            message: `${actingUnit.definitionSlug} is frozen — turn skipped`,
        });
        (0, encounterFlow_js_1.checkSpawnTriggers)(ws, events); // CAMPAIGN (A4): tick death may clear the board
        const afterTickWin = (0, winCondition_js_1.checkWinCondition)(ws, playerOneId, playerTwoId);
        if (afterTickWin.isOver) {
            events.push({ type: 'MATCH_OVER', winnerId: afterTickWin.winnerId ?? undefined, ...(afterTickWin.reason ? { message: afterTickWin.reason } : {}) });
            updateGoalStats(ws, events);
            return { success: true, updatedState: ws, events, matchOver: true, winnerId: afterTickWin.winnerId };
        }
    }
    // Capture start-of-turn position for endgame drain comparison (round 11+) and
    // stash the mid-turn context so later phases (possibly separate HTTP calls)
    // can finalize correctly.
    ws.turnContext = {
        actingUnitId: actingUnit.instanceId,
        startPos: { ...actingUnit.position },
        visited: [{ ...actingUnit.position }],
        forcedCommit,
        seq: -1,
    };
    return null;
}
/** Process ONE game action against the open turn. The SERVER rolls inside here. */
function applyGameActionInternal(ws, action, submittingPlayerId, playerOneId, playerTwoId, abilityMap, events) {
    const tc = ws.turnContext;
    if (!tc)
        throw new TurnValidationError('No turn in progress');
    const actingUnit = ws.units.find((u) => u.instanceId === tc.actingUnitId);
    if (!actingUnit)
        throw new TurnValidationError('Acting unit not found');
    // The acting unit can die MID-TURN (Thorns retaliation on its own attack).
    // Skip remaining actions instead of rejecting the turn (mirrors the original
    // loop's `if (!actingUnit.isAlive) continue`).
    if (!actingUnit.isAlive)
        return { matchOver: false, winnerId: null };
    if (action.unitInstanceId !== tc.actingUnitId) {
        throw new TurnValidationError('Must act with the current initiative unit');
    }
    const wasMove = action.type === 'MOVE' || action.type === 'CHARGE';
    if (action.type === 'MOVE')
        processMove(ws, action, submittingPlayerId, events);
    if (action.type === 'CHARGE')
        processCharge(ws, action, submittingPlayerId, events);
    if (action.type === 'USE_ABILITY')
        processUseAbility(ws, action, submittingPlayerId, events, abilityMap);
    // CAMPAIGN (A5): a routed ally standing on its current waypoint advances to
    // the next one (loop handles waypoints stacked on the same tile).
    if (wasMove) {
        const doctrine = ws.allies?.[actingUnit.instanceId];
        if (doctrine?.mode === 'route') {
            while (doctrine.routeIndex < doctrine.waypoints.length) {
                const wp = doctrine.waypoints[doctrine.routeIndex];
                if (actingUnit.position.x === wp.x && actingUnit.position.y === wp.y)
                    doctrine.routeIndex += 1;
                else
                    break;
            }
        }
    }
    // CAMPAIGN (A4): round/room_cleared triggers fire after every action — BEFORE
    // the win check, so a cleared board spawns its wave rather than ending the
    // match.
    //
    // DOOR triggers deliberately do NOT fire here (no mover is passed). Spawning
    // a unit mid-turn orphans the rest of the mover's queued turn exactly the way
    // a mid-turn room transition does — the guard lands in the path of an
    // already-queued CHARGE and the action is rejected ("Charge destination is
    // not reachable"). That is the same D2 Goblinopolis bug the room transition
    // below was moved to end-of-turn to avoid; the sibling case was missed until
    // campaign 3's e8 exposed it. Door triggers now fire in finalizeTurnInternal,
    // matched against turnContext.visited so stepping on the tile and moving on
    // still springs the ambush.
    // Record on ANY position change, not just MOVE/CHARGE — a move_self leap
    // (USE_ABILITY) that lands on the trigger tile must spring the ambush too,
    // the same set of movements the room transition below already honors
    // ("covers MOVE, CHARGE and move_self landings"). [Fable review of 5fc1aad]
    if (ws.turnContext) {
        const v = ws.turnContext.visited ?? (ws.turnContext.visited = []);
        const last = v[v.length - 1];
        if (!last || last.x !== actingUnit.position.x || last.y !== actingUnit.position.y) {
            v.push({ ...actingUnit.position });
        }
    }
    (0, encounterFlow_js_1.checkSpawnTriggers)(ws, events);
    const winCheck = (0, winCondition_js_1.checkWinCondition)(ws, playerOneId, playerTwoId);
    if (winCheck.isOver) {
        events.push({ type: 'MATCH_OVER', winnerId: winCheck.winnerId ?? undefined, ...(winCheck.reason ? { message: winCheck.reason } : {}) });
        return { matchOver: true, winnerId: winCheck.winnerId };
    }
    return { matchOver: false, winnerId: null };
}
/** END_TURN: cooldowns, durations, initiative advance, endgame drain, win check. Clears turnContext. */
/**
 * Round-1 bookkeeping after a unit is committed: either transition to round 2
 * (both sides fully committed) or hand the commit turn to whichever player
 * still has uncommitted alive units. Extracted from finalizeTurnInternal so
 * autoSkipRound1FrozenPlayers can advance through auto-committed units with
 * EXACTLY the code the manual path runs — a duplicated transition here is the
 * kind of thing that drifts.
 */
function advanceRound1AfterCommit(ws, committerPlayerId, playerOneId, playerTwoId, events) {
    const initiative = ws.initiative;
    // Check if both teams have committed all alive units
    const otherPlayerId = committerPlayerId === playerOneId ? playerTwoId : playerOneId;
    const myAliveLeft = ws.units.filter((u) => u.ownerPlayerId === committerPlayerId && u.isAlive && !initiative.order.includes(u.instanceId)).length;
    const theirAliveLeft = ws.units.filter((u) => u.ownerPlayerId === otherPlayerId && u.isAlive && !initiative.order.includes(u.instanceId)).length;
    if (myAliveLeft === 0 && theirAliveLeft === 0) {
        // Transition to round 2
        initiative.order = buildFinalOrder(initiative.order, ws.units, initiative.round1FirstPlayerId, playerOneId, playerTwoId);
        initiative.isRound1 = false;
        initiative.slot = -1; // will be set by advanceSlot below (start at -1 so advance gives 0)
        // Temporarily set slot to -1 and advance
        const firstSlot = advanceSlot({ ...initiative, slot: -1 }, ws.units, events);
        initiative.slot = firstSlot.slot;
        initiative.activeUnitId = firstSlot.activeUnitId;
        ws.turnNumber += firstSlot.skippedSlots;
        // ⚠ ROUNDS ARE ORDER WRAPS, IN EVERY MATCH. Arena used to derive them as
        // turnNumber/8, which was exactly equivalent while every slot — dead ones
        // included — consumed a turn number. Now that dead slots consume nothing,
        // a lap of the order is no longer 8 turns, so deriving from turnNumber
        // would drift the round (and with it the round-11 endgame) further out of
        // step with every death. Campaigns were already wrap-based because spawns
        // vary the order length (A4); arena now shares that definition.
        ws.roundNumber = 2;
        (0, encounterFlow_js_1.checkSpawnTriggers)(ws, events); // round-trigger waves due at round 2
        // Reset all turn flags at round boundary
        for (const u of ws.units) {
            u.hasMovedThisTurn = false;
            u.hasActedThisTurn = false;
        }
        const firstUnit = ws.units.find((u) => u.instanceId === firstSlot.activeUnitId);
        ws.activePlayerId = firstUnit?.ownerPlayerId ?? otherPlayerId;
    }
    else {
        // Stay in round 1: next player is whoever has uncommitted alive units
        const otherHasAlive = ws.units.some((u) => u.ownerPlayerId === otherPlayerId && u.isAlive && !initiative.order.includes(u.instanceId));
        ws.activePlayerId = otherHasAlive ? otherPlayerId : committerPlayerId;
        initiative.activeUnitId = null;
    }
}
/**
 * AUTO-SKIP a round-1 player whose every choosable unit is frozen (owner,
 * 2026-08-23: "if the only character you can choose is Frozen, it should just
 * auto end turn — don't make a player log in to do nothing").
 *
 * Rounds 2+ already work this way: advanceSlot skips frozen slots inside the
 * previous submit, so the frozen player never receives a turn. Round 1 was the
 * gap — commitment turns are per-player choices, so the engine handed the turn
 * over and waited for a bare END_TURN that could only ever do one thing. This
 * performs that bare END_TURN's forced commit inline, with identical
 * semantics: tick + TURN_SKIPPED (rulebook TRN-6 — durations tick on the
 * skipped turn), commit into the order, same turn-number accounting.
 *
 * Deliberately gated on EVERY uncommitted alive unit being frozen — the
 * rarer forced-commit causes (a unit doomed to its own burning tick) still
 * require the player's explicit END_TURN, because that unit takes a real turn
 * later and auto-spending it would surprise. ROOTED units never qualify: they
 * can still act (MOV-4), so their player logs in as normal.
 *
 * Ping-pong is real: after this player's units auto-commit, the OTHER player
 * may be in the same state, so loop until someone can act or round 1 ends.
 * Bounded by the order length; each iteration commits exactly one unit.
 */
function autoSkipRound1FrozenPlayers(ws, playerOneId, playerTwoId, events) {
    for (let guard = 0; guard < 32 && ws.initiative.isRound1; guard++) {
        const pid = ws.activePlayerId;
        const uncommitted = ws.units.filter((u) => u.ownerPlayerId === pid && u.isAlive && !ws.initiative.order.includes(u.instanceId));
        if (uncommitted.length === 0)
            return; // advanceRound1AfterCommit owns this case
        const frozen = (u) => u.statusEffects.some((se) => se.slug === 'frozen');
        if (!uncommitted.every(frozen))
            return; // someone can act (or must press END_TURN themselves)
        const unit = uncommitted[0];
        (0, abilityExecutor_js_1.tickUnitStatusEffects)(unit, events);
        events.push({
            type: 'TURN_SKIPPED',
            sourceUnitInstanceId: unit.instanceId,
            message: `${unit.definitionSlug} is frozen — turn skipped`,
        });
        ws.initiative.order.push(unit.instanceId);
        advanceRound1AfterCommit(ws, pid, playerOneId, playerTwoId, events);
        // Same accounting as the manual bare-END_TURN submission this replaces:
        // the skipped slot consumes a turn number, and arena rounds re-derive.
        ws.turnNumber++;
    }
}
function finalizeTurnInternal(ws, submittingPlayerId, playerOneId, playerTwoId, events) {
    const initiative = ws.initiative;
    const isRound1 = initiative.isRound1;
    const tc = ws.turnContext;
    if (!tc)
        throw new TurnValidationError('No turn in progress');
    const actingUnit = ws.units.find((u) => u.instanceId === tc.actingUnitId);
    if (!actingUnit)
        throw new TurnValidationError('Acting unit not found');
    const forcedCommit = tc.forcedCommit;
    const startPos = tc.startPos;
    let matchOver = false;
    let winnerId = null;
    if (!forcedCommit) {
        (0, abilityExecutor_js_1.tickUnitCooldowns)(actingUnit);
        // Decrement the acting unit's status durations now that its turn is over.
        // (Frozen units that never act are ticked in advanceSlot.)
        (0, abilityExecutor_js_1.decrementStatusDurations)(actingUnit, events);
    }
    // CAMPAIGN (A4): door-driven room transition fires at END of the acting
    // unit's turn — every queued action has resolved in the room it was aimed
    // at, and stepping through the door is the turn's last act. Requires that
    // the unit actually moved this turn (startPos differs — covers MOVE, CHARGE
    // and move_self landings) and survived it (thorns/burn can kill mid-turn).
    // Must run BEFORE advanceSlot/buildFinalOrder: abandoning enemies edits
    // initiative.order.
    // CAMPAIGN (A4): door-triggered waves fire HERE, not at the action site (see
    // the note there). Matched against the whole turn's tile trail, and BEFORE
    // the room transition below — a sprung ambush leaves living enemies on the
    // board, which is what shuts an 'on_clear' door again.
    if (!forcedCommit && actingUnit.isAlive) {
        (0, encounterFlow_js_1.checkSpawnTriggers)(ws, events, actingUnit, tc.visited);
    }
    // ⚠ DO NOT RE-ADD A "MOVED THIS TURN" REQUIREMENT HERE. It used to read
    // `&& position !== startPos`, and that was a hard softlock:
    //
    //   1. A unit steps onto the door while enemies are still alive. An
    //      'on_clear' door is shut, so maybeRoomTransition correctly declines.
    //   2. The party kills the last enemy. The door is now OPEN.
    //   3. That unit is already standing on the door and has no reason to move
    //      again — the door tile is its best-scoring position.
    //   4. The transition only fired on MOVEMENT, so it never fires again. The
    //      party mills at an open door until the turn cap.
    //
    // Measured at 13-15% of e8 medium games (campaignSim flagged them as
    // "draws (stall)"), and every stalled game had the same fingerprint: room
    // cleared, foesAlive 0, door active, and a party unit parked ON the door.
    // It was scored as difficulty, which is part of why e8 read as a melee WALL
    // (13%) in the battery.
    //
    // This is a LIVE GAME BUG, not just a sim artifact: a human who parks a
    // unit on the door before clearing the room has to step off and back on to
    // unstick it.
    //
    // The correct rule is the one this function's own docstring states — "a
    // party unit ENDED ITS TURN on an active exit door". Whether it moved to
    // get there is irrelevant; what matters is that the door may have OPENED
    // while it stood there. Firing at end-of-turn (rather than mid-turn) is
    // what protects the mover's queued actions; the movement test never did.
    // THE COST OF THE CROSSING (owner spec 2026-08-31). Charged at the end of the
    // unit's own turn, before the door is tested, so a party that dawdles at an
    // open door pays for the hesitation. Inert outside rooms that have an exit.
    if (!forcedCommit) {
        (0, encounterFlow_js_1.applyRoomAttrition)(ws, actingUnit, events);
    }
    let crossedRoom = false;
    if (!forcedCommit && actingUnit.isAlive) {
        crossedRoom = (0, encounterFlow_js_1.maybeRoomTransition)(ws, actingUnit, events);
    }
    // ⚠ CAPTURED BEFORE the advance below, which is what increments the round.
    // It used to be read after, back when the round was re-derived from
    // turnNumber further down — so with wrap-based counting it saw the ALREADY
    // incremented value and the `prevRound < 11` edge test could never fire.
    // (Campaigns, which have always been wrap-based, had this bug latently.)
    const prevRound = ws.roundNumber;
    if (isRound1) {
        // Commit acting unit
        initiative.order.push(actingUnit.instanceId);
        advanceRound1AfterCommit(ws, submittingPlayerId, playerOneId, playerTwoId, events);
    }
    else {
        // Round 2+: advance slot
        // A room crossing already put the order at slot 0 (the new room starts at
        // the top). Advance FROM -1 so slot 0 is the next to act instead of being
        // skipped (audit 2026-12-04 P1-2). Not a new lap, so no round increment.
        const next = crossedRoom
            ? { ...advanceSlot({ ...initiative, slot: -1 }, ws.units, events), newRoundStarted: false }
            : advanceSlot(initiative, ws.units, events);
        if (next.newRoundStarted) {
            for (const u of ws.units) {
                u.hasMovedThisTurn = false;
                u.hasActedThisTurn = false;
            }
            ws.roundNumber += 1; // one lap of the order = one round
            if (ws.objective || ws.encounterProgress) {
                (0, encounterFlow_js_1.checkSpawnTriggers)(ws, events); // round-trigger waves due this round
            }
        }
        initiative.slot = next.slot;
        initiative.activeUnitId = next.activeUnitId;
        const nextUnit = ws.units.find((u) => u.instanceId === next.activeUnitId);
        ws.activePlayerId = nextUnit?.ownerPlayerId ?? ws.activePlayerId;
        // Each skipped slot (dead or frozen) counts as a turn in the initiative cycle
        ws.turnNumber += next.skippedSlots;
    }
    ws.turnNumber++;
    events.push({ type: 'TURN_ENDED' });
    // Owner 2026-08-23: a round-1 player whose only choosable units are frozen
    // is skipped HERE, inside this submit — mirroring how advanceSlot already
    // skips frozen slots in rounds 2+ — so they never receive a do-nothing turn.
    // Runs before the win check below, which therefore also covers any deaths
    // from the skipped units' status ticks (frozen + burning).
    if (ws.initiative.isRound1)
        autoSkipRound1FrozenPlayers(ws, playerOneId, playerTwoId, events);
    // ── Endgame: announce start of round 11, then apply drain ─────────────────
    if (ws.roundNumber >= 11 && prevRound < 11) {
        events.push({ type: 'ENDGAME_STARTED', message: 'Endgame — units that end their turn farther from their nearest enemy take 1 damage.' });
    }
    if (ws.roundNumber >= 11 && !isRound1 && actingUnit.isAlive && !forcedCommit) {
        const enemies = ws.units.filter((u) => u.isAlive && u.ownerPlayerId !== actingUnit.ownerPlayerId);
        if (enemies.length > 0) {
            const distBefore = Math.min(...enemies.map((e) => (0, boardUtils_js_1.manhattanDistance)(startPos, e.position)));
            const distAfter = Math.min(...enemies.map((e) => (0, boardUtils_js_1.manhattanDistance)(actingUnit.position, e.position)));
            if (distAfter > distBefore) {
                (0, abilityExecutor_js_1.takeDamage)(actingUnit, 1, events, actingUnit.instanceId, (actual) => {
                    events.push({ type: 'ENDGAME_DRAIN', sourceUnitInstanceId: actingUnit.instanceId, targetUnitInstanceId: actingUnit.instanceId, value: actual, message: 'Retreated — 1 drain' });
                });
            }
        }
    }
    // A skipped slot's status tick (advanceSlot ticks frozen units, which now
    // includes burning DoT) can end the match without any MOVE/CHARGE/USE_ABILITY
    // action being processed this call — check here too. CAMPAIGN (A4): sweep
    // spawn triggers first for the same reason as the action-site sweep.
    (0, encounterFlow_js_1.checkSpawnTriggers)(ws, events);
    const endTurnWinCheck = (0, winCondition_js_1.checkWinCondition)(ws, playerOneId, playerTwoId);
    if (endTurnWinCheck.isOver) {
        matchOver = true;
        winnerId = endTurnWinCheck.winnerId;
        events.push({ type: 'MATCH_OVER', winnerId: winnerId ?? undefined, ...(endTurnWinCheck.reason ? { message: endTurnWinCheck.reason } : {}) });
    }
    delete ws.turnContext;
    return { matchOver, winnerId };
}
// ─── Single-shot processor (byte-identical to the pre-ROD2 monolith) ──────────
// Composed from the three phase internals above so there is exactly ONE
// implementation of the turn rules. Offline, puzzles, campaign, legacy online,
// and the whole test/solver battery depend on this staying identical.
/**
 * CAMPAIGN battle goals (A7): fold this turn's events into the running facts
 * goals are judged on. No-op without state.goalStats — arena never carries it.
 */
function updateGoalStats(ws, events) {
    const gs = ws.goalStats;
    const obj = ws.objective;
    if (!gs || !obj)
        return;
    const allySet = new Set(obj.allyIds ?? []);
    for (const e of events) {
        if (e.type === 'DAMAGE_DEALT' && e.targetUnitInstanceId === obj.mainId && (e.value ?? 0) > 0) {
            gs.mainTookDamage = true;
        }
        if (e.type === 'UNIT_DIED' && e.targetUnitInstanceId) {
            const dead = ws.units.find((u) => u.instanceId === e.targetUnitInstanceId);
            if (!dead)
                continue;
            if (dead.ownerPlayerId === obj.partyId && !allySet.has(dead.instanceId))
                gs.partyDeaths += 1;
            if (dead.ownerPlayerId === obj.enemyId)
                gs.lastEnemyKillerId = e.sourceUnitInstanceId;
        }
    }
}
function processTurn(state, submittedActions, submittingPlayerId, playerOneId, playerTwoId, abilityMap) {
    const ws = JSON.parse(JSON.stringify(state));
    const events = [];
    if (ws.activePlayerId !== submittingPlayerId)
        throw new TurnValidationError('It is not your turn');
    validateActionSequence(submittedActions);
    // Backward-compat: old matches created before the initiative system use legacy processing
    if (!ws.initiative) {
        return processLegacyTurn(ws, submittedActions, submittingPlayerId, playerOneId, playerTwoId, abilityMap, events);
    }
    const gameActions = submittedActions.filter((a) => a.type !== 'END_TURN');
    const early = beginTurnInternal(ws, gameActions, submittingPlayerId, playerOneId, playerTwoId, events);
    if (early) {
        delete ws.turnContext;
        return early;
    }
    let matchOver = false;
    let winnerId = null;
    for (const action of submittedActions) {
        if (action.type === 'END_TURN') {
            const r = finalizeTurnInternal(ws, submittingPlayerId, playerOneId, playerTwoId, events);
            matchOver = r.matchOver;
            winnerId = r.winnerId;
            break;
        }
        const r = applyGameActionInternal(ws, action, submittingPlayerId, playerOneId, playerTwoId, abilityMap, events);
        if (r.matchOver) {
            matchOver = true;
            winnerId = r.winnerId;
            break;
        }
    }
    // Safety: the single-shot path always finalizes within one call, so turnContext
    // must never leak into its output (a mid-action win breaks before END_TURN).
    if (ws.turnContext)
        delete ws.turnContext;
    updateGoalStats(ws, events);
    return { success: true, updatedState: ws, events, matchOver, winnerId };
}
// ─── Incremental API (roll-on-demand online: ROD3 calls these across HTTP) ─────
// Each takes the persisted state, deep-copies it, mutates, and returns the new
// state. ws.turnContext is the mid-turn handoff and must be stored between calls.
/** Open a turn: establish the acting unit + run start-of-turn effects ONCE.
 *  `firstAction` names the acting unit (round 1) / is validated against the
 *  predetermined unit (round 2+); pass null for a bare-END_TURN forced commit. */
function beginTurn(state, firstAction, submittingPlayerId, playerOneId, playerTwoId) {
    const ws = JSON.parse(JSON.stringify(state));
    const events = [];
    if (ws.activePlayerId !== submittingPlayerId)
        throw new TurnValidationError('It is not your turn');
    if (!ws.initiative)
        throw new TurnValidationError('Legacy match does not support incremental turns');
    if (ws.turnContext)
        throw new TurnValidationError('A turn is already in progress');
    const gameActions = firstAction ? [firstAction] : [];
    const early = beginTurnInternal(ws, gameActions, submittingPlayerId, playerOneId, playerTwoId, events);
    if (early) {
        delete ws.turnContext;
        return early;
    }
    updateGoalStats(ws, events);
    return { success: true, updatedState: ws, events, matchOver: false, winnerId: null };
}
/** Resolve ONE action against the open turn. The server rolls here. */
function applyAction(state, action, submittingPlayerId, playerOneId, playerTwoId, abilityMap) {
    const ws = JSON.parse(JSON.stringify(state));
    const events = [];
    if (ws.activePlayerId !== submittingPlayerId)
        throw new TurnValidationError('It is not your turn');
    if (!ws.turnContext)
        throw new TurnValidationError('No turn in progress — call beginTurn first');
    const r = applyGameActionInternal(ws, action, submittingPlayerId, playerOneId, playerTwoId, abilityMap, events);
    updateGoalStats(ws, events);
    return { success: true, updatedState: ws, events, matchOver: r.matchOver, winnerId: r.winnerId };
}
/** Finalize the open turn and advance initiative. */
function endTurn(state, submittingPlayerId, playerOneId, playerTwoId) {
    const ws = JSON.parse(JSON.stringify(state));
    const events = [];
    if (ws.activePlayerId !== submittingPlayerId)
        throw new TurnValidationError('It is not your turn');
    if (!ws.turnContext)
        throw new TurnValidationError('No turn in progress — call beginTurn first');
    const r = finalizeTurnInternal(ws, submittingPlayerId, playerOneId, playerTwoId, events);
    updateGoalStats(ws, events);
    return { success: true, updatedState: ws, events, matchOver: r.matchOver, winnerId: r.winnerId };
}
// ─── Action processors (unchanged from before) ────────────────────────────────
function validateActionSequence(actions) {
    if (!Array.isArray(actions) || actions.length === 0)
        throw new TurnValidationError('Turn must contain at least one action');
    if (actions.length > 4)
        throw new TurnValidationError('Too many actions in one turn');
    const endIdx = actions.findIndex((a) => a.type === 'END_TURN');
    if (endIdx === -1)
        throw new TurnValidationError('Turn must end with an END_TURN action');
    if (endIdx !== actions.length - 1)
        throw new TurnValidationError('END_TURN must be the last action');
    if (actions.filter((a) => a.type === 'END_TURN').length > 1)
        throw new TurnValidationError('Multiple END_TURN actions');
    if (actions.filter((a) => a.type === 'CHARGE').length > 1)
        throw new TurnValidationError('Cannot charge more than once per turn');
}
function processCharge(state, action, playerId, events) {
    const unit = findAndValidateUnit(state, action.unitInstanceId, playerId);
    if (unit.hasActedThisTurn)
        throw new TurnValidationError('Unit has already used its action this turn');
    if (unit.statusEffects.some((se) => se.slug === 'frozen'))
        throw new TurnValidationError('Unit is frozen and cannot act');
    if (unit.statusEffects.some((se) => se.slug === 'rooted'))
        throw new TurnValidationError('Unit is rooted and cannot move');
    if (!(0, boardUtils_js_1.isInBounds)(action.destination))
        throw new TurnValidationError('Destination is out of bounds');
    if ((0, boardUtils_js_1.isTileOccupied)(state.units.filter((u) => u.instanceId !== unit.instanceId), action.destination))
        throw new TurnValidationError('Destination tile is occupied');
    const distance = (0, boardUtils_js_1.manhattanDistance)(unit.position, action.destination);
    if (distance > (unit.movementRange ?? 3))
        throw new TurnValidationError('Charge destination out of movement range');
    const chargeReachable = (0, geometry_js_1.reachableFrom)(unit.position, unit, state.units, unit.movementRange ?? 3, state.terrain);
    if (!chargeReachable.some((p) => p.x === action.destination.x && p.y === action.destination.y))
        throw new TurnValidationError('Charge destination is not reachable (path blocked)');
    unit.position = action.destination;
    unit.hasActedThisTurn = true;
    events.push({ type: 'UNIT_MOVED', sourceUnitInstanceId: unit.instanceId, position: action.destination, message: `${unit.definitionSlug} charged` });
    (0, abilityExecutor_js_2.applyEntryHazard)(state, unit, events); // Move Again onto fire burns too (ruling 2026-12-04)
}
function processMove(state, action, playerId, events) {
    const unit = findAndValidateUnit(state, action.unitInstanceId, playerId);
    if (unit.hasMovedThisTurn)
        throw new TurnValidationError('Unit has already moved this turn');
    if (!(0, boardUtils_js_1.isInBounds)(action.destination))
        throw new TurnValidationError('Destination is out of bounds');
    if ((0, boardUtils_js_1.isTileOccupied)(state.units.filter((u) => u.instanceId !== unit.instanceId), action.destination))
        throw new TurnValidationError('Destination tile is occupied');
    const distance = (0, boardUtils_js_1.manhattanDistance)(unit.position, action.destination);
    // Rooted blocks movement, not standing still: a zero-distance MOVE ("hold
    // position") stays legal so a rooted unit can always satisfy the round-1
    // commitment requirement.
    if (distance > 0 && unit.statusEffects.some((se) => se.slug === 'rooted'))
        throw new TurnValidationError('Unit is rooted and cannot move');
    if (unit.statusEffects.some((se) => se.slug === 'frozen'))
        throw new TurnValidationError('Unit is frozen and cannot act');
    if (distance > (unit.movementRange ?? 3))
        throw new TurnValidationError('Destination out of movement range');
    if (distance > 0) {
        // CAMPAIGN-ONLY terrain folds in here: walls block (phasing passes
        // through), and reachableFrom never yields a wall as a destination.
        const reachable = (0, geometry_js_1.reachableFrom)(unit.position, unit, state.units, unit.movementRange ?? 3, state.terrain);
        if (!reachable.some((p) => p.x === action.destination.x && p.y === action.destination.y))
            throw new TurnValidationError('Destination is not reachable (path blocked)');
    }
    unit.position = action.destination;
    unit.hasMovedThisTurn = true;
    // A zero-distance MOVE is "hold position" (MOV-4); tag it so the log can say so (GX-007).
    events.push({ type: 'UNIT_MOVED', sourceUnitInstanceId: unit.instanceId, position: action.destination, ...(distance === 0 ? { message: `${unit.definitionSlug} held position` } : {}) });
    (0, abilityExecutor_js_2.applyEntryHazard)(state, unit, events); // walked into a hazard (A2)
}
function processUseAbility(state, action, playerId, events, abilityMap) {
    const unit = findAndValidateUnit(state, action.unitInstanceId, playerId);
    if (unit.statusEffects.some((se) => se.slug === 'frozen'))
        throw new TurnValidationError('Unit is frozen and cannot act');
    if (unit.hasActedThisTurn)
        throw new TurnValidationError('Unit has already used an ability this turn');
    const unitAbilities = unit.abilities ?? [];
    if (!unitAbilities.includes(action.abilitySlug))
        throw new TurnValidationError('Unit does not have ability: ' + action.abilitySlug);
    const ability = abilityMap.get(action.abilitySlug);
    if (!ability)
        throw new TurnValidationError('Unknown ability: ' + action.abilitySlug);
    const cooldown = unit.cooldowns[action.abilitySlug] ?? 0;
    if (cooldown > 0)
        throw new TurnValidationError('Ability on cooldown (' + cooldown + ' turns remaining)');
    if (!(0, boardUtils_js_1.isInBounds)(action.target))
        throw new TurnValidationError('Target position is out of bounds');
    if (ability.targetingType !== 'self') {
        // Line abilities: target is a direction indicator, range measured in steps (Chebyshev)
        // All others: Manhattan distance
        const rangeDistance = ability.targetingType === 'line'
            ? (0, boardUtils_js_1.chebyshevDistance)(unit.position, action.target)
            : (0, boardUtils_js_1.manhattanDistance)(unit.position, action.target);
        if (rangeDistance > ability.range)
            throw new TurnValidationError('Target out of range');
    }
    // Leap (move_self): the caster ends the cast standing on the target tile, so
    // that tile must be free. Nothing in BETWEEN is checked — a leap passes over
    // units by design, which is the whole point of giving melee some reach.
    if (ability.effects.some((e) => e.type === 'move_self')) {
        const occupant = (0, boardUtils_js_1.getUnitAtPosition)(state.units.filter((u) => u.isAlive), action.target);
        if (occupant && occupant.instanceId !== unit.instanceId) {
            throw new TurnValidationError('Cannot leap onto an occupied tile');
        }
        if ((0, geometry_js_1.isTerrainBlocked)(state.terrain, action.target)) {
            throw new TurnValidationError('Cannot leap onto a wall');
        }
    }
    // CAMPAIGN-ONLY (A2): a placed AoE needs wall-clear sight to its CENTER (the
    // eye of the storm), and the eye itself cannot be a wall. Units never block
    // area placement (arena rule preserved); walls do. No terrain = no checks.
    // LEAPS are exempt from the sight rule — a leap passes OVER walls and its
    // blast is centred where the caster LANDS (landing-on-wall is rejected above;
    // the blast still spreads wall-aware from the landing tile).
    if (ability.targetingType === 'aoe' && ability.range > 0 && state.terrain
        && !ability.effects.some((e) => e.type === 'move_self')) {
        if ((0, geometry_js_1.isTerrainBlocked)(state.terrain, action.target)) {
            throw new TurnValidationError('Cannot centre an area effect on a wall');
        }
        if ((0, geometry_js_1.wallsBlockLine)(unit.position, action.target, state.terrain)) {
            throw new TurnValidationError('No sight to the centre tile (blocked by a wall)');
        }
    }
    if (ability.targetingType === 'single') {
        const targetUnit = (0, boardUtils_js_1.getUnitAtPosition)(state.units.filter((u) => u.isAlive), action.target);
        if (!targetUnit)
            throw new TurnValidationError('No unit at target position');
        // OWNERSHIP (owner report 2026-08-23: "it should be only enemies as valid
        // targets across the board"). A harmful single-target ability may not be
        // aimed at your own side — including yourself. Nothing checked this before:
        // the Ranger's Arrow would happily target a teammate six tiles away, and
        // melee only looked well-behaved because an ally is rarely adjacent.
        // Beneficial abilities (Heal, Ward, Purify) invert the rule — they are for
        // allies and may not be aimed at an enemy.
        // Scope is SINGLE-target aiming only: area and line abilities still hit
        // whatever they catch, friend included (ABL-9/ABL-10), which is a
        // deliberate rule several puzzles are built on.
        const alliedTarget = targetUnit.ownerPlayerId === unit.ownerPlayerId;
        if ((0, abilityTargeting_js_1.canAimAtAlly)(ability)) {
            if (!alliedTarget)
                throw new TurnValidationError('That ability can only be used on your own units');
        }
        else if (alliedTarget) {
            throw new TurnValidationError('That ability can only target enemies');
        }
        // EXECUTE WINDOW (owner report 2026-08-28). Kill Shot used to accept ANY
        // enemy: the cast was legal, the once-per-battle special was consumed, and
        // applyDamage then quietly emitted "Kill Shot failed — target HP too high"
        // and did nothing. Spending your special on a no-op is not a play the
        // player chose, it is a UI lie they were allowed to act on. The window is
        // now part of TARGET LEGALITY, so the engine refuses the cast and the
        // client (which shares executeWouldFail) never offers the target at all.
        // Threshold is per-target: flat 22 in arena, or the campaign L6+ 25%-of-max
        // floor, whichever is higher — see executeThreshold.
        if ((0, abilityExecutor_js_2.executeWouldFail)(ability, targetUnit)) {
            throw new TurnValidationError('Target is above the execute threshold — Kill Shot cannot kill it yet');
        }
        // LOS: single-target abilities are blocked by a living unit on a true line
        // (orthogonal/diagonal) between caster and target; non-aligned targets are
        // never blocked. Push abilities (Fear) are exempt — mirrors the client's
        // targeting UI exactly. Line/AoE/self are LOS-free by design.
        const hasPushEffect = ability.effects.some((e) => e.type === 'push');
        if (!hasPushEffect && !(0, geometry_js_1.hasLineOfSight)(unit.position, action.target, state.units, [unit.instanceId, targetUnit.instanceId], state.terrain)) {
            throw new TurnValidationError('No line of sight to target');
        }
    }
    // The client may steer a displacement (which cardinal Fear shoves toward,
    // which corner a diagonal Shadow Grasp cuts). That choice MUST be checked
    // against the options the rules actually offer: it used to be passed straight
    // through to applyPush, so a crafted pushDestination could shove a unit any
    // distance in any direction — including toward the caster.
    if (action.pushDestination) {
        const disp = ability.effects.find((e) => e.type === 'push' || e.type === 'pull');
        if (!disp || disp.distance === undefined) {
            throw new TurnValidationError('Ability has no displacement to steer');
        }
        const displaced = (0, boardUtils_js_1.getUnitAtPosition)(state.units.filter((u) => u.isAlive), action.target);
        if (!displaced)
            throw new TurnValidationError('No unit at target position');
        const blocked = (p) => (0, geometry_js_1.isTerrainBlocked)(state.terrain, p) || state.units.some((u) => u.isAlive && u.instanceId !== displaced.instanceId && u.position.x === p.x && u.position.y === p.y);
        const distance = disp.distance;
        const legal = disp.type === 'pull'
            ? (0, boardUtils_js_1.calculatePullOptions)(displaced.position, unit.position, distance, blocked)
            : (0, boardUtils_js_1.calculatePushOptions)(displaced.position, unit.position, distance, blocked);
        if (!legal.some((p) => p.x === action.pushDestination.x && p.y === action.pushDestination.y)) {
            throw new TurnValidationError('Illegal displacement destination');
        }
    }
    events.push({ type: 'ABILITY_USED', sourceUnitInstanceId: unit.instanceId, position: action.target, message: `Used ${ability.name}`, abilitySlug: ability.slug });
    (0, abilityExecutor_js_2.executeAbility)({ state, caster: unit, targetPosition: action.target, ability, events, pushDestination: action.pushDestination });
    // Charges (campaign E0): while a spare charge remains, spend it instead of
    // starting the cooldown — the ability stays available (cooldown 0) for the
    // next use. The LAST use writes the cooldown as normal, which for 99-cooldown
    // specials means "done for the encounter", same as arena.
    if (ability.cooldownTurns > 0) {
        const spare = unit.extraCharges?.[action.abilitySlug] ?? 0;
        if (spare > 0)
            unit.extraCharges[action.abilitySlug] = spare - 1;
        else
            unit.cooldowns[action.abilitySlug] = ability.cooldownTurns;
    }
    unit.hasActedThisTurn = true;
}
function findAndValidateUnit(state, unitInstanceId, playerId) {
    const unit = state.units.find((u) => u.instanceId === unitInstanceId);
    if (!unit)
        throw new TurnValidationError('Unit not found: ' + unitInstanceId);
    if (!unit.isAlive)
        throw new TurnValidationError('Unit is dead');
    if (unit.ownerPlayerId !== playerId)
        throw new TurnValidationError('Unit does not belong to you');
    return unit;
}
function generateInstanceId() { return nextEventId(); }
// Legacy processor for matches created before the initiative system
function processLegacyTurn(ws, submittedActions, submittingPlayerId, playerOneId, playerTwoId, abilityMap, events) {
    validateActionSequence(submittedActions);
    let matchOver = false;
    let winnerId = null;
    for (const action of submittedActions) {
        if (action.type === 'END_TURN') {
            const otherPlayerId = submittingPlayerId === playerOneId ? playerTwoId : playerOneId;
            ws.activePlayerId = otherPlayerId;
            ws.turnNumber++;
            ws.roundNumber = roundFromTurn(ws.turnNumber);
            events.push({ type: 'TURN_ENDED' });
            break;
        }
        if (action.type === 'MOVE')
            processMove(ws, action, submittingPlayerId, events);
        if (action.type === 'CHARGE')
            processCharge(ws, action, submittingPlayerId, events);
        if (action.type === 'USE_ABILITY')
            processUseAbility(ws, action, submittingPlayerId, events, abilityMap);
        const winCheck = (0, winCondition_js_1.checkWinCondition)(ws, playerOneId, playerTwoId);
        if (winCheck.isOver) {
            matchOver = true;
            winnerId = winCheck.winnerId;
            events.push({ type: 'MATCH_OVER', winnerId: winnerId ?? undefined, ...(winCheck.reason ? { message: winCheck.reason } : {}) });
            break;
        }
    }
    updateGoalStats(ws, events);
    return { success: true, updatedState: ws, events, matchOver, winnerId };
}
//# sourceMappingURL=turnProcessor.js.map