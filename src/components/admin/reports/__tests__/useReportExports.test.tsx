// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const written: string[] = [];
const tableCells: string[] = [];

vi.mock('jspdf', () => ({
  jsPDF: class {
    lastAutoTable = { finalY: 10 };
    internal = { pageSize: { getHeight: () => 297 } };
    setFont() {}
    setTextColor() {}
    setFontSize() {}
    setDrawColor() {}
    setLineWidth() {}
    setPage() {}
    line() {}
    getNumberOfPages() {
      return 1;
    }
    text(value: string) {
      written.push(String(value));
    }
    save() {}
  },
}));
vi.mock('jspdf-autotable', () => ({
  default: (_doc: unknown, opts: { head: string[][]; body: string[][] }) => {
    tableCells.push(...opts.head.flat(), ...opts.body.flat());
  },
}));
vi.mock('next-intl', () => ({
  useTimeZone: () => 'Africa/Abidjan',
  useTranslations: () => (key: string) => key,
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn() } }));

import { useReportExports } from '../useReportExports';

// Meme espace que Intl.NumberFormat fr: U+202F entre les milliers, U+00A0 avant la devise.
const fmt = (n: number) => `${n.toLocaleString('en-US').replace(/,/g, ' ')} FCFA`;

const args = {
  currency: 'XOF' as const,
  fmt,
  periodDisplayLabel: 'semaine',
  summary: { revenue: 14543000, orders: 629, avgBasket: 23121, tips: 0 },
  topItems: [{ id: 'i-1', name: 'Champagne', quantity: 10, revenue: 450000 }],
  dailyStats: [],
  categories: [{ category: 'Boissons', revenue: 1735000, percentage: 12 }],
};

describe('useReportExports - export PDF', () => {
  beforeEach(() => {
    written.length = 0;
    tableCells.length = 0;
  });

  it("n'ecrit ni U+202F ni U+00A0 dans le PDF et garde les montants lisibles", async () => {
    const { result } = renderHook(() => useReportExports(args));
    await act(async () => {
      await result.current.handleExportPDF();
    });
    const all = [...written, ...tableCells];
    expect(all).toContain('14 543 000 FCFA');
    expect(all).toContain('450 000 FCFA');
    expect(all).toContain('1 735 000 FCFA');
    for (const s of all) {
      expect(s).not.toMatch(/[  ]/);
    }
  });

  it('temoin: le formateur de l ecran contient bien les espaces insecables', () => {
    expect(fmt(14543000)).toMatch(/[  ]/);
  });
});

// Lot 2 : sans reports.money, le CSV ne porte que les plats et leurs quantites.
describe('useReportExports - export CSV', () => {
  async function exportCsv(withMoney: boolean | undefined): Promise<string> {
    let captured: Blob | null = null;
    const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
    URL.createObjectURL = (b: Blob | MediaSource) => {
      captured = b as Blob;
      return 'blob:test';
    };
    URL.revokeObjectURL = () => {};
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      const { result } = renderHook(() =>
        useReportExports({
          ...args,
          topItems: [
            {
              id: 'i-1',
              name: 'Champagne',
              quantity: 10,
              revenue: withMoney === false ? null : 450000,
            },
          ],
          // Sans reports.money le hook de donnees ne rend aucune categorie.
          categories: withMoney === false ? [] : args.categories,
          withMoney,
        }),
      );
      act(() => {
        result.current.handleExportCSV();
      });
    } finally {
      click.mockRestore();
      URL.createObjectURL = original.create;
      URL.revokeObjectURL = original.revoke;
    }
    expect(captured).not.toBeNull();
    return (captured as unknown as Blob).text();
  }

  it('withMoney faux : ni colonne de recette, ni ligne de synthese, ni montant', async () => {
    const csv = await exportCsv(false);
    expect(csv).toContain('Champagne');
    expect(csv).toContain('1,"Champagne",10');
    expect(csv).not.toContain('revenueLabel');
    expect(csv).not.toContain('averageBasket');
    expect(csv).not.toContain('14543000');
    expect(csv).not.toContain('450000');
    // La ligne d en-tete des plats n a que 3 colonnes.
    expect(csv).toContain('#,colName,colSales\n');
  });

  it('temoin, withMoney par defaut : la synthese et la colonne de recette sont la', async () => {
    const csv = await exportCsv(undefined);
    expect(csv).toContain('revenueLabel,orders,averageBasket,tipsLabel');
    expect(csv).toContain('14543000,629,23121,0');
    expect(csv).toContain('1,"Champagne",10,450000');
    expect(csv).toContain('#,colName,colSales,revenueLabel');
  });
});
