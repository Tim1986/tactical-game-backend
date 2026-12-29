import { Request, Response, NextFunction } from 'express';
/** Compare dotted numeric versions. Returns <0 if a<b, 0 if equal, >0 if a>b; NaN if either is malformed. */
export declare function compareVersions(a: string, b: string): number;
/** Owner 12-22: REQUIRED_APP_VERSION is a minimum. Older (or missing/malformed) clients are refused; newer pass. */
export declare function requireAppVersion(req: Request, res: Response, next: NextFunction): void;
//# sourceMappingURL=versionCheck.d.ts.map