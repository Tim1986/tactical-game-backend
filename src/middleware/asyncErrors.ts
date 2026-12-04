// Express 4 does not forward rejected promises from async handlers to the error
// middleware (audit S3): the request hangs and the process logs an unhandled
// rejection. Patch Layer once so a rejected handler promise goes to next(err),
// the same thing express-async-errors does.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore -- internal express module, no types
import Layer from 'express/lib/router/layer.js';

type Handler = (req: unknown, res: unknown, next: (err?: unknown) => void) => unknown;
const proto = (Layer as { prototype: { handle_request: Handler; handle: Handler; __asyncPatched?: boolean } }).prototype;

if (!proto.__asyncPatched) {
  proto.__asyncPatched = true;
  proto.handle_request = function handle(this: { handle: Handler }, req, res, next) {
    const fn = this.handle;
    if (fn.length > 3) return next();
    try {
      const ret = fn(req, res, next) as { catch?: (cb: (e: unknown) => void) => void } | undefined;
      if (ret && typeof ret.catch === 'function') ret.catch((e: unknown) => next(e ?? new Error('Rejected')));
    } catch (err) {
      next(err);
    }
  };
}
