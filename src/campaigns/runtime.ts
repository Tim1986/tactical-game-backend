/**
 * campaigns/runtime.ts — Pure campaign match construction, shared verbatim by
 * the backend sim harness (campaignSim.ts) and the mobile campaign runner
 * (via sync-engine). Whatever this builds is exactly what the player fights —
 * sims are only trustworthy because both sides call this one function.
 */
import { MatchState, UnitInstance, BoardPosition, InitiativeState, BOARD_WIDTH, BOARD_HEIGHT, PendingWave, PendingRoom, EncounterProgressState, TerrainState, AllyBehaviorState } from '../types/matchState.js';
import { UnitDefinition } from '../ai/types.js';
import { newInstanceId } from '../game/initialState.js';
import { isInBounds } from '../game/boardUtils.js';
import { GIFT_DAMAGE_BONUS } from '../game/abilityExecutor.js';
import { DEFAULT_UNITS, DEFAULT_ABILITIES } from '../ai/defaultData.js';
import { BoonDef, CampaignDefinition, CampaignDifficulty, CampaignEncounter, CampaignEnemy, TerrainSpec, WaveSpec } from './types.js';

/** Enemy HP multiplier per difficulty (applied to campaign enemies only). */
export const CAMPAIGN_HP_SCALE: Record<CampaignDifficulty, number> = {
  easy: 0.75, medium: 0.9, hard: 1.05, nightmare: 1.2,
};

/**
 * Player-side max-HP delta relative to arena values, by campaign level.
 * L1 starts stripped down (-8), L2 recovers half, L4 reaches baseline.
 */
export const PLAYER_HP_DELTA: Record<number, number> = { 1: -8, 2: -4, 3: -4, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0, 10: 0 };

// Level-up schedule (E0 ladder, settled 2026-08-17). Implemented per-unit in the
// mobile level-up UI (levelUpKind) and mirrored in campaignSim's choicesForLevel:
//   L2 main + 1 companion special · L3 other two · L4/L5 passives ·
//   L6 fork #1 (boon) · L7 main + 1 Deep Gift · L8 other two · L9 fork #2 (boon) ·
//   L10 specials get a SECOND CHARGE (max level).
// The build path honors whatever specialSlug/passiveSlug/deepGiftSlug the party
// has chosen; the only level gates here are the HP delta and the L10 perk.
export const MAX_CAMPAIGN_LEVEL = 10;

// ═══════════════════════════════════════════════════════════════════════════
// CAMPAIGN_GROWTH (Gate 1, owner-signed 2026-08-24) — the L6–L10 curve.
//
// THE ANCHOR: arena IS campaign L5. At L5 every chassis stat, special and
// passive equals its arena value exactly; growth exists only ABOVE it. This
// is invariant-tested (tests/anchorInvariant.test.ts) so an arena rebalance
// propagates automatically and campaign-side drift below L6 fails CI.
//
// ⚠ PER-CLASS BY DESIGN, not a universal table (owner: "Treat the growth
// tables as class growth tables, not universal growth tables"). The rung
// below is expressed PER DAMAGE EFFECT, so a multi-hit basic is paid twice —
// which is why the roster's one multi-hit class carries its own row.
//
// THE NORMALISING PRINCIPLE: growth is budgeted in damage PER TURN, then
// converted to per-effect for each class. Single-hit basics take the number
// straight; Rogue's Twin Strike (8+8) would DOUBLE it, so Rogue's row is
// halved and delayed to keep its per-turn growth at or below the field's:
//
//   per-turn growth   L6   L7   L8   L9   L10
//   field             +0   +1   +1   +2   +2
//   rogue             +0   +0   +0   +2   +2   (via +1/effect on two hits)
//
// Rogue trades earlier growth for equal growth at cap — deliberate. Its HP row
// used to be lighter for the same "don't blunt the glass cannon" reason; the
// owner overruled that on 2026-08-27 and Rogue's HP now matches the field
// (see the note on the rogue row below). Only the DAMAGE row is still shaped.
//
// ⚠ EXPLICITLY A STARTING POINT (owner). Conservative on purpose: "the more
// we scale the classes, the more the specials are going to become harder to
// tune." Revise per class from viabilityAudit evidence, never globally.
// ═══════════════════════════════════════════════════════════════════════════

export interface GrowthRung {
  /** Added to max health (and starting health) at this level. */
  maxHp: number;
  /** Added to EACH damage effect of the unit's BASIC attack. Specials are
   *  never touched — that is what keeps the anchor's contract checkable. */
  basicDamage: number;
}

const NO_GROWTH: GrowthRung = { maxHp: 0, basicDamage: 0 };

/** The field. Levels 1–5 are all zero: that is the anchor.
 *
 *  [B5, 2026-08-31] REDISTRIBUTED, same cap (+9 HP / +2 damage): the second
 *  damage point moved L9 → L10, because the owner describes the LAST level-up
 *  as the damage level ("at the very last level up [Rogue] gets +1 attack
 *  damage when other classes get +2") and the old table gave L10 damage to
 *  nobody — every class got +3 max HP at the cap. Deltas now read
 *  HP / DMG / HP / HP / DMG. */
const GROWTH_FIELD: Record<number, GrowthRung> = {
  6:  { maxHp: 3, basicDamage: 0 },
  7:  { maxHp: 3, basicDamage: 1 },
  8:  { maxHp: 6, basicDamage: 1 },
  9:  { maxHp: 9, basicDamage: 1 },
  10: { maxHp: 9, basicDamage: 2 },
};

/** Per-class overrides. Rogue: half damage rung (Twin pays it twice); its HP
 *  row now MATCHES the field. Add a row here rather than bending the field. */
const GROWTH_BY_CLASS: Record<string, Record<number, GrowthRung>> = {
  // ⚠ ROGUE'S HP MATCHES THE FIELD. It used to be a lighter row (2/3/4/5/6),
  // reasoning that the glass cannon should not be blunted. The owner played
  // it and overruled that outright (2026-08-27, medium run): "Rogue should be
  // getting as much max HP as the others, for SURE, Rogue needs it more than
  // anyone." At L8 the screen read "+3 max HP" for everyone and "+1" for
  // Rogue — "completely shafted... not at all what I wanted."
  //
  // ⚠ BUT DO NOT SIMPLY COPY THE FIELD ROW (3/3/6/6/9). The field takes its
  // L7 and L9 rungs as DAMAGE, and Rogue's damage is deliberately delayed to
  // the cap, so a straight copy leaves Rogue with literally NOTHING at L7 —
  // the level-up-screen design failure the old smoothing existed to prevent.
  // Both constraints are satisfiable at once: 3/4/6/6/9 is field-equal at
  // L6/L8/L9/L10 and one point AHEAD at L7, which is exactly the level the
  // field spends on damage that Rogue does not get. Every level grants
  // something visible and the cap is identical.
  //
  // The DAMAGE row is unchanged and is NOT a defect — the owner confirmed it
  // as intended in the same pass: "+1 attack at the end when other classes
  // get +2 attack." Twin Strike pays the rung twice, so +1/effect ≈ the
  // field's +2/turn.
  // [B5, 2026-08-31] Rogue's REPEAT report resolved. Same caps (+9 HP, +1 per
  // effect = the field's +2/turn through Twin Strike), but the shape honours
  // both of the owner's asks at once: the damage point lands at L10 — the
  // level he calls the damage level — and no level-up is ever a bare "+1 max
  // HP" again (3/2/2/2 spreads the HP so every rung is visible progress).
  // Four HP-first levels is the arithmetic consequence of ONE damage point
  // that must land last; the old failure was invisibility, not order.
  rogue: {
    6:  { maxHp: 3, basicDamage: 0 },
    7:  { maxHp: 5, basicDamage: 0 },
    8:  { maxHp: 7, basicDamage: 0 },
    9:  { maxHp: 9, basicDamage: 0 },
    10: { maxHp: 9, basicDamage: 1 },
  },
};

