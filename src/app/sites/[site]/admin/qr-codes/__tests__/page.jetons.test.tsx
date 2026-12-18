import { describe, it, expect, vi, beforeEach } from 'vitest';
import React, { isValidElement, type ReactElement } from 'react';

// S3 (audit securite 2026-12-04): les jetons signes des QR de table ne
// partent qu'a ceux qui gerent les QR (`settings.edit`). Temoin: le meme rendu
// avec ce droit envoie bien un jeton par table.

const state = vi.hoisted(() => ({
  levels: {} as Record<string, string>,
  tablesLues: 0,
}));

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('@/lib/cache', () => ({
  getTenant: async () => ({
    id: 't1',
    name: 'Resto',
    slug: 'resto',
    logo_url: null,
    primary_color: '#000000',
  }),
}));
vi.mock('@/lib/auth/require-admin-permission', () => ({
  requireAdminMember: async () => ({ tenantId: 't1', postes: ['serveur'], levels: state.levels }),
}));
vi.mock('@/lib/admin-page-metadata', () => ({ adminPageMetadata: vi.fn() }));
vi.mock('@/components/admin/TenantNotFound', () => ({ default: () => null }));
vi.mock('../QRCodePage', () => ({ QRCodePage: () => null }));
vi.mock('@/lib/qr/table-token', () => ({
  isTableTokenConfigured: () => true,
  signTableToken: ({ tableId }: { tableId: string }) => `jeton-${tableId}`,
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (table: string) => {
      const rows =
        table === 'tables'
          ? (state.tablesLues++, [{ id: 'table-1', table_number: '1', qr_version: 1 }])
          : table === 'venues'
            ? [{ id: 'v1', name: 'Salle', created_at: '2026-01-01' }]
            : table === 'zones'
              ? [{ id: 'z1' }]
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

type QrProps = {
  tableTokens: Record<string, string>;
  tables: unknown[];
  tableQrRestricted?: boolean;
};

async function props(levels: Record<string, string>): Promise<QrProps> {
  state.levels = levels;
  const { default: Page } = await import('../page');
  const el = (await Page({
    params: Promise.resolve({ site: 'resto' }),
    searchParams: Promise.resolve({}),
  })) as ReactElement;
  const enfant = React.Children.toArray((el.props as { children?: React.ReactNode }).children)[0];
  if (!isValidElement(enfant)) throw new Error('QRCodePage absent');
  return enfant.props as QrProps;
}

describe('Page QR - jetons des tables (S3)', () => {
  beforeEach(() => {
    state.tablesLues = 0;
  });

  it('un membre sans settings.edit ne recoit aucun jeton ni table', async () => {
    const p = await props({ 'orders.take': 'full' });
    expect(p.tableTokens).toEqual({});
    expect(p.tables).toEqual([]);
    expect(p.tableQrRestricted).toBe(true);
    expect(state.tablesLues).toBe(0);
  });

  it('temoin: avec settings.edit, chaque table recoit son jeton', async () => {
    const p = await props({ 'settings.edit': 'full' });
    expect(p.tableTokens).toEqual({ 'table-1': 'jeton-table-1' });
    expect(p.tableQrRestricted).toBe(false);
  });
});
