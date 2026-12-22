import { Request, Response, NextFunction } from 'express';
import { config } from '../config/index.js';
import { Errors } from '../utils/response.js';

/** Compare dotted numeric versions. Returns <0 if a<b, 0 if equal, >0 if a>b; NaN if either is malformed. */
export function compareVersions(a: string, b: string): number {
  const pa = a.trim().split('.'), pb = b.trim().split('.');
  if (![...pa, ...pb].every((p) => /^\d+$/.test(p))) return NaN;
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = Number(pa[i] ?? 0) - Number(pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** Owner 12-22: REQUIRED_APP_VERSION is a minimum. Older (or missing/malformed) clients are refused; newer pass. */
export function requireAppVersion(req: Request, res: Response, next: NextFunction): void {
  const required = config.game.requiredAppVersion;
  if (!required) { next(); return; }
  const clientVersion = req.headers['x-app-version'] as string | undefined;
  const cmp = clientVersion ? compareVersions(clientVersion, required) : NaN;
  if (!(cmp >= 0)) {
    Errors.upgradeRequired(res, required);
    return;
  }
  next();
}