/** The growth a class has accrued by `level`. Below L6 this is always zero —
 *  the anchor. Unknown classes take the field row. */
export function campaignGrowthFor(classSlug: string, level: number): GrowthRung {
  if (level <= 5) return NO_GROWTH;
  const table = GROWTH_BY_CLASS[classSlug] ?? GROWTH_FIELD;
  return table[Math.min(level, MAX_CAMPAIGN_LEVEL)] ?? NO_GROWTH;
}

/** Player-facing summary for the level-up screen — BUILT from the constants
 *  above so the screen and the engine cannot drift (the DEEP_GIFTS pattern).
 *  Returns the DELTA gained on reaching `level`, or null if nothing changed. */
export function campaignGrowthDelta(classSlug: string, level: number): string | null {
  const now = campaignGrowthFor(classSlug, level);
  const prev = campaignGrowthFor(classSlug, level - 1);
  const parts: string[] = [];
  if (now.maxHp > prev.maxHp) parts.push(`+${now.maxHp - prev.maxHp} max HP`);
  if (now.basicDamage > prev.basicDamage) parts.push(`+${now.basicDamage - prev.basicDamage} basic-attack damage`);
  return parts.length ? parts.join(' · ') : null;
}

/** L10 perk: every party special gets a second charge — usable twice per
 *  encounter, back to back if the player likes (owner call 2026-08-17: charges,
 *  NOT a recharge cooldown — a cooldown forces burning the first use early to
 *  earn the second, charges reward setup). Implemented via
 *  UnitInstance.extraCharges; replaces the old dormant cooldown-7 perk. */
export const hasSecondSpecialChargeAtLevel = (level: number): boolean => level >= MAX_CAMPAIGN_LEVEL;

/** Deep Gifts (L7/L8): each unit picks ONE. Values PROVISIONAL — E0.4's gift
 *  harness measures them against all three representative parties, and a gift
 *  no party ever picks (or every party always picks) gets revised (movement's
 *  suspected buff is +2; armor is suspected strongest at 40% of the roster's
 *  whole AC spread). Damage is a flag consumed by abilityExecutor's giftBonus
 *  (+GIFT_DAMAGE_BONUS per damage effect); movement/armor are build-time stat
 *  deltas. ONE source of truth — sim, UI copy, and build all read this. */
// [B6, 2026-08-31] 1 → 2. Measured per class (GIFT1): at +1, movement was
// NEGATIVE for barbarian and ranger, ≤+3.4 for four more, and won nowhere —
// one dead option on six of eight classes. +2 movement is a different plan
// (reach the objective, kite, flank), priced to compete with +2 damage/+2 AC.
// The owner's +1-range idea stays on the table as a possible REPLACEMENT if
// the battery still shows movement dominated — it needs engine-wide reach
// support and deserves its own pass, not a smuggle.
export const GIFT_MOVEMENT_BONUS = 2;
export const GIFT_ARMOR_BONUS = 3;
export const DEEP_GIFTS = {
  // Descriptions are BUILT from the constants, not typed alongside them — the
  // player-facing text and the engine's behaviour cannot drift apart.
  damage: { name: 'Gift of Fangs', description: `+${GIFT_DAMAGE_BONUS} damage on every damaging effect.` },
  movement: { name: 'Gift of Stride', description: `+${GIFT_MOVEMENT_BONUS} movement range.`, movementRange: GIFT_MOVEMENT_BONUS },
  armor: { name: 'Gift of Stone', description: `+${GIFT_ARMOR_BONUS} armor class.`, armorClass: GIFT_ARMOR_BONUS },
} as const;
export type DeepGiftSlug = keyof typeof DEEP_GIFTS;

export interface CampaignUnitChoice {
  passiveSlug?: string;
  specialSlug?: string;
  /** Deep Gift (L7/L8) — validated against DEEP_GIFTS at build. */
  deepGiftSlug?: DeepGiftSlug;
}

/**
 * Builds a player-party unit at a campaign level. Below L5 the unit has its
 * basic attack ONLY (the engine's buildUnitInstance always auto-assigns a
 * special, which is why campaigns need this fork). Passive applies from L3.
 */
export function buildCampaignPlayerInstance(
  def: UnitDefinition,
  ownerId: string,
  position: BoardPosition,
  level: number,
  choice?: CampaignUnitChoice,
): UnitInstance {
  const basicSlug = def.abilities.find((s) => !def.specialOptions.includes(s)) ?? def.abilities[0];
  const specialSlug = choice?.specialSlug;
  const abilities = specialSlug ? [basicSlug, specialSlug] : [basicSlug];

  const passive = choice?.passiveSlug
    ? def.passiveOptions.find((p) => p.slug === choice.passiveSlug)
    : undefined;
  // Deep Gift (E0, L7/L8): one per unit. Unknown slugs throw — a silent no-op
  // gift would be the passiveFlags-typo bug all over again.
  const gift = choice?.deepGiftSlug !== undefined
    ? DEEP_GIFTS[choice.deepGiftSlug] : undefined;
  if (choice?.deepGiftSlug !== undefined && !gift) {
    throw new Error(`Unknown Deep Gift "${choice.deepGiftSlug}" for ${def.slug}`);
  }
  const growth = campaignGrowthFor(def.slug, level);
  const maxHealth = Math.max(1, def.maxHealth + (PLAYER_HP_DELTA[level] ?? 0) + growth.maxHp
    + (passive?.stat === 'maxHealth' ? (passive.value ?? 0) : 0));
  const armorClass = def.armorClass + (passive?.stat === 'armorClass' ? (passive.value ?? 0) : 0)
    + ((gift as { armorClass?: number } | undefined)?.armorClass ?? 0);
  const movementRange = def.movementRange + (passive?.stat === 'movementRange' ? (passive.value ?? 0) : 0)
    + ((gift as { movementRange?: number } | undefined)?.movementRange ?? 0);
  const passives = passive?.passiveFlag ? [...def.passives, passive.passiveFlag] : [...def.passives];
  if (choice?.deepGiftSlug === 'damage') passives.push('gift_damage');
  // CAMPAIGN_GROWTH's damage rung rides the UNIT (not a passive flag) because
  // it is a per-class NUMBER, not a boolean — abilityExecutor reads it when
  // the ability being resolved is this unit's basic attack.
  const basicDamageBonus = growth.basicDamage > 0 ? growth.basicDamage : undefined;

  const cooldowns: Record<string, number> = {};
  for (const s of abilities) cooldowns[s] = 0;
  // L10 (E0): the special gets a second charge. Lives on the unit, so it
  // serializes with match state through every transport untouched.
  const extraCharges = hasSecondSpecialChargeAtLevel(level) && specialSlug
    ? { [specialSlug]: 1 } : undefined;
  const instanceId = newInstanceId();
  const initialStatuses = passives.includes('warded')
    ? [{ slug: 'shielded', turnsRemaining: 99, stacks: 1, sourceUnitInstanceId: instanceId }]
    : [];
  return {
    instanceId, definitionSlug: def.slug, ownerPlayerId: ownerId,
    position, currentHealth: maxHealth, maxHealth,
    armorClass, movementRange, abilities, passives,
    ...(basicDamageBonus ? { basicDamageBonus, basicAbilitySlug: basicSlug } : {}),
    isAlive: true, hasMovedThisTurn: false, hasActedThisTurn: false,
    cooldowns, statusEffects: initialStatuses,
    ...(extraCharges ? { extraCharges } : {}),
  };
}

