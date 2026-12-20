import type { FeatureKey } from '@/lib/plans/features';

export type ReleaseType = 'new' | 'improvement' | 'fix';

/**
 * Entries of /nouveautes, newest first. Only list what is served in production,
 * dated from the merge. Texts live in marketing.nouveautes.releases.<id>.
 * `feature` makes the parity test require the lowest plan name in the texts.
 */
export const RELEASES: {
  id: string;
  pr?: number;
  date: string;
  type: ReleaseType;
  feature?: FeatureKey;
  media?: { src: string; w: number; h: number };
}[] = [
  { id: 'r13', pr: 706, date: '2026-12-20', type: 'new' },
  { id: 'r12', pr: 647, date: '2026-12-14', type: 'fix', feature: 'canAccessService' },
  { id: 'r11', pr: 552, date: '2026-12-05', type: 'new' },
  { id: 'r10', pr: 514, date: '2026-11-28', type: 'new' },
  {
    id: 'r3',
    pr: 460,
    date: '2026-11-23',
    type: 'new',
    feature: 'canAccessVenueReports',
    media: { src: '/marketing/sc-reports-venues.png', w: 2400, h: 1616 },
  },
  { id: 'r1', pr: 446, date: '2026-11-23', type: 'new', feature: 'canAccessTips' },
  { id: 'r2', pr: 313, date: '2026-08-10', type: 'improvement' },
  { id: 'r6', pr: 236, date: '2026-07-06', type: 'new', feature: 'canAccessQrCustomization' },
  { id: 'r8', date: '2026-04-19', type: 'improvement', feature: 'canAccessService' },
  { id: 'r9', date: '2026-03-17', type: 'new', feature: 'canAccessRoomService' },
  { id: 'r7', date: '2026-03-06', type: 'new', feature: 'canAccessMultiCurrency' },
  // Commit a066298f, merged without a PR.
  { id: 'r4', date: '2026-02-11', type: 'new', feature: 'canAccessRecipes' },
];
