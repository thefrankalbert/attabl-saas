// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import type { Table, Zone } from '@/types/admin.types';
import type { QRDesignConfig } from '@/types/qr-design.types';

const h = vi.hoisted(() => ({ exportPdf: vi.fn() }));
vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn() } }));
vi.mock('@/app/actions/qr-design', () => ({
  actionResolveDesignsForTables: async () => ({ success: true, data: {} }),
}));
vi.mock('@/lib/qr/export-card', () => ({ exportResolvedCardsToPdf: h.exportPdf }));

import { BatchQRPreview } from '../BatchQRPreview';

const tb = (id: string, n: string) =>
  ({ id, zone_id: 'z1', table_number: n, display_name: `Salle ${n}` }) as Table;

describe('BatchQRPreview: pages du PDF en ordre naturel', () => {
  afterEach(cleanup);

  it('les cartes suivent l ordre de l apercu (1, 2, 10) et non l ordre texte de la base', async () => {
    h.exportPdf.mockResolvedValue({ skipped: [] });
    render(
      <BatchQRPreview
        // Ordre texte de la base: 1, 10, 2
        tables={[tb('a', '1'), tb('b', '10'), tb('c', '2')]}
        zones={[{ id: 'z1', name: 'Salle' } as Zone]}
        menus={[]}
        selectedMenuId=""
        menuUrl="http://x"
        tenantName="Demo"
        config={{} as QRDesignConfig}
        tableTokens={{}}
      />,
    );
    fireEvent.click(screen.getByRole('button'));
    await waitFor(() => expect(h.exportPdf).toHaveBeenCalled());
    const cards = h.exportPdf.mock.calls[0][0] as { tableName: string }[];
    expect(cards.map((c) => c.tableName)).toEqual(['Salle 1', 'Salle 2', 'Salle 10']);
  });
});
