/**
 * POST /events — anonymous usage counters from the app (mobile docs/agents/USAGE_COUNTERS.md).
 *
 * Deliberately anonymous: the route never reads the Authorization header, never stores the IP,
 * and only accepts event names on the allowlist below with small flat props. Unknown events are
 * dropped (not rejected) so an older server keeps accepting a newer app's batches.
 */
export declare const USAGE_EVENTS: readonly ["first_open", "app_open", "tutorial_step", "first_match", "match_finished", "campaign_level_start", "campaign_level_clear", "puzzle_played", "team_saved", "units_opened", "paywall_reached", "rating_prompt_shown", "rating_prompt_answered", "reminder_optin", "counters_opt_out"];
export declare const MAX_BATCH = 50;
export declare const usageEventsRouter: import("express-serve-static-core").Router;
//# sourceMappingURL=usageEvents.d.ts.map