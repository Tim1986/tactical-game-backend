"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isReservedUsername = isReservedUsername;
// Audit S5: names that impersonate the game or system accounts, and the
// tombstone prefix used for deleted accounts, are not registrable (any case).
const RESERVED = new Set([
    'fable', 'edenmar', 'support', 'admin', 'administrator', 'moderator', 'mod',
    'system', 'staff', 'official', 'dungeoncombat', 'root', 'claude_test',
]);
function isReservedUsername(name) {
    const lower = name.toLowerCase();
    return RESERVED.has(lower) || lower.startsWith('deleted_');
}
//# sourceMappingURL=username.js.map