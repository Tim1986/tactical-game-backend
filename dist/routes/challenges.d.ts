import { RequestHandler } from 'express';
export declare const challengeRouter: import("express-serve-static-core").Router;
/**
 * S3: per-user limit on issuing challenges (issue, cancel, issue would
 * otherwise repeat CHALLENGE_RECEIVED pushes). Built per app, like the
 * friends limiters. Applies to POST / only.
 */
export declare function createChallengeIssueLimiter(): RequestHandler;
//# sourceMappingURL=challenges.d.ts.map