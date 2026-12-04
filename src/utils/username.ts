// Audit S5: names that impersonate the game or system accounts, and the
// tombstone prefix used for deleted accounts, are not registrable (any case).
const RESERVED = new Set([
  'fable', 'edenmar', 'support', 'admin', 'administrator', 'moderator', 'mod',
  'system', 'staff', 'official', 'dungeoncombat', 'root', 'claude_test',
]);

export function isReservedUsername(name: string): boolean {
  const lower = name.toLowerCase();
  return RESERVED.has(lower) || lower.startsWith('deleted_');
}
