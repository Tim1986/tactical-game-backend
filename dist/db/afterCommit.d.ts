import type { PoolClient } from 'pg';
export declare function beginAfterCommit(client: object): void;
export declare function onCommit(client: object | undefined, fn: () => void): void;
export declare function flushAfterCommit(client: object): void;
export declare function discardAfterCommit(client: object): void;
export type { PoolClient };
//# sourceMappingURL=afterCommit.d.ts.map