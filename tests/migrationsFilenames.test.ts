/**
 * R6 (audit 2026-12-04): the migration runner keys on the full filename and
 * sorts lexically. Guard the directory: unique, NNNN_ prefix, prefixes unique
 * except the grandfathered pair of 0011 files (never rename those — the runner
 * would re-apply them under the new name).
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const dir = path.join(__dirname, '..', 'src', 'db', 'migrations');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();

describe('migration filenames', () => {
  it('all match ^\\d{4}_ and end in .sql', () => {
    for (const f of files) expect(f).toMatch(/^\d{4}_[a-z0-9_]+\.sql$/);
  });
  it('numeric prefixes are unique except the grandfathered 0011 pair', () => {
    const counts = new Map<string, string[]>();
    for (const f of files) counts.set(f.slice(0, 4), [...(counts.get(f.slice(0, 4)) ?? []), f]);
    const dupes = [...counts.entries()].filter(([, v]) => v.length > 1);
    expect(dupes).toEqual([['0011', ['0011_cleanup_damage_types_status_effects.sql', '0011_queue_app_version.sql']]]);
  });
});
