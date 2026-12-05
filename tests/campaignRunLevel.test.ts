// [Owner 12-04] The levelup stops are the ONLY source of the run level, and
// every encounter's authored `level` (what the sims build at) must equal the
// level the stops give on every path. Even pace: L1-L5 for e1-e5, e6 holds
// at L5, then one level per fight to L10 (e11, e12 both L10).
import { describe, it, expect } from 'vitest';
import { CAMPAIGNS } from '../src/campaigns/index.js';
import { stopLevelAtNode } from '../src/campaigns/runtime.js';
import { CampaignDefinition } from '../src/campaigns/types.js';

function walk(c: CampaignDefinition): { node: string; enc: string; level: number; path: string }[] {
  const out: { node: string; enc: string; level: number; path: string }[] = [];
  const go = (id: string, level: number, path: string[], depth: number): void => {
    if (depth > 500) throw new Error(`${c.slug}: cycle at ${id}`);
    const n = c.nodes[id];
    if (!n) throw new Error(`${c.slug}: dangling node ${id}`);
    const p = [...path, id];
    if (n.kind === 'levelup') return go(n.next, n.level, p, depth + 1);
    if (n.kind === 'encounter') { out.push({ node: id, enc: n.encounter, level, path: p.join('>') }); return go(n.next, level, p, depth + 1); }
    if (n.kind === 'choice') { for (const ch of n.choices) go(ch.next, level, p, depth + 1); return; }
    if (n.kind !== 'end') go(n.next, level, p, depth + 1);
  };
  go(c.startNode, 1, [], 0);
  return out;
}

// [Owner 12-04] Unlit Beacon = owner-playtested yardstick; keeps its own level pace.
const UNLIT_PACE: Record<string, number> = { e1: 1, e2: 2, e3: 3, e4: 3, e5: 4, e6: 5, e7: 5, e8: 7, e9: 8, e10: 8, e11: 10, e12: 10 };
const PACE: Record<string, number> = { e1: 1, e2: 2, e3: 3, e4: 4, e5: 5, e6: 5, e7: 6, e8: 7, e9: 8, e10: 9, e11: 10, e12: 10 };

describe('campaign level parity (stops vs enc.level)', () => {
  for (const c of Object.values(CAMPAIGNS)) {
    it(`${c.slug}: on every path each fight's stop level equals enc.level`, () => {
      const visits = walk(c);
      expect(visits.length).toBeGreaterThan(0);
      for (const v of visits) {
        expect(v.level, `${v.enc} via ${v.path}`).toBe(c.encounters[v.enc].level);
      }
    });
    it(`${c.slug}: expected pace`, () => {
      const pace = c.slug === 'unlitbeacon' ? UNLIT_PACE : PACE;
      for (const [enc, def] of Object.entries(c.encounters)) {
        if (enc in pace) expect(def.level, enc).toBe(pace[enc]);
      }
      // Moonberry e4b is reached from the same stop as e4.
      if (c.encounters.e4b) expect(c.encounters.e4b.level).toBe(c.encounters.e4.level);
    });
  }

  it('stopLevelAtNode matches the walk and handles unknown nodes', () => {
    for (const c of Object.values(CAMPAIGNS)) {
      for (const v of walk(c)) expect(stopLevelAtNode(c, v.node)).toBe(v.level);
      expect(stopLevelAtNode(c, c.startNode)).toBe(1);
      expect(stopLevelAtNode(c, 'no-such-node')).toBeUndefined();
    }
  });
});