/** Opening chill (owner 2026-09-02): on EASY and MEDIUM, at most ONE player
 *  unit can be frozen in round 1. A frozen unit skips its round-1 commit, so
 *  an opening multi-freeze (a tester ate 2-3) locks the player out of picking
 *  their own initiative order before the game has begun. Concretely, across
 *  the STARTING enemy roster:
 *   - every AoE frozen-applier (blizzard) starts on cooldown 1 — an area
 *     freeze can catch 2-3 units by itself;
 *   - the FIRST single-target frozen-applier (freeze, cold_snap) keeps its
 *     round-1 opener — one frozen unit is pressure, not a lockout — and every
 *     single-target freezer after it starts on cooldown 1.
 *  Hard and nightmare keep the cold fully open. Wave/room spawns are exempt:
 *  they arrive after the order is set, and a spawn-time cooldown would
 *  silently nerf them a full turn beyond this rule's intent.
 *  Lookup is against DEFAULT_ABILITIES: every frozen-applier in the registry
 *  today (freeze, blizzard, cold_snap) is a base ability; a campaign-scoped
 *  freezer would need this check extended to campaignAbilities.
 *  `state` is per-encounter: pass a fresh { singleKept: false } for each
 *  starting roster. */
function applyOpeningChill(
  inst: UnitInstance,
  difficulty: CampaignDifficulty,
  state: { singleKept: boolean },
): void {
  for (const slug of inst.abilities) {
    const def = DEFAULT_ABILITIES.find((a) => a.slug === slug);
    const freezes = def?.effects?.some((e) =>
      e.type === 'apply_status' && (e as { statusSlug?: string }).statusSlug === 'frozen');
    if (!freezes) continue;
    const isAoe = (def!.areaRadius ?? 0) > 0;
    // [CHILL-v3, owner 2026-09-03] AoE freezers are chilled at EVERY tier now,
    // nightmare included: "A blizzard wisp ring of frosted three of my guys on
    // the first round. Completely unacceptable encounter design, even for
    // nightmare." A round-1 area freeze is a lockout with no counterplay; a
    // round-2 one is a threat the player got one turn to answer (pin it, kill
    // it, spread out). Single-target freezes: easy/medium keep at most ONE
    // round-1-ready freezer (v2 rule); hard/nightmare keep them all live —
    // one frozen unit is pressure, not a lockout.
    if (isAoe) { inst.cooldowns[slug] = Math.max(inst.cooldowns[slug] ?? 0, 1); continue; }
    if (difficulty !== 'easy' && difficulty !== 'medium') continue;
    if (!state.singleKept) { state.singleKept = true; continue; }
    inst.cooldowns[slug] = Math.max(inst.cooldowns[slug] ?? 0, 1);
  }
}

/** Builds a campaign enemy: base-class def + overrides + difficulty scaling. */
export function buildCampaignEnemyInstance(
  enemy: CampaignEnemy,
  ownerId: string,
  position: BoardPosition,
  difficulty: CampaignDifficulty,
  hpScale: number,
  noSpecials = false,
): UnitInstance {
  const def = DEFAULT_UNITS[enemy.baseClass];
  if (!def) throw new Error(`Campaign enemy baseClass not found: ${enemy.baseClass}`);

  const BANNED_ENEMY_SPECIALS = new Set(['kill_shot', 'assassinate']);
  // A6: a custom kit (possibly campaign-scoped slugs) replaces the class kit
  // verbatim — it is balanced per-encounter, so noSpecials does not apply.
  let abilities: string[];
  if (enemy.abilities?.length) {
    abilities = [...enemy.abilities];
  } else {
    const basicSlug = def.abilities.find((s) => !def.specialOptions.includes(s)) ?? def.abilities[0];
    const rawSpecialSlug = enemy.specialSlug ?? def.specialOptions[0];
    // Audit 2026-12-04 P3-6: a banned special used to be dropped silently,
    // leaving the enemy basic-only with no warning. Fail loudly instead; a
    // deliberately basic-only enemy says so with `abilities: [basic]`.
    if (BANNED_ENEMY_SPECIALS.has(rawSpecialSlug)) {
      throw new Error(`Campaign enemy "${enemy.name ?? enemy.baseClass}" resolves to banned special "${rawSpecialSlug}"; set specialSlug or abilities`);
    }
    const specialSlug = noSpecials ? undefined : rawSpecialSlug;
    abilities = specialSlug ? [basicSlug, specialSlug] : [basicSlug];
  }

  const isNightmare = difficulty === 'nightmare';
  const baseHp = enemy.maxHealth ?? def.maxHealth;
  const maxHealth = Math.max(1, Math.floor(baseHp * hpScale) + (isNightmare ? (enemy.nightmare?.hpBonus ?? 0) : 0));
  const armorClass = (enemy.armorClass ?? def.armorClass) + (isNightmare ? (enemy.nightmare?.acBonus ?? 0) : 0);
  const movementRange = enemy.movementRange ?? def.movementRange;
  const passives = [
    ...def.passives,
    ...(enemy.passiveFlags ?? []),
    ...(isNightmare ? (enemy.nightmare?.passiveFlags ?? []) : []),
  ];

  const cooldowns: Record<string, number> = {};
  for (const s of abilities) cooldowns[s] = 0;
  const instanceId = newInstanceId();
  const initialStatuses = passives.includes('warded')
    ? [{ slug: 'shielded', turnsRemaining: 99, stacks: 1, sourceUnitInstanceId: instanceId }]
    : [];
  return {
    instanceId, definitionSlug: def.slug, ownerPlayerId: ownerId,
    position, currentHealth: maxHealth, maxHealth,
    armorClass, movementRange, abilities, passives,
    isAlive: true, hasMovedThisTurn: false, hasActedThisTurn: false,
    cooldowns, statusEffects: initialStatuses,
    ...(enemy.moveFlags?.length ? { moveFlags: [...enemy.moveFlags] } : {}),
    ...(enemy.aiHints ? { aiHints: { ...enemy.aiHints } } : {}),
    ...(enemy.artKey ? { artKey: enemy.artKey } : {}),
    // Explicit, so PLAYER-class thorns tuning cannot leak in through the shared
    // chassis slug (see THORNS_DAMAGE_BY_CLASS in abilityExecutor).
    ...(passives.includes('thorns') && enemy.thornsDamage != null
      ? { thornsDamage: enemy.thornsDamage } : {}),
    ...(enemy.damagePercentOfTargetMax != null
      ? { damagePercentOfTargetMax: enemy.damagePercentOfTargetMax } : {}),
  };
}

/** Interpolates {mainName} and flag conditionals {if flag}...{else}...{/if} (no nesting). */
export function renderStoryText(text: string, mainName: string, flags: Record<string, boolean>): string {
  let out = text.replace(/\{mainName\}/g, mainName);
  out = out.replace(/\{if (\w+)\}([\s\S]*?)(?:\{else\}([\s\S]*?))?\{\/if\}/g, (_m, flag, ifText, elseText) =>
    flags[flag] ? ifText : (elseText ?? ''),
  );
  return out;
}

