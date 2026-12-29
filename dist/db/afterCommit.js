"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.beginAfterCommit = beginAfterCommit;
exports.onCommit = onCommit;
exports.flushAfterCommit = flushAfterCommit;
exports.discardAfterCommit = discardAfterCommit;
/**
 * Side effects (pushes, achievement evaluation) that must only run once the
 * surrounding transaction has COMMITTED. withTransaction registers each client
 * it opens; onCommit queues work on it, flushed after COMMIT and dropped on
 * ROLLBACK. A client withTransaction did not open (tests, plain pool) runs the
 * work on the next tick, as before.
 */
const pending = new WeakMap();
function beginAfterCommit(client) {
    pending.set(client, []);
}
function onCommit(client, fn) {
    const list = client ? pending.get(client) : undefined;
    if (list)
        list.push(fn);
    else
        setImmediate(fn);
}
function flushAfterCommit(client) {
    const list = pending.get(client) ?? [];
    pending.delete(client);
    for (const fn of list)
        setImmediate(fn);
}
function discardAfterCommit(client) {
    pending.delete(client);
}
//# sourceMappingURL=afterCommit.js.map