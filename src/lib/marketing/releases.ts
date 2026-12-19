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
  { id: 'r12', pr: 647, date: '2026-12-14', type: 'fix', feature: 'canAccessService' },
  { id: 'r4', pr: 618, date: '2026-12-12', type: 'improvement', feature: 'canAccessRecipes' },
  { id: 'r10', pr: 550, date: '2026-12-05', type: 'new' },
  { id: 'r11', pr: 552, date: '2026-12-05', type: 'new' },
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
];
