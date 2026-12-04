/** Audit 2026-12-04: P2-4 (unfailable goals) and P3-6 (banned enemy specials). */
import { describe, it, expect } from 'vitest';
import { CAMPAIGNS } from '../src/campaigns/index.js';
import { buildCampaignEnemyInstance } from '../src/campaigns/runtime.js';

const TIERS = ['easy', 'medium', 'hard', 'nightmare'] as const;

describe('campaign content audit 12-04', () => {
  it('every enemy builds with a legal kit (banned specials fail loudly)', () => {
    for (const c of Object.values(CAMPAIGNS)) {
      for (const [key, e] of Object.entries(c.enemies ?? {})) {
        const u = buildCampaignEnemyInstance(e, 'enemy', { x: 0, y: 0 }, 'medium', 1);
        expect(u.abilities, `${c.slug}/${key}`).not.toContain('assassinate');
        expect(u.abilities, `${c.slug}/${key}`).not.toContain('kill_shot');
      }
    }
    expect(() => buildCampaignEnemyInstance({ baseClass: 'rogue', name: 'x' } as never, 'enemy', { x: 0, y: 0 }, 'medium', 1)).toThrow(/banned special/);
  });

  it('no win_by_round goal is earned by every win on any tier', () => {
    for (const c of Object.values(CAMPAIGNS)) {
      for (const [id, enc] of Object.entries(c.encounters ?? {})) {
        for (const g of enc.goals ?? []) {
          if (g.check.kind !== 'win_by_round') continue;
          for (const l of enc.objective?.loss ?? []) {
            if (l.kind !== 'round_reached') continue;
            for (const d of TIERS) expect(g.check.round, `${c.slug}/${id}/${g.slug}/${d}`).toBeLessThan(l.roundByDifficulty?.[d] ?? l.round);
          }
        }
      }
    }
  });
});
