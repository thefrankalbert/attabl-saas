import { describe, it, expect, vi } from 'vitest';
import React, { isValidElement, type ReactElement } from 'react';
import { createFakeSupabase } from '@/services/__tests__/helpers/fake-supabase';

// TZ-01: Reglages > Tables suit les memes espaces que Service et QR codes:
// ceux du restaurant, ACTIFS seulement, defaut stable.

const state = vi.hoisted(() => ({ client: null as unknown }));

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('@/components/admin/FeatureUpgradeWall', () => ({ FeatureUpgradeWall: () => null }));
vi.mock('@/lib/cache', () => ({
  getTenant: async () => ({
    id: 't1',
    subscription_plan: 'pro',
    subscription_status: 'active',
    trial_ends_at: null,
  }),
}));
vi.mock('@/lib/auth/require-admin-permission', () => ({
  requireAdminPermission: async () => undefined,
}));
vi.mock('@/lib/auth/redirect-to-main', () => ({
  redirectToLogin: () => {
    throw new Error('redirect');
  },
}));
vi.mock('@/lib/admin-page-metadata', () => ({ adminPageMetadata: vi.fn() }));
vi.mock('@/components/admin/settings/TablesClient', () => ({ TablesClient: () => null }));
vi.mock('@/components/admin/settings/TablesVenueSelect', () => ({ TablesVenueSelect: () => null }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => state.client }));

const venue = (id: string, tenant: string, createdAt: string, isActive = true) => ({
  id,
  name: `Espace ${id}`,
  slug: id,
  tenant_id: tenant,
  created_at: createdAt,
  is_active: isActive,
});

function seed() {
  const { client, db } = createFakeSupabase({
    admin_users: [{ tenant_id: 't1', user_id: 'u1' }],
    venues: [
      venue('old-off', 't1', '2025-01-01', false),
      venue('a-1', 't1', '2026-01-01'),
      venue('a-2', 't1', '2026-02-01'),
      venue('b-1', 'other', '2024-01-01'),
    ],
    zones: [],
    tables: [],
  });
  state.client = {
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: (t: string) => {
      const q = client.from(t) as unknown as Record<string, () => unknown>;
      q.single = q.maybeSingle;
      return q;
    },
  };
  return db;
}

async function render(venue?: string) {
  const { default: Page } = await import('../page');
  const el = (await Page({
    params: Promise.resolve({ site: 'resto' }),
    searchParams: Promise.resolve({ venue }),
  })) as ReactElement;
  const kids = React.Children.toArray((el.props as { children?: React.ReactNode }).children);
  const client = kids.find((k) => isValidElement(k) && 'initialZones' in (k.props as object));
  const select = kids.find((k) => isValidElement(k) && k.type !== (client as ReactElement).type);
  const sel = select as ReactElement<{ children?: ReactElement<{ venues: { id: string }[] }> }>;
  return {
    venueId: (client as ReactElement<{ venueId: string }>).props.venueId,
    listed: sel?.props.children?.props.venues.map((v) => v.id),
  };
}

describe('Reglages > Tables: espaces actifs du restaurant seulement', () => {
  it("le defaut est le plus ancien espace ACTIF (temoin: l'inactif est plus ancien)", async () => {
    seed();
    const r = await render();
    expect(r.venueId).toBe('a-1');
    expect(r.listed).toEqual(['a-1', 'a-2']);
  });

  it('refuse un espace inactif ou celui d un autre restaurant', async () => {
    seed();
    expect((await render('old-off')).venueId).toBe('a-1');
    expect((await render('b-1')).venueId).toBe('a-1');
  });

  it('temoin: un espace actif du restaurant est honore', async () => {
    seed();
    expect((await render('a-2')).venueId).toBe('a-2');
  });
});
