/**
 * abilityTargeting — who an ability is ALLOWED to be aimed at.
 *
 * One definition, in the engine, because this question is asked in three
 * places that must agree: the server's turn validation, the API's derived
 * `canTargetAlly` field, and the client's targeting UI. It used to be written
 * out three times (turnProcessor didn't ask at all, unitService and the mobile
 * gameDataCache each had their own copy), which is how the 2026-08-23 bug
 * survived: the UI happily tinted an ALLY as a valid target for a harmful
 * single-target ability, and the engine accepted the cast, because nothing on
 * either side checked ownership.
 */
/** Ally-targetable despite effects this derivation cannot read as beneficial. */
export declare const ALLY_TARGETABLE_SPECIAL_SLUGS: Set<string>;
/** An ability is beneficial when EVERY effect it carries is beneficial. */
export declare function isBeneficialAbility(targetingType: string, effects: ReadonlyArray<{
    type: string;
    statusSlug?: string;
}>): boolean;
/**
 * May this ability be aimed at one of the caster's OWN units?
 *
 * Prefers an explicit `canTargetAlly` when the definition carries one (campaign
 * abilities set it by hand), otherwise derives it. Only meaningful for
 * single-target aiming: AREA and LINE abilities hit whatever is caught in them
 * regardless (ABL-9/ABL-10 — friendly fire is a deliberate rule, and several
 * puzzles are built on it), and `self` abilities target only the caster.
 */
export declare function canAimAtAlly(ability: {
    targetingType: string;
    canTargetAlly?: boolean;
    slug?: string;
    effects: ReadonlyArray<{
        type: string;
        statusSlug?: string;
    }>;
}): boolean;
//# sourceMappingURL=abilityTargeting.d.ts.map