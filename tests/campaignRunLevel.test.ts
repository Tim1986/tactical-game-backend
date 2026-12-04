// [AUDIT 12-04 P1-1] The live run level must equal the encounter's authored level.
import { describe, it, expect } from 'vitest';
import { CAMPAIGNS } from '../src/campaigns/index.js';
import { runLevelAtNode } from '../src/campaigns/runtime.js';
import { CampaignDefinition } from '../src/campaigns/types.js';

/** Walk every path; at each encounter node yield the level the OLD rule
 *  (levelup nodes only) left in run.level. */
function walk(c: CampaignDefinition): { node: string; enc: string; stored: number }[] {
  const out: { node: string; enc: string; stored: number }[] = [];
  const seen = new Set<string>();
  const go = (id: string, level: number) => {
    const key = `${id}@${level}`;
    if (seen.has(key)) return;
    seen.add(key);
    const n = c.nodes[id];
    if (!n) return;
    if (n.kind === 'levelup') return go(n.next, n.level);
    if (n.kind === 'encounter') { out.push({ node: id, enc: n.encounter, stored: level }); return go(n.next, level); }
    if (n.kind === 'choice') { for (const ch of n.choices) go(ch.next, level); return; }
    if ('next' in n && typeof n.next === 'string') go(n.next, level);
  };
  go(c.startNode, 1);
  return out;
}

describe('runLevelAtNode', () => {
  for (const c of Object.values(CAMPAIGNS)) {
    it(`${c.slug}: every encounter plays at its authored level`, () => {
      const visits = walk(c);
      expect(visits.length).toBeGreaterThan(0);
      for (const v of visits) {
        expect(runLevelAtNode(c, v.node, v.stored), `${v.enc}`).toBe(c.encounters[v.enc].level);
      }
    });
  }

  it('a 1.0.123 save sitting on e7 at L5 loads at L6', () => {
    for (const c of Object.values(CAMPAIGNS)) {
      const v = walk(c).find((x) => x.enc === 'e7');
      if (!v) continue;
      expect(v.stored).toBe(5); // the old bug
      expect(runLevelAtNode(c, v.node, 5)).toBe(6);
    }
  });

  it('non-encounter nodes keep the stored level', () => {
    const c = Object.values(CAMPAIGNS)[0];
    expect(runLevelAtNode(c, c.startNode, 1)).toBe(1);
    expect(runLevelAtNode(c, 'no-such-node', 4)).toBe(4);
  });

});
