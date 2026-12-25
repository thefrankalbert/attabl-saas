import { describe, it, expect } from 'vitest';
import { buildStockReport, reportToCsv } from '../inventory-report';
import type { StockStatus } from '@/types/inventory.types';

const LABELS = {
  ingredient: 'Ingredient',
  unit: 'Unite',
  stock: 'Stock',
  minAlert: 'Alerte',
  theoretical: 'Theorique',
  counted: 'Compte',
  gap: 'Ecart',
  category: 'Categorie',
  unitCost: 'Cout',
  value: 'Valeur',
  status: 'Statut',
  low: 'Bas',
  ok: 'OK',
  total: 'Total',
};

const rows: StockStatus[] = [
  {
    id: '1',
    name: 'Tomate',
    unit: 'kg',
    current_stock: 12,
    min_stock_alert: 5,
    cost_per_unit: 500,
    category: 'Legumes',
    is_active: true,
    nb_items_using: 3,
    is_low: false,
  },
  {
    id: '2',
    name: 'Huile',
    unit: 'L',
    current_stock: 2,
    min_stock_alert: 4,
    cost_per_unit: 1500,
    category: null,
    is_active: true,
    nb_items_using: 5,
    is_low: true,
  },
];

describe('buildStockReport', () => {
  it('simple model has 5 columns and one row per ingredient', () => {
    const t = buildStockReport(rows, 'simple', 'XAF', LABELS);
    expect(t.columns).toHaveLength(5);
    expect(t.rows).toHaveLength(2);
    expect(t.rows[0][0]).toBe('Tomate');
    expect(t.rows[1][4]).toBe('Bas'); // Huile is_low
  });

  it('detailed model computes a value total', () => {
    const t = buildStockReport(rows, 'detailed', 'XAF', LABELS);
    expect(t.columns).toHaveLength(8);
    expect(t.totals).toBeDefined();
    // total value = 12*500 + 2*1500 = 9000 (formatted); assert the raw amount is present
    expect(t.totals?.some((c) => c.includes('9') && c.includes('000'))).toBe(true);
  });

  // Lot C stock (controle PR #618): a product in g bought 385 F/kg costs
  // 0,385 F/g. Rounded to the franc the export showed "0 FCFA".
  it('detailed model: a unit cost under 1 F keeps its decimals', () => {
    const riz: StockStatus = {
      ...rows[0],
      name: 'Riz',
      unit: 'g',
      current_stock: 25000,
      cost_per_unit: 0.385,
    };
    const t = buildStockReport([riz], 'detailed', 'XAF', LABELS);
    expect(t.rows[0][5]).toMatch(/^0[,.]385 /);
    expect(t.totals?.[6].replace(/\D/g, '')).toBe('9625');
  });

  // Recontrole PR #618 : le stock est a 3 decimales ; 0,385 kg ne s'exporte pas "0,39".
  it('quantities keep 3 decimals (screen/CSV and PDF)', () => {
    const sac: StockStatus = { ...rows[0], name: 'Riz', unit: 'kg', current_stock: 0.385 };
    expect(buildStockReport([sac], 'detailed', 'XAF', LABELS).rows[0][3]).toBe('0.385');
    expect(buildStockReport([sac], 'detailed', 'XAF', LABELS, 'fr-FR').rows[0][3]).toBe('0,385');
    const demi: StockStatus = { ...rows[0], current_stock: 3.5 };
    expect(buildStockReport([demi], 'detailed', 'XAF', LABELS).rows[0][3]).toBe('3.50');
  });

  it('count-sheet leaves counted + gap blank for manual entry', () => {
    const t = buildStockReport(rows, 'count-sheet', 'XAF', LABELS);
    expect(t.columns.map((c) => c.key)).toContain('counted');
    expect(t.rows[0][3]).toBe('');
    expect(t.rows[0][4]).toBe('');
  });

  it('reportToCsv includes header, rows and totals', () => {
    const t = buildStockReport(rows, 'detailed', 'XAF', LABELS);
    const csv = reportToCsv(t);
    const lines = csv.split('\n');
    expect(lines[0]).toContain('Ingredient');
    expect(lines).toHaveLength(1 + 2 + 1); // header + 2 rows + totals
  });

  it('reportToCsv neutralizes formula-prefixed cell values (CSV injection guard)', () => {
    const evil: StockStatus[] = [
      {
        id: '9',
        name: '=HYPERLINK("http://evil","x")',
        unit: 'kg',
        current_stock: 1,
        min_stock_alert: 1,
        cost_per_unit: 100,
        category: 'Legumes',
        is_active: true,
        nb_items_using: 0,
        is_low: false,
      },
    ];
    const csv = reportToCsv(buildStockReport(evil, 'simple', 'XAF', LABELS));
    // The dangerous cell is quoted AND prefixed with a single quote so Excel/Sheets
    // treat it as text, not a formula.
    expect(csv).toContain('"\'=HYPERLINK');
    expect(csv).not.toContain(',=HYPERLINK');
  });

  it('quantites decimales: "3.50" par defaut (CSV), format de la langue pour l ecran et le PDF', () => {
    const dec = [{ ...rows[0], current_stock: 3.5, min_stock_alert: 1.25 }];
    const stockCells = (locale?: string) =>
      buildStockReport(dec, 'simple', 'XAF', LABELS, locale).rows[0].slice(2, 4);
    expect(stockCells()).toEqual(['3.50', '1.25']);
    expect(stockCells('fr-FR')).toEqual(['3,50', '1,25']);
    expect(stockCells('en-US')).toEqual(['3.50', '1.25']);
  });

  it('quantites entieres: milliers a la langue pour le PDF, brutes sans locale', () => {
    const big = [{ ...rows[0], current_stock: 1500, min_stock_alert: 12 }];
    const cells = (locale?: string) =>
      buildStockReport(big, 'simple', 'XAF', LABELS, locale).rows[0].slice(2, 4);
    const norm = (a: string[]) => a.map((x) => x.replace(/\s/g, ' '));
    expect(cells()).toEqual(['1500', '12']);
    expect(norm(cells('fr-FR'))).toEqual(['1 500', '12']);
    expect(cells('en-US')).toEqual(['1,500', '12']);
  });
});