export interface EncounterBuild {
  state: MatchState;
  /** instanceId → display name (enemy reskin names + the player main's chosen name). */
  unitNames: Record<string, string>;
  /** Ability cooldown overrides for this match (L6 double-special), or null. */
  cooldownOverrides: Record<string, number> | null;
  /** [A6] Campaign-scoped ability definitions to merge into the match's
   *  ability map (applyCampaignAbilities), or null. Validated at build. */
  campaignAbilities: Record<string, import('../types/index.js').AbilityDefinition> | null;
  /** Tile-art palette for the board renderer (TerrainSpec.theme), if any. */
  theme?: string;
}

/**
 * ENCOUNTER-GRAMMAR FEATURE GUARD (CAMPAIGN_ROADMAP.md Phase A / A1).
 *
 * The schema in types.ts intentionally runs AHEAD of the runtime: content can
 * be authored against grammar the engine doesn't play yet. This guard makes
 * that safe — an encounter using an unimplemented feature throws at build
 * time (both here and in campaignSim, which shares this function) instead of
 * silently no-oping into a fake fight. As each roadmap step lands it deletes
 * its entry from UNIMPLEMENTED below; when the list is empty, delete the
 * guard.
 */
// A2–A7 all landed; the list is empty but the SEAM stays: A6's demand-driven
// effect kinds (summon/teleport/on-death) re-add entries here the moment their
// schema lands ahead of their executor.
const UNIMPLEMENTED: { step: string; name: string; used: (c: CampaignDefinition, e: CampaignEncounter) => boolean }[] = [];

export function assertEncounterSupported(campaign: CampaignDefinition, encounterId: string): void {
  const enc = campaign.encounters[encounterId];
  if (!enc) return; // buildEncounterState raises the proper unknown-encounter error
  const used = UNIMPLEMENTED.filter((f) => f.used(campaign, enc));
  if (used.length > 0) {
    throw new Error(
      `Encounter "${encounterId}" uses grammar not implemented yet: `
      + used.map((f) => `${f.name} (roadmap ${f.step})`).join(', ')
      + '. See CAMPAIGN_ROADMAP.md — the schema deliberately leads the runtime.',
    );
  }
}

/** [A6] Effect kinds the executor actually implements — a campaign ability
 *  using anything else must fail at build time, never silently no-op. */
const KNOWN_EFFECT_TYPES = new Set([
  'damage', 'heal', 'lifesteal', 'push', 'pull', 'apply_status',
  'remove_status', 'move_self', 'grant_max_health', 'modify_cooldown',
]);
const KNOWN_TARGETING = new Set(['single', 'aoe', 'cone', 'line', 'self']);

function validateCampaignAbilities(campaign: CampaignDefinition): void {
  for (const [slug, def] of Object.entries(campaign.abilities ?? {})) {
    if (def.slug !== slug) throw new Error(`Campaign ability "${slug}": slug field must match its key (got "${def.slug}")`);
    if (!KNOWN_TARGETING.has(def.targetingType)) throw new Error(`Campaign ability "${slug}": unknown targetingType "${def.targetingType}"`);
    if (!Array.isArray(def.effects) || def.effects.length === 0) throw new Error(`Campaign ability "${slug}": needs at least one effect`);
    for (const e of def.effects) {
      if (!KNOWN_EFFECT_TYPES.has(e.type)) throw new Error(`Campaign ability "${slug}": effect type "${e.type}" is not implemented by the executor`);
    }
    if (typeof def.range !== 'number' || typeof def.cooldownTurns !== 'number') {
      throw new Error(`Campaign ability "${slug}": range and cooldownTurns must be numbers`);
    }
  }
}

/** [A7] Goals are TEAM-level, 0-2 per encounter; boons are flavor-sized
 *  run-scoped perks. Both fail loudly on authoring mistakes. */
function validateGoalsAndBoons(campaign: CampaignDefinition, enc: CampaignEncounter, encounterId: string): void {
  const goals = enc.goals ?? [];
  if (goals.length > 2) throw new Error(`Encounter ${encounterId}: at most 2 battle goals (got ${goals.length})`);
  const seen = new Set<string>();
  for (const g of goals) {
    if (seen.has(g.slug)) throw new Error(`Encounter ${encounterId}: duplicate goal slug "${g.slug}"`);
    seen.add(g.slug);
    if (g.check.kind === 'win_by_round' && g.check.round < 1) throw new Error(`Encounter ${encounterId}: goal "${g.slug}" round must be >= 1`);
    // Audit 2026-12-04 P2-4: the loss fires when round > deadline, so a goal
    // round >= any tier's deadline is earned by every win on that tier.
    if (g.check.kind === 'win_by_round') {
      for (const l of enc.objective?.loss ?? []) {
        if (l.kind !== 'round_reached') continue;
        for (const d of ['easy', 'medium', 'hard', 'nightmare'] as const) {
          const deadline = l.roundByDifficulty?.[d] ?? l.round;
          if (g.check.round >= deadline) throw new Error(`Encounter ${encounterId}: goal "${g.slug}" round ${g.check.round} cannot fail on ${d} (deadline ${deadline})`);
        }
      }
    }
  }
  for (const [key, b] of Object.entries(campaign.boons ?? {})) {
    if (b.slug !== key) throw new Error(`Boon "${key}": slug field must match its key (got "${b.slug}")`);
    const fx = b.effects;
    if (fx.partyMaxHp === undefined && !fx.unitMaxHp && !fx.startShielded
        && fx.partyMovement === undefined && fx.partyArmorClass === undefined) {
      throw new Error(`Boon "${key}": effects must set at least one of partyMaxHp/unitMaxHp/startShielded/partyMovement/partyArmorClass`);
    }
    if (fx.unitMaxHp && !DEFAULT_UNITS[fx.unitMaxHp.classSlug]) {
      throw new Error(`Boon "${key}": unitMaxHp.classSlug "${fx.unitMaxHp.classSlug}" is not a class`);
    }
    if (fx.startShielded === 'any') {
      throw new Error(`Boon "${key}": startShielded scope must be 'main' or 'all'`);
    }
  }
}

/** [A7] Apply a run's earned boons to the built party (rest-of-run perks). */
function applyBoons(partyUnits: UnitInstance[], boons: BoonDef[]): void {
  for (const b of boons) {
    const fx = b.effects;
    const bumpHp = (u: UnitInstance, amount: number) => {
      u.maxHealth = Math.max(1, u.maxHealth + amount);
      u.currentHealth = Math.max(1, u.currentHealth + amount);
    };
    if (fx.partyMaxHp) for (const u of partyUnits) bumpHp(u, fx.partyMaxHp);
    // Floored at 1: a negative boon must never immobilize or make a unit
    // unhittable-in-reverse. No shipped boon is negative, but the schema
    // permits it and a 0-movement unit would soft-lock its own turn.
    if (fx.partyMovement) for (const u of partyUnits) u.movementRange = Math.max(1, u.movementRange + fx.partyMovement);
    if (fx.partyArmorClass) for (const u of partyUnits) u.armorClass = Math.max(1, u.armorClass + fx.partyArmorClass);
    if (fx.unitMaxHp) {
      for (const u of partyUnits) {
        if (u.definitionSlug === fx.unitMaxHp.classSlug) bumpHp(u, fx.unitMaxHp.amount);
      }
    }
    if (fx.startShielded) {
      const targets = fx.startShielded === 'main' ? partyUnits.slice(0, 1) : partyUnits;
      for (const u of targets) {
        if (!u.statusEffects.some((e) => e.slug === 'shielded')) {
          u.statusEffects.push({ slug: 'shielded', turnsRemaining: 99, stacks: 1, sourceUnitInstanceId: u.instanceId });
        }
      }
    }
  }
}

