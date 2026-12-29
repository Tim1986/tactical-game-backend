/**
 * Presence stamp (FRIENDS_DESIGN.md section 6). Called at the end of
 * requireAuth: at most one unawaited `last_active_at` write per user per
 * minute per server instance. Never throws, never delays the request.
 */
export declare const PRESENCE_WRITE_INTERVAL_MS = 45000;
export declare function touchPresence(userId: string, now?: number): void;
/** Test hook. */
export declare function _resetPresenceForTests(): void;
export declare const ONLINE_WINDOW_MS: number;
export type LastSeenBucket = 'hour' | 'today' | 'week' | 'older';
/**
 * Coarse presence for one friend. The server never returns a timestamp.
 * hour < 1 h, today < 24 h, week < 7 d, else older.
 */
export declare function presenceOf(lastActiveAt: string | Date | null, showOnline: boolean, now?: number): {
    online: boolean;
    lastSeen: LastSeenBucket | null;
};
//# sourceMappingURL=presence.d.ts.map