"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
// Express 4 does not forward rejected promises from async handlers to the error
// middleware (audit S3): the request hangs and the process logs an unhandled
// rejection. Patch Layer once so a rejected handler promise goes to next(err),
// the same thing express-async-errors does.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore -- internal express module, no types
const layer_js_1 = __importDefault(require("express/lib/router/layer.js"));
const proto = layer_js_1.default.prototype;
if (!proto.__asyncPatched) {
    proto.__asyncPatched = true;
    proto.handle_request = function handle(req, res, next) {
        const fn = this.handle;
        if (fn.length > 3)
            return next();
        try {
            const ret = fn(req, res, next);
            if (ret && typeof ret.catch === 'function')
                ret.catch((e) => next(e ?? new Error('Rejected')));
        }
        catch (err) {
            next(err);
        }
    };
}
//# sourceMappingURL=asyncErrors.js.map