/**
 * Builds the full MatchState for a campaign encounter. Placements are
 * ABSOLUTE (unlike buildInitialState, which mirrors p2 across the board).
 * The human always moves first (same deadlock rationale as local PvE).
 */
export function buildEncounterState(
  campaign: CampaignDefinition,
  encounterId: string,
  partySlugs: string[],
  partyChoices: (CampaignUnitChoice | undefined)[],
  level: number,
  difficulty: CampaignDifficulty,
  humanId: string,
  enemyOwnerId: string,
  mainName?: string,
  /** [A7] Boon keys the run has earned (grantBoon choices), applied to the party. */
  boonKeys?: string[],
  /** [E2 balancing] Override the difficulty's enemy HP multiplier for THIS
   *  build only, without touching content. Exists so the calibration walk
   *  (buildBattery --scale) can probe a dozen rungs per minute instead of
   *  editing the campaign file and re-verifying contentHash per probe.
   *  Never set by live play — the mobile runner does not pass it. */
  hpScaleOverride?: number,
  /** [PLACE1] Which placement tile each party slot takes: `placementOrder[i]`
   *  is the INDEX into `enc.playerPlacement` for party slot `i`. Undefined =
   *  identity (slot i -> tile i), which is exactly the historical behaviour,
   *  so every existing caller and every sim is byte-identical without it.
   *
   *  ⚠ WHY THIS EXISTS. The default is not merely arbitrary, it is INVERTED:
   *  in every Unlit Beacon encounter tiles 0-1 are the BACK rank and 2-3 the
   *  FRONT, while party order is hero -> companions. A Fighter hero therefore
   *  starts at the back and whatever was picked fourth (often the caster) is
   *  shoved to the front (owner repro 2026-08-31). The fix is player agency,
   *  not a new default — the player picks on the encounter board, seeing the
   *  enemies and terrain. */
  placementOrder?: number[],
): EncounterBuild {
  const enc = campaign.encounters[encounterId];
  if (!enc) throw new Error(`Unknown encounter: ${encounterId}`);
  assertEncounterSupported(campaign, encounterId);
  validateCampaignAbilities(campaign);
  validateGoalsAndBoons(campaign, enc, encounterId);
  const runBoons = (boonKeys ?? []).map((k) => {
    const b = campaign.boons?.[k];
    if (!b) throw new Error(`Encounter ${encounterId}: run carries unknown boon "${k}"`);
    return b;
  });
  // A6: every kit slug (enemy overrides, ally kits) must resolve in the merged
  // ability pool — engine abilities plus this campaign's own definitions.
  const abilityPool = new Set([
    ...DEFAULT_ABILITIES.map((a) => a.slug),
    ...Object.keys(campaign.abilities ?? {}),
  ]);
  const checkKit = (slugs: string[] | undefined, who: string) => {
    for (const slug of slugs ?? []) {
      if (!abilityPool.has(slug)) throw new Error(`Encounter ${encounterId}: ${who} references unknown ability "${slug}"`);
    }
  };
  for (const [key, enemy] of Object.entries(campaign.enemies)) checkKit(enemy.abilities, `enemy "${key}"`);
  for (const [key, ally] of Object.entries(enc.allies ?? {})) checkKit(ally.abilities, `ally "${key}"`);
  // A4: `rooms` REPLACES the top-level board fields — rooms[0] is the opening
  // board and the encounter playerPlacement is its entry.
  if (enc.rooms && enc.rooms.length === 0) throw new Error(`Encounter ${encounterId}: rooms must not be empty`);
  const room0 = enc.rooms?.[0];
  const effTerrainSpec: TerrainSpec | undefined = room0 ? room0.terrain : enc.terrain;
  if (!room0 && !enc.enemies) {
    throw new Error(`Encounter ${encounterId}: needs either enemies+enemyPlacement or rooms`);
  }
  // [B4] Per-tier roster: a 1:1 variant swap, validated to the same length so
  // the shared enemyPlacement stays correct by construction.
  const tierEnemies = !room0 ? enc.enemiesByDifficulty?.[difficulty] : undefined;
  if (tierEnemies && tierEnemies.length !== enc.enemies!.length) {
    throw new Error(`Encounter ${encounterId}: enemiesByDifficulty.${difficulty} has ${tierEnemies.length} entries but enemies has ${enc.enemies!.length} — per-tier rosters are 1:1 swaps`);
  }
  const effEnemies = room0 ? room0.enemies : (tierEnemies ?? enc.enemies!);
  const effEnemyPlacement = room0 ? room0.enemyPlacement : enc.enemyPlacement!;
  const effNoSpecials = room0 ? !!room0.noSpecials : !!enc.noSpecials;
  // The four extreme corners are removed from the board (60-tile cross) —
  // fail fast on authoring mistakes instead of erroring mid-match.
  for (const p of [...enc.playerPlacement, ...effEnemyPlacement]) {
    if (!isInBounds(p)) {
      throw new Error(`Encounter ${encounterId}: placement (${p.x},${p.y}) is out of bounds (corners are removed tiles)`);
    }
  }
  const hpScale = hpScaleOverride ?? enc.hpScaleOverride?.[difficulty] ?? CAMPAIGN_HP_SCALE[difficulty];

  // Terrain content validation (A2): walls/hazards in bounds, hazards never on
  // walls, and no unit placed on a wall or hazard — authoring mistakes fail at
  // build time, not mid-match.
  const terrainBlocked = effTerrainSpec?.blocked ?? [];
  const terrainHazards = effTerrainSpec?.hazards ?? [];
  for (const b of terrainBlocked) {
    if (!isInBounds(b)) throw new Error(`Encounter ${encounterId}: wall (${b.x},${b.y}) is out of bounds`);
  }
  for (const h of terrainHazards) {
    if (!isInBounds(h.pos)) throw new Error(`Encounter ${encounterId}: hazard (${h.pos.x},${h.pos.y}) is out of bounds`);
    if (terrainBlocked.some((b) => b.x === h.pos.x && b.y === h.pos.y)) {
      throw new Error(`Encounter ${encounterId}: hazard (${h.pos.x},${h.pos.y}) sits on a wall`);
    }
  }
  for (const p of [...enc.playerPlacement, ...effEnemyPlacement]) {
    if (terrainBlocked.some((b) => b.x === p.x && b.y === p.y)) {
      throw new Error(`Encounter ${encounterId}: placement (${p.x},${p.y}) is on a wall`);
    }
    if (terrainHazards.some((h) => h.pos.x === p.x && h.pos.y === p.y)) {
      throw new Error(`Encounter ${encounterId}: placement (${p.x},${p.y}) is on a hazard`);
    }
  }

  // A malformed order must fail LOUD here, not silently stack two units on one
  // tile (which the engine would then treat as an occupied-tile bug far away).
  if (placementOrder) {
    const n = partySlugs.length;
    const ok = placementOrder.length === n
      && new Set(placementOrder).size === n
      && placementOrder.every((t) => Number.isInteger(t) && t >= 0 && t < enc.playerPlacement.length);
    if (!ok) {
      throw new Error(`Encounter ${encounterId}: placementOrder must be a permutation of ${n} distinct tile indices within 0..${enc.playerPlacement.length - 1}, got [${placementOrder.join(',')}]`);
    }
  }

  const unitNames: Record<string, string> = {};
  const playerUnits = partySlugs.map((slug, i) => {
    const def = DEFAULT_UNITS[slug];
    if (!def) throw new Error(`Unknown party slug: ${slug}`);
    // placementOrder[i] = which placement tile slot i occupies (identity default).
    const tileIdx = placementOrder?.[i] ?? i;
    const tile = enc.playerPlacement[tileIdx] ?? enc.playerPlacement[i];
    const inst = buildCampaignPlayerInstance(def, humanId, tile, level, partyChoices[i]);
    if (i === 0 && mainName) unitNames[inst.instanceId] = mainName;
    return inst;
  });
  applyBoons(playerUnits, runBoons);
  // ── A5: AI allies — party-owned NPCs with a doctrine, never controllable.
  // Built before enemies so ally objective conditions and enemy aiHints can
  // resolve against their ids. No difficulty scaling (they ride the player's
  // side of the fight).
  const allyIdsByKey = new Map<string, string>();
  const allyBehaviors: Record<string, AllyBehaviorState> = {};
  const allyUnits: UnitInstance[] = Object.entries(enc.allies ?? {}).map(([key, ally]) => {
    const def = DEFAULT_UNITS[ally.baseClass];
    if (!def) throw new Error(`Encounter ${encounterId}: ally "${key}" has unknown baseClass ${ally.baseClass}`);
    const pl = ally.placement;
    if (!isInBounds(pl)) throw new Error(`Encounter ${encounterId}: ally "${key}" placement out of bounds`);
    if (terrainBlocked.some((b) => b.x === pl.x && b.y === pl.y)) throw new Error(`Encounter ${encounterId}: ally "${key}" placed on a wall`);
    if (terrainHazards.some((h) => h.pos.x === pl.x && h.pos.y === pl.y)) throw new Error(`Encounter ${encounterId}: ally "${key}" placed on a hazard`);
    if (ally.behavior.mode === 'route') {
      if (!ally.behavior.waypoints.length) throw new Error(`Encounter ${encounterId}: ally "${key}" route needs waypoints`);
      for (const w of ally.behavior.waypoints) {
        if (!isInBounds(w) || terrainBlocked.some((b) => b.x === w.x && b.y === w.y)) {
          throw new Error(`Encounter ${encounterId}: ally "${key}" waypoint (${w.x},${w.y}) is invalid`);
        }
      }
    }
    const abilities = ally.abilities ?? [def.abilities.find((a) => !def.specialOptions.includes(a)) ?? def.abilities[0]];
    const instanceId = newInstanceId();
    const inst: UnitInstance = {
      instanceId, definitionSlug: def.slug, ownerPlayerId: humanId,
      position: { ...pl },
      currentHealth: ally.maxHealth ?? def.maxHealth, maxHealth: ally.maxHealth ?? def.maxHealth,
      armorClass: ally.armorClass ?? def.armorClass,
      movementRange: ally.movementRange ?? def.movementRange,
      abilities, passives: [],
      isAlive: true, hasMovedThisTurn: false, hasActedThisTurn: false,
      cooldowns: Object.fromEntries(abilities.map((a) => [a, 0])), statusEffects: [],
    };
    unitNames[instanceId] = ally.name;
    allyIdsByKey.set(key, instanceId);
    allyBehaviors[instanceId] = ally.behavior.mode === 'route'
      ? { mode: 'route', waypoints: ally.behavior.waypoints.map((w) => ({ ...w })), routeIndex: 0 }
      : { mode: ally.behavior.mode };
    return inst;
  });
  const allyIds = allyUnits.map((u) => u.instanceId);

  const enemyIdsByKey = new Map<string, string[]>();
  const openingChillState = { singleKept: false };
  const enemyUnits = effEnemies.map((key, i) => {
    const enemy = campaign.enemies[key];
    if (!enemy) throw new Error(`Unknown enemy key: ${key}`);
    const inst = buildCampaignEnemyInstance(enemy, enemyOwnerId, effEnemyPlacement[i], difficulty, hpScale, effNoSpecials);
    applyOpeningChill(inst, difficulty, openingChillState);
    unitNames[inst.instanceId] = enemy.name;
    enemyIdsByKey.set(key, [...(enemyIdsByKey.get(key) ?? []), inst.instanceId]);
    return inst;
  });

  // ── A4: prebuild every wave/room unit (stable ids; names available to the
  // client from turn one) and assemble encounterProgress. Runs BEFORE
  // objective resolution so units_dead can name wave/room enemies. ──
  const wallOf = (t: TerrainSpec | undefined) => t?.blocked ?? [];
  const buildSpawnGroup = (keys: string[], noSpec: boolean): UnitInstance[] => keys.map((key) => {
    const enemy = campaign.enemies[key];
    if (!enemy) throw new Error(`Encounter ${encounterId}: unknown enemy key "${key}" in wave/room`);
    const inst = buildCampaignEnemyInstance(enemy, enemyOwnerId, { x: 0, y: 0 }, difficulty, hpScale, noSpec);
    // [CHILL-v3] The AoE-freeze half of the chill applies to SPAWNS too: a
    // wave wisp that rings the round it arrives is the same zero-counterplay
    // ambush as a round-1 opener (owner 2026-09-03, e6: "New guys come in too
    // fast, and a ton of them have Ring of Frost"). One visible turn before
    // the ring, wherever the wisp comes from. Single-target freezes on spawns
    // stay live — the every-tier rule is only about area lockouts.
    for (const slug of inst.abilities) {
      const def = DEFAULT_ABILITIES.find((a) => a.slug === slug);
      const aoeFreeze = (def?.areaRadius ?? 0) > 0 && def?.effects?.some((e) =>
        e.type === 'apply_status' && (e as { statusSlug?: string }).statusSlug === 'frozen');
      if (aoeFreeze) inst.cooldowns[slug] = Math.max(inst.cooldowns[slug] ?? 0, 1);
    }
    unitNames[inst.instanceId] = enemy.name;
    enemyIdsByKey.set(key, [...(enemyIdsByKey.get(key) ?? []), inst.instanceId]);
    return inst;
  });
  /** [WAVE-R1, owner 2026-09-03] A wave triggered on round 1 is not a wave —
   *  it is a starting enemy the player was never shown. It appeared after the
   *  first attack, was invisible on the placement page, and could not be
   *  targeted on the player's first turn ("absolutely no chance for counter
   *  play… very bad look for the app"). Any top-level wave with
   *  trigger {on:'round', round:1} is folded into the starting roster: it
   *  stands on its spawn tile from placement onward, is targetable turn one,
   *  and counts as a STARTING unit for the opening-chill rule. Later rooms
   *  keep their waves untouched (their spawns arrive with the room). */
  const foldRoundOneWave = (w: PendingWave): boolean => {
    if (!(w.trigger.on === 'round' && w.trigger.round <= 1)) return false;
    w.units.forEach((u, i) => {
      const tile = w.placement[Math.min(i, w.placement.length - 1)];
      const occupied = [...effEnemyPlacement, ...enc.playerPlacement, ...enemyUnits.map((e) => e.position)]
        .some((t) => t.x === tile.x && t.y === tile.y);
      if (occupied) throw new Error(`Encounter ${encounterId}: round-1 wave spawn (${tile.x},${tile.y}) collides with a starting unit — round-1 waves fold into the start and need a free tile`);
      u.position = { x: tile.x, y: tile.y };
      applyOpeningChill(u, difficulty, openingChillState);
      enemyUnits.push(u);
    });
    return true;
  };

  const resolveWaves = (waves: WaveSpec[] | undefined, roomTerrain: TerrainSpec | undefined, noSpec: boolean, where: string): PendingWave[] =>
    // Difficulty-scoped waves (types.ts): filtered BEFORE any instance is
    // built, so on the other difficulties the wave has no runtime footprint —
    // no units, no pending trigger, nothing for the mercy rule to count.
    (waves ?? []).filter((w) => !w.difficulties || w.difficulties.includes(difficulty)).map((w, wi) => {
      if (w.enemies.length === 0) throw new Error(`Encounter ${encounterId}: ${where} wave ${wi} has no enemies`);
      for (const pl of w.placement) {
        if (!isInBounds(pl)) throw new Error(`Encounter ${encounterId}: ${where} wave ${wi} spawn (${pl.x},${pl.y}) is out of bounds`);
        if (wallOf(roomTerrain).some((b) => b.x === pl.x && b.y === pl.y)) {
          throw new Error(`Encounter ${encounterId}: ${where} wave ${wi} spawn (${pl.x},${pl.y}) is on a wall`);
        }
      }
      if (w.trigger.on === 'door') {
        const t = w.trigger.tile;
        if (!isInBounds(t) || wallOf(roomTerrain).some((b) => b.x === t.x && b.y === t.y)) {
          throw new Error(`Encounter ${encounterId}: ${where} wave ${wi} door tile (${t.x},${t.y}) is invalid`);
        }
      }
      return { units: buildSpawnGroup(w.enemies, noSpec), placement: w.placement, trigger: w.trigger, ...(w.surprise ? { surprise: true } : {}) };
    });

  let encounterProgress: EncounterProgressState | undefined;
  const partyIds = playerUnits.map((u) => u.instanceId);
  if (room0) {
    const later: PendingRoom[] = enc.rooms!.slice(1).map((r, i) => {
      const idx = i + 1;
      const rWalls = wallOf(r.terrain);
      const rHaz = r.terrain?.hazards ?? [];
      for (const b of rWalls) if (!isInBounds(b)) throw new Error(`Encounter ${encounterId}: room ${idx} wall out of bounds`);
      for (const h of rHaz) {
        if (!isInBounds(h.pos)) throw new Error(`Encounter ${encounterId}: room ${idx} hazard out of bounds`);
        if (rWalls.some((b) => b.x === h.pos.x && b.y === h.pos.y)) throw new Error(`Encounter ${encounterId}: room ${idx} hazard on a wall`);
      }
      if (!r.entryTiles?.length) throw new Error(`Encounter ${encounterId}: room ${idx} needs entryTiles`);
      for (const t of [...r.entryTiles, ...r.enemyPlacement, ...(r.exitDoors ?? [])]) {
        if (!isInBounds(t)) throw new Error(`Encounter ${encounterId}: room ${idx} tile (${t.x},${t.y}) out of bounds`);
        if (rWalls.some((b) => b.x === t.x && b.y === t.y)) throw new Error(`Encounter ${encounterId}: room ${idx} tile (${t.x},${t.y}) is on a wall`);
      }
      for (const t of r.entryTiles) {
        if (rHaz.some((h) => h.pos.x === t.x && h.pos.y === t.y)) throw new Error(`Encounter ${encounterId}: room ${idx} entry tile (${t.x},${t.y}) is on a hazard`);
      }
      const isLast = idx === enc.rooms!.length - 1;
      if (!isLast && !(r.exitDoors?.length)) throw new Error(`Encounter ${encounterId}: room ${idx} needs exitDoors (not the last room)`);
      // ⚠ THE WHOLE PARTY HAS TO FIT. Since 2026-08-31 a room ends when EVERY
      // living party member stands on an exit door, so a room with fewer doors
      // than party members can never be left — a silent softlock that would only
      // show up in play. Every shipped door room had 1-2 tiles for a party of 4.
      if (!isLast && (r.exitDoors?.length ?? 0) < enc.playerPlacement.length) {
        throw new Error(`Encounter ${encounterId}: room ${idx} has ${r.exitDoors?.length ?? 0} exit doors for a party of ${enc.playerPlacement.length} — the whole party must fit`);
      }
      return {
        ...(r.terrain ? { terrain: { blocked: r.terrain.blocked ?? [], hazards: r.terrain.hazards ?? [] } } : {}),
        units: buildSpawnGroup(r.enemies, !!r.noSpecials),
        placement: r.enemyPlacement,
        waves: resolveWaves(r.waves, r.terrain, !!r.noSpecials, `room ${idx}`),
        exitDoors: r.exitDoors ?? [],
        doorMode: r.doorMode ?? 'on_clear',
        entryTiles: r.entryTiles,
        ...(r.surprise ? { surprise: true } : {}),
      };
    });
    if (!(room0.exitDoors?.length)) throw new Error(`Encounter ${encounterId}: room 0 needs exitDoors`);
    if (room0.exitDoors.length < enc.playerPlacement.length) {
      throw new Error(`Encounter ${encounterId}: room 0 has ${room0.exitDoors.length} exit doors for a party of ${enc.playerPlacement.length} — the whole party must fit`);
    }
    for (const d of room0.exitDoors) {
      if (!isInBounds(d) || terrainBlocked.some((b) => b.x === d.x && b.y === d.y)) {
        throw new Error(`Encounter ${encounterId}: room 0 exit door (${d.x},${d.y}) is invalid`);
      }
    }
    encounterProgress = {
      waves: resolveWaves(room0.waves, room0.terrain, effNoSpecials, 'room 0').filter((w) => !foldRoundOneWave(w)),
      rooms: later,
      exitDoors: room0.exitDoors,
      doorMode: room0.doorMode ?? 'on_clear',
      partyIds, roomIndex: 0, roomEnteredRound: 0,
      ...(placementOrder ? { placementOrder } : {}),
    };
  } else if (enc.waves?.length) {
    const pending = resolveWaves(enc.waves, enc.terrain, effNoSpecials, 'encounter').filter((w) => !foldRoundOneWave(w));
    // A round-1-only wave list can fold away entirely; an empty
    // encounterProgress would then just suppress the mercy rule for nothing.
    if (pending.length > 0 || enc.waves.some((w) => w.difficulties && !w.difficulties.includes(difficulty))) {
      encounterProgress = {
        waves: pending,
        rooms: [], exitDoors: [], doorMode: 'on_clear', partyIds, roomIndex: 0, roomEnteredRound: 0,
      };
    }
  }

  // Resolve the authored objective (A3): enemy keys -> instance ids, main ->
  // party slot 0; tiles validated against bounds and walls. Ally-referencing
  // conditions are still guarded until A5.
  let objective: import('../types/matchState.js').ObjectiveState | undefined;
  if (enc.objective) {
    const spec = enc.objective;
    const checkTiles = (tiles: BoardPosition[], what: string) => {
      for (const t of tiles) {
        if (!isInBounds(t)) throw new Error(`Encounter ${encounterId}: ${what} tile (${t.x},${t.y}) is out of bounds`);
        if (terrainBlocked.some((b) => b.x === t.x && b.y === t.y)) {
          throw new Error(`Encounter ${encounterId}: ${what} tile (${t.x},${t.y}) is on a wall`);
        }
      }
    };
    const win = spec.win.map((w): import('../types/matchState.js').ResolvedWinCondition => {
      switch (w.kind) {
        case 'units_dead': {
          const unitIds = w.enemyKeys.flatMap((k) => {
            const ids = enemyIdsByKey.get(k);
            if (!ids) throw new Error(`Encounter ${encounterId}: objective names unknown enemy key "${k}"`);
            return ids;
          });
          return { kind: 'units_dead', unitIds };
        }
        case 'units_at_tiles': {
          // [B4] Per-tier goal tiles, resolved HERE so the engine, the brain
          // and the client's highlight all see a single list.
          const tiles = w.tilesByDifficulty?.[difficulty] ?? w.tiles;
          checkTiles(tiles, 'objective');
          return { kind: 'units_at_tiles', scope: w.scope, tiles, ...(w.simultaneous ? { simultaneous: true } : {}) };
        }
        case 'ally_at_tiles': {
          const id = allyIdsByKey.get(w.allyKey);
          if (!id) throw new Error(`Encounter ${encounterId}: objective names unknown ally "${w.allyKey}"`);
          checkTiles(w.tiles, 'objective');
          return { kind: 'ally_at_tiles', unitIds: [id], tiles: w.tiles };
        }
        case 'round_reached':
          // Resolved to a plain number here, so nothing downstream — engine,
          // client, win checker — ever knows this was per-difficulty.
          return { kind: 'round_reached', round: w.roundByDifficulty?.[difficulty] ?? w.round };
        default:
          return w;
      }
    });
    const loss = (spec.loss ?? []).map((l): import('../types/matchState.js').ResolvedLossCondition => {
      if (l.kind === 'ally_dead') {
        const id = allyIdsByKey.get(l.allyKey);
        if (!id) throw new Error(`Encounter ${encounterId}: objective names unknown ally "${l.allyKey}"`);
        return { kind: 'ally_dead', unitIds: [id] };
      }
      if (l.kind === 'round_reached') {
        return { kind: 'round_reached', round: l.roundByDifficulty?.[difficulty] ?? l.round };
      }
      return l;
    });
    // [OBJ-0902] Objective text must be PRECISE in game (owner: "IN GAME IT
    // MUST BE PRECISE" — flavor lives in preText, the banner states mechanics).
    // '{rounds}' resolves to the encounter's round condition at THIS
    // difficulty — the win-side clock (a survive) if there is one, else the
    // loss-side deadline — so "Survive {rounds} rounds" is always the number
    // the engine will actually enforce.
    const winRound = win.find((w): w is Extract<typeof win[number], { kind: 'round_reached' }> => w.kind === 'round_reached');
    const lossRound = loss.find((l): l is Extract<typeof loss[number], { kind: 'round_reached' }> => l.kind === 'round_reached');
    const rounds = winRound?.round ?? lossRound?.round;
    const text = rounds != null ? spec.text.replace(/\{rounds\}/g, String(rounds)) : spec.text;
    objective = {
      partyId: humanId, enemyId: enemyOwnerId,
      mainId: playerUnits[0].instanceId,
      ...(allyIds.length ? { allyIds } : {}),
      text, win, loss,
    };
  } else if (encounterProgress || allyUnits.length > 0 || enc.goals?.length) {
    // A4: waves/rooms with no authored objective get the default kill-all as
    // an EXPLICIT objective, because the legacy kill-all check would end the
    // match on a clear board with content still pending. all_enemies_dead is
    // pending-aware; the banner reads sensibly.
    objective = {
      partyId: humanId, enemyId: enemyOwnerId,
      mainId: playerUnits[0].instanceId,
      ...(allyIds.length ? { allyIds } : {}),
      // [OBJ-0902] Precise default: name the room count when there are rooms,
      // so room one and room three read the same objective the same way.
      text: (enc.rooms?.length ?? 0) > 0 ? `Kill every enemy in all ${enc.rooms!.length} rooms` : 'Kill every enemy',
      win: [{ kind: 'all_enemies_dead' }], loss: [],
    };
  }

  // E0: the L10 "second charge" perk replaced the old cooldown-7 override —
  // charges live on UnitInstance.extraCharges (set in the player build above),
  // so nothing here needs the ability map touched. cooldownOverrides stays in
  // the EncounterBuild shape as an always-null legacy field because the whole
  // client stack (bridge, offline store, match screen) plumbs it; prune later.
  const cooldownOverrides: Record<string, number> | null = null;

  const initiative: InitiativeState = {
    order: [], slot: 0, round1FirstPlayerId: humanId, activeUnitId: null, isRound1: true,
  };
  const state: MatchState = {
    board: { width: BOARD_WIDTH, height: BOARD_HEIGHT },
    units: [...playerUnits, ...allyUnits, ...enemyUnits],
    turnNumber: 1, roundNumber: 1,
    activePlayerId: humanId, phase: 'action', initiative,
    // CAMPAIGN-ONLY terrain (A2). Theme is renderer-only and travels on
    // EncounterBuild, not MatchState.
    ...(effTerrainSpec && (terrainBlocked.length || terrainHazards.length)
      ? { terrain: { blocked: terrainBlocked, hazards: terrainHazards } } : {}),
    // CAMPAIGN-ONLY objective (A3).
    ...(objective ? { objective } : {}),
    // CAMPAIGN-ONLY waves/rooms (A4).
    ...(encounterProgress ? { encounterProgress } : {}),
    // CAMPAIGN-ONLY ally doctrines (A5).
    ...(allyIds.length ? { allies: allyBehaviors } : {}),
    // CAMPAIGN-ONLY battle-goal facts (A7) — only when the encounter has goals.
    ...(enc.goals?.length ? { goalStats: { mainTookDamage: false, partyDeaths: 0 } } : {}),
  };
  const campaignAbilities = campaign.abilities && Object.keys(campaign.abilities).length > 0
    ? campaign.abilities : null;
  return { state, unitNames, cooldownOverrides, campaignAbilities, ...(effTerrainSpec?.theme ? { theme: effTerrainSpec.theme } : {}) };
}

/**
 * [Owner 12-04] The party level on ARRIVAL at `nodeId`, as the `levelup`
 * stops give it — the stops are the only source of the run level. On a
 * levelup node this is the level BEFORE that stop. Walks every path from the
 * start; if paths disagree the highest wins (the level-parity test keeps them
 * equal). Used to repair runs saved under older stop layouts. undefined for
 * an unknown node.
 */
export function stopLevelAtNode(campaign: CampaignDefinition, nodeId: string): number | undefined {
  let found: number | undefined;
  const seen = new Set<string>();
  const go = (id: string, level: number): void => {
    const key = `${id}@${level}`;
    if (seen.has(key)) return;
    seen.add(key);
    const n = campaign.nodes[id];
    if (!n) return;
    if (id === nodeId) found = Math.max(found ?? 0, level);
    if (n.kind === 'levelup') return go(n.next, n.level);
    if (n.kind === 'choice') { for (const ch of n.choices) go(ch.next, level); return; }
    if (n.kind !== 'end') go(n.next, level);
  };
  go(campaign.startNode, 1);
  return found;
}
