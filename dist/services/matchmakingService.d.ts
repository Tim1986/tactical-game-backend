export declare class AlreadyInQueueError extends Error {
    constructor();
}
export declare class NotInQueueError extends Error {
    constructor();
}
export declare class ActiveMatchExistsError extends Error {
    constructor();
}
export declare class TeamNotFoundError extends Error {
    constructor();
}
/** M9: queue rows older than this are dropped by the job (stale installs, closed apps). */
export declare const QUEUE_MAX_AGE_HOURS = 48;
/** M9: the Elo search window stops widening here. */
export declare const MAX_ELO_SEARCH_RANGE = 400;
export declare function enterQueue(userId: string, teamId: string, appVersion?: string): Promise<{
    position: number;
}>;
export declare function leaveQueue(userId: string): Promise<void>;
export declare function getQueueStatus(userId: string): Promise<{
    inQueue: boolean;
    enteredAt?: string;
    elo?: number;
    searchRange?: number;
    waitSeconds?: number;
}>;
export declare function runMatchmakingJob(): Promise<void>;
/**
 * M2/M3: lists expired matches only; each is completed by matchService.timeoutMatch
 * under the row lock, re-checked, through finalizeMatch (Elo/XP/analytics).
 */
export declare function runDeadlineEnforcer(): Promise<void>;
//# sourceMappingURL=matchmakingService.d.ts.map