/**
 * encounterFlow.ts — CAMPAIGN-ONLY waves, doors, and rooms (ENCOUNTER_SPEC A4).
 *
 * Everything here is keyed off MatchState.encounterProgress, which arena
 * matches never carry — with it absent every export is a no-op (the
 * arena-untouched invariant).
 *
 * Initiative weave (owner 2026-08-14): the party's committed order NEVER
 * resets. New enemies are INSERTED into the existing order so the alternating
 * PC/enemy pattern re-forms — each spawn goes after a party unit that has no
 * enemy following it (in order), extras append at the end. A spawn whose slot
 * is still ahead of the current position acts THIS round; one woven behind it
 * acts from the next round (no time travel). `surprise` spawns carry
 * skipFirstSlot and sit out their first slot entirely.
 */
import { MatchState, UnitInstance, GameEvent, BoardPosition, PendingWave } from '../types/matchState.js';
/** Any waves or rooms still to come? Suppresses kill-all / the mercy rule. */
export declare function hasPendingContent(state: MatchState): boolean;
/**
 * Insert spawned units into the initiative order per the owner's weave rule.
 * Round 1 special case: order is still being committed — spawns simply join
 * the committable pool (they'll be woven by buildFinalOrder-equivalent flow);
 * we append their ids nowhere and let round-1 commitment logic handle them?
 * NO — enemies in campaigns are committed by the ENEMY player's round-1 turns.
 * A spawn during round 1 appends to the un-committed pool automatically (it is
 * simply a new unit the enemy side has not committed yet). Only a round-2+
 * spawn needs explicit insertion, which is what this function does.
 */
export declare function weaveIntoInitiative(state: MatchState, spawned: UnitInstance[], events: GameEvent[]): void;
/** Spawn one wave's units onto the current board and weave them in. */
export declare function spawnWave(state: MatchState, wave: PendingWave, events: GameEvent[]): void;
/**
 * Fire any due triggers. Call after every resolved action (mover = the unit
 * that just finished a MOVE/CHARGE, if any) and at round starts.
 */
export declare function checkSpawnTriggers(state: MatchState, events: GameEvent[], mover?: UnitInstance, 
/** Tiles the mover occupied this turn (turnContext.visited). Defaults to its
 *  current tile. Door triggers match against ALL of them, so a unit that
 *  stepped on the tile and moved on still springs the ambush. */
moverTiles?: BoardPosition[]): void;
/**
 * Room transition: a party unit ENDED ITS TURN on an active exit door,
 * having moved this turn (the caller enforces both — see finalizeTurnInternal;
 * firing mid-turn orphaned the rest of the mover's queued actions).
 * on_clear doors require the board clear of living enemies (room_cleared
 * waves fire BEFORE this check, so a clear that spawns a wave shuts the door
 * again); 'always' doors work mid-fight and the survivors FOLLOW THE PARTY
 * THROUGH (owner ruling 2026-08-24: "if you have an open door, and you go
 * through it without killing all the baddies, the rest of the baddies should
 * follow you into the next room").
 *
 * They used to be DELETED from the match, which made an 'always' door a free
 * room-skip: walk out, and everything still standing simply ceased to exist.
 * Following is the better rule on every axis — it removes the exploit, it
 * makes the escape hatch an honest trade (you leave a bad position but bring
 * the problem with you), and it is what the fiction says happens when you run
 * from someone up a staircase.
 */
/**
 * The cost of a crossing. 1 damage to a party member at the end of its own turn
 * while the room it is in has an exit to reach.
 *
 * Owner spec, 2026-08-31: *"If everyone needs to get across, there needs to be a
 * cost. Tick one damage on each unit at the end of their turns, this encourages
 * playing strategically and advancing with reasonable speed."*
 *
 * ⚠ PARTY ONLY, DELIBERATELY. Ticking the enemies too would make waiting pay —
 * stand still and the garrison bleeds out for free — which is the exact
 * opposite of the pressure this exists to create.
 *
 * ⚠ ONLY IN ROOMS WITH A DOOR. An encounter with nothing to cross to has no
 * crossing to charge for, so this is inert in every single-room encounter and
 * in the last room of a multi-room one (its exitDoors are empty).
 *
 * ⚠ AND ONLY ONCE THE DOOR IS UNLOCKED (owner clarification 2026-08-31). The
 * clock starts when leaving becomes POSSIBLE — it is a charge for dawdling on
 * the threshold, not a tax on the fight itself. An 'on_clear' room does not
 * tick until its garrison is dead; a fight you cannot yet walk away from must
 * not bleed you for fighting it.
 */
export declare const ROOM_ATTRITION_DAMAGE = 1;
export declare function applyRoomAttrition(state: MatchState, unit: UnitInstance, events: GameEvent[]): void;
export declare function maybeRoomTransition(state: MatchState, mover: UnitInstance, events: GameEvent[]): boolean;
//# sourceMappingURL=encounterFlow.d.ts.map