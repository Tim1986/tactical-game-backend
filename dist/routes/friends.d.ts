import { Router } from 'express';
/** Control characters (incl. newlines/tabs) are stripped; trimmed; empty -> null. */
export declare function cleanLabel(v: string | null): string | null;
/**
 * Friends router (FRIENDS_DESIGN.md section 5). Built per app so each app
 * instance gets fresh per-user limiter stores. All write limiters key on the
 * user id, not the IP.
 */
export declare function createFriendRouter(): Router;
//# sourceMappingURL=friends.d.ts.map