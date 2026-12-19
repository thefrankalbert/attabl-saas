import { describe, it, expect } from 'vitest';
import { RELEASES } from '@/lib/marketing/releases';
import { getPlanLimits } from '@/lib/plans/features';
import fr from '@/messages/fr-FR.json';
import en from '@/messages/en-US.json';

const PAID = { pro: 'Pro', business: 'Business', enterprise: 'Enterprise' } as const;

describe('/nouveautes entries', () => {
  it('are newest first, never in the future, with unique ids and PR numbers', () => {
    const dates = RELEASES.map((r) => r.date);
    expect(dates).toEqual([...dates].sort().reverse());
    expect(new Date(dates[0]).getTime()).toBeLessThanOrEqual(Date.now());
    const prs = RELEASES.flatMap((r) => r.pr ?? []);
    expect(new Set(prs).size).toBe(prs.length);
    expect(new Set(RELEASES.map((r) => r.id)).size).toBe(RELEASES.length);
  });

  for (const { id, feature } of RELEASES) {
    it(`${id} has its texts and names the lowest plan that opens it`, () => {
      for (const messages of [fr, en]) {
        const releases: Record<string, Record<string, string>> = messages.marketing.nouveautes
          .releases;
        const entry = releases[id] ?? {};
        for (const key of ['title', 'body', 'i1', 'i2', 'i3']) expect(entry[key], key).toBeTruthy();
        if (!feature) continue;

        if (getPlanLimits('starter', 'active', null)[feature]) continue;
        const lowest = (['pro', 'business', 'enterprise'] as const).find(
          (plan) => getPlanLimits(plan, 'active', null)[feature],
        );
        const text = Object.values(entry).join(' ');
        expect(text).toMatch(new RegExp(`\\b${PAID[lowest ?? 'enterprise']}\\b`));
        // A Business entry must not let the reader think Pro is enough.
        if (lowest === 'business') expect(text).not.toMatch(/\bPro\b/);
      }
    });
  }
});
