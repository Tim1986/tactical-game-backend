export declare const LIMITS: {
    readonly friends: 100;
    readonly pendingOutgoing: 10;
    readonly pendingIncoming: 50;
    readonly blocks: 200;
    readonly requestsPerDay: 20;
};
export declare const DECLINE_COOLDOWN_DAYS = 7;
export type FriendErrorCode = 'NOT_FOUND' | 'CONFLICT' | 'ALREADY_FRIENDS' | 'NOT_ACCEPTING' | 'YOU_BLOCKED' | 'LIST_FULL' | 'THEIR_LIST_FULL' | 'TOO_MANY_PENDING' | 'BLOCK_LIST_FULL' | 'NOT_PENDING';
export declare class FriendError extends Error {
    readonly code: FriendErrorCode;
    readonly status: number;
    constructor(code: FriendErrorCode, message?: string);
}
type Db = {
    query: <T extends object = any>(text: string, params?: unknown[]) => Promise<{
        rows: T[];
        rowCount?: number | null;
    }>;
};
export type Target = {
    username: string;
} | {
    userId: string;
} | {
    linkToken: string;
};
export declare function areFriends(db: Db, a: string, b: string): Promise<boolean>;
/** Either side has blocked the other. Used by challenges too. */
/**
 * Review 126 #12: one transaction-scoped lock per unordered pair, taken by
 * block, send-request, issue-challenge and accept-challenge, so a block can
 * never interleave with a request or challenge between the same two players.
 */
export declare function lockPair(db: Db, a: string, b: string): Promise<void>;
export declare function blockedEitherWay(db: Db, a: string, b: string): Promise<boolean>;
export interface SendResult {
    requestId: string;
    status: 'pending' | 'accepted';
    userId: string;
    username: string;
}
export declare function sendRequest(me: string, target: Target): Promise<SendResult>;
export declare function acceptRequest(requestId: string, me: string): Promise<{
    userId: string;
    username: string;
}>;
export declare function declineRequest(requestId: string, me: string): Promise<void>;
export declare function cancelRequest(requestId: string, me: string): Promise<void>;
export interface FriendView {
    userId: string;
    username: string;
    nickname: string | null;
    note: string | null;
    online: boolean;
    lastSeen: 'hour' | 'today' | 'week' | 'older' | null;
    since: string;
}
export interface RequestView {
    id: string;
    userId: string;
    username: string;
    createdAt: string;
    expiresAt: string;
}
export declare function listFriends(me: string): Promise<{
    friends: FriendView[];
    incoming: RequestView[];
    outgoing: RequestView[];
    limits: typeof LIMITS;
}>;
export declare function summary(me: string): Promise<{
    incomingCount: number;
    onlineCount: number;
}>;
export declare function editLabels(me: string, friendId: string, patch: {
    nickname?: string | null;
    note?: string | null;
}): Promise<{
    nickname: string | null;
    note: string | null;
}>;
export declare function removeFriend(me: string, friendId: string): Promise<void>;
export declare function listBlocks(me: string): Promise<Array<{
    userId: string;
    username: string;
    since: string;
}>>;
export declare function block(me: string, targetId: string): Promise<void>;
export declare function unblock(me: string, targetId: string): Promise<void>;
export interface FriendSettings {
    showOnline: boolean;
    allowFriendRequests: boolean;
    challengePolicy: 'everyone' | 'friends';
}
export declare function getSettings(me: string): Promise<FriendSettings>;
export declare function updateSettings(me: string, patch: Partial<FriendSettings>): Promise<FriendSettings>;
export declare const RECENT_OPPONENTS_MAX = 10;
export declare const RECENT_OPPONENTS_DAYS = 90;
export interface RecentOpponent {
    userId: string;
    username: string;
    lastPlayed: string;
}
/**
 * Last 10 distinct human opponents (newest match first) from the past 90 days,
 * minus the bot, deleted accounts, current friends and blocks either way.
 */
export declare function recentOpponents(me: string): Promise<RecentOpponent[]>;
export declare function friendLinkUrl(token: string): string;
/**
 * My reusable friend link. Creates the token on first use; `rotate` replaces it
 * so an old (leaked) link stops working. Opening the link only ever sends a
 * normal request that I must accept.
 */
export declare function friendLink(me: string, rotate: boolean): Promise<{
    token: string;
    shareUrl: string;
}>;
export declare function pruneFriendRequests(): Promise<void>;
/** Runs inside userService.deleteAccount's anonymize transaction. */
export declare function deleteFriendDataTx(c: Db, userId: string): Promise<void>;
export {};
//# sourceMappingURL=friendService.d.ts.map