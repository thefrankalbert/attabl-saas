import { describe, it, expect, vi, beforeEach } from 'vitest';
import React, { isValidElement, type ReactElement, type ReactNode } from 'react';

// M1 (audit fonctionnel 2026-12-18): la personnalisation du QR est Pro et plus.
// Un restaurant Starter paye recoit le mur a la place des onglets Personnaliser
// et Affecter, et ses modeles enregistres ne sont pas lus. Temoins: en Pro et
// pendant l'essai (droits Business), l'ecran reste ouvert.

const state = vi.hoisted(() => ({
  tenant: {
    subscription_plan: 'starter' as string,
    subscription_status: 'active' as string,
    trial_ends_at: null as string | null,
  },
  designsLus: 0,
}));

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('@/lib/cache', () => ({
  getTenant: async () => ({
    id: 't1',
    name: 'Resto',
    slug: 'resto',
    logo_url: null,
    primary_color: '#000000',
    ...state.tenant,
  }),
}));
vi.mock('@/lib/auth/require-admin-permission', () => ({
  requireAdminMember: async () => ({
    tenantId: 't1',
    postes: ['owner'],
    levels: { 'settings.edit': 'full' },
  }),
}));
vi.mock('@/lib/admin-page-metadata', () => ({ adminPageMetadata: vi.fn() }));
vi.mock('@/components/admin/TenantNotFound', () => ({ default: () => null }));
vi.mock('@/components/admin/FeatureUpgradeWall', () => ({ FeatureUpgradeWall: () => null }));
vi.mock('../QRCodePage', () => ({ QRCodePage: () => null }));
vi.mock('@/lib/qr/table-token', () => ({
  isTableTokenConfigured: () => true,
  signTableToken: () => null,
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (table: string) => {
      if (table === 'qr_designs') state.designsLus++;
      const rows =
        table === 'venues'
          ? [{ id: 'v1', name: 'Salle', created_at: '2026-01-01' }]
          : table === 'qr_designs'
            ? [{ id: 'd1', name: 'Mon modele', is_default: true, config: {} }]
            : [];
      const qb = {
        select: () => qb,
        eq: () => qb,
        in: () => qb,
        is: () => qb,
        order: () => qb,
        then: (resolve: (v: { data: unknown[] }) => void) => resolve({ data: rows }),
      };
      return qb;
    },
  }),
}));

type QrProps = { designs: unknown[]; customizationWall?: ReactNode };

async function props(tenant: typeof state.tenant): Promise<QrProps> {
  state.tenant = tenant;
  const { default: Page } = await import('../page');
  const el = (await Page({
    params: Promise.resolve({ site: 'resto' }),
    searchParams: Promise.resolve({}),
  })) as ReactElement;
  const enfant = React.Children.toArray((el.props as { children?: ReactNode }).children)[0];
  if (!isValidElement(enfant)) throw new Error('QRCodePage absent');
  return enfant.props as QrProps;
}

describe('Page QR - personnalisation selon l offre (M1)', () => {
  beforeEach(() => {
    state.designsLus = 0;
  });

  it('Starter paye: mur affiche, modeles non lus', async () => {
    const p = await props({
      subscription_plan: 'starter',
      subscription_status: 'active',
      trial_ends_at: null,
    });
    expect(isValidElement(p.customizationWall)).toBe(true);
    // Le mur est construit a chaque visite de la page (meme pour imprimer):
    // sans tenantId, il n'enregistre pas de fausse "tentative d'acces".
    const mur = p.customizationWall as ReactElement<{ tenantId?: string }>;
    expect(mur.props.tenantId).toBeUndefined();
    expect(p.designs).toEqual([]);
    expect(state.designsLus).toBe(0);
  });

  it('temoin Pro paye: ecran ouvert, modeles lus', async () => {
    const p = await props({
      subscription_plan: 'pro',
      subscription_status: 'active',
      trial_ends_at: null,
    });
    expect(p.customizationWall).toBeUndefined();
    expect(p.designs).toHaveLength(1);
    expect(state.designsLus).toBe(1);
  });

  it('temoin essai en cours sur Starter: droits Business, ecran ouvert', async () => {
    const p = await props({
      subscription_plan: 'starter',
      subscription_status: 'trial',
      trial_ends_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    });
    expect(p.customizationWall).toBeUndefined();
    expect(p.designs).toHaveLength(1);
  });
});
