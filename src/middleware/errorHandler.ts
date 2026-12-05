import { Request, Response, NextFunction } from 'express';
import { logger } from '../utils/logger.js';
import { Errors } from '../utils/response.js';
import { captureError } from '../observability/sentry.js';

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  // Express requires all 4 params even if next is unused
  _next: NextFunction
): void {
  // body-parser errors: client fault. Answer 400/413 without Sentry and never log err.body (audit S3).
  const type = (err as { type?: string } | null)?.type;
  if (type === 'entity.parse.failed' || type === 'entity.too.large') {
    const tooLarge = type === 'entity.too.large';
    logger.warn({ path: req.path, method: req.method, type }, 'Rejected request body');
    res.status(tooLarge ? 413 : 400).json({
      success: false,
      error: { code: tooLarge ? 'PAYLOAD_TOO_LARGE' : 'INVALID_JSON', message: tooLarge ? 'Request body too large' : 'Malformed JSON body' },
    });
    return;
  }
  logger.error({ err, path: req.path, method: req.method }, 'Unhandled error');
  captureError(err, { path: req.path, method: req.method });
  if (res.headersSent) return;
  Errors.internal(res);
}

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: `Route not found: ${req.method} ${req.path}`,
    },
  });
}
