// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import type { StockStatus } from '@/types/inventory.types';

const pdf = vi.hoisted(() => ({ build: vi.fn(), save: vi.fn() }));
vi.mock('@/lib/pdf/table-pdf', () => ({ buildTablePdf: pdf.build }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn() } }));

import { StockReportClient } from '../StockReportClient';

const stock = [
  {
    name: 'Crème fraîche',
    unit: 'L',
    category: 'Laitier',
    current_stock: 12,
    min_stock_alert: 5,
    cost_per_unit: 1000,
    is_low: false,
  },
] as unknown as StockStatus[];

function renderClient() {
  render(
    <NextIntlClientProvider locale="fr-FR" messages={messages}>
      <StockReportClient
        tenant={{ name: 'Chez Mariam' }}
        stock={stock}
        currency="XOF"
        generatedAt="12/12/2026"
      />
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('StockReportClient: cartes telephone', () => {
  it('carte du total: le libelle en titre et la seule ligne Valeur', () => {
    renderClient();
    const card = screen.getByTestId('report-cards').lastElementChild as HTMLElement;
    expect(card.querySelector('p')?.textContent).toBe(messages.reports.total);
    expect([...card.querySelectorAll('dt')].map((dt) => dt.textContent)).toEqual([
      messages.reports.colValue,
    ]);
    expect(card.querySelector('dd')?.textContent?.replace(/\s/g, '')).toContain('12000');
  });
});

describe('StockReportClient: export', () => {
  it('PDF principal: le tableau affiche part tel quel en PDF, restaurant et sens choisi compris', async () => {
    pdf.build.mockResolvedValue({ save: pdf.save });
    renderClient();
    const pdfButton = screen.getByRole('button', { name: /\(PDF\)/ });
    expect(pdfButton.className).toContain('bg-accent ');
    fireEvent.click(pdfButton);
    await waitFor(() => expect(pdf.save).toHaveBeenCalledTimes(1));
    const input = pdf.build.mock.calls[0][0];
    expect(input.restaurantName).toBe('Chez Mariam');
    expect(input.orientation).toBe('portrait');
    expect(input.columns.map((c: { label: string }) => c.label)).toEqual([
      'Article',
      'Catégorie',
      'Unité',
      'Stock',
      "Seuil d'alerte",
      'Coût unitaire',
      'Valeur',
      'Statut',
    ]);
    expect(input.rows).toHaveLength(1);
    expect(input.rows[0][0]).toBe('Crème fraîche');
    expect(input.totals).toBeDefined();
    expect(pdf.save.mock.calls[0][0]).toMatch(/^stock-detailed-\d{8}\.pdf$/);
  });

  it('gras "Bas" limite a la colonne Statut (une categorie nommee "Bas" reste normale)', async () => {
    pdf.build.mockResolvedValue({ save: pdf.save });
    renderClient();
    fireEvent.click(screen.getByRole('button', { name: /\(PDF\)/ }));
    await waitFor(() => expect(pdf.save).toHaveBeenCalledTimes(1));
    const { emphasize } = pdf.build.mock.calls[0][0];
    expect(emphasize(7, 'Bas')).toBe(true); // colonne Statut
    expect(emphasize(1, 'Bas')).toBe(false); // colonne Categorie
    expect(emphasize(7, 'OK')).toBe(false);
  });

  it('CSV inchange: fichier stock-<modele>.csv, aucun PDF construit (temoin)', () => {
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const anchors: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      anchors.push(this.download);
    });
    renderClient();
    fireEvent.click(screen.getByRole('button', { name: /\(CSV\)/ }));
    expect(anchors).toEqual(['stock-detailed.csv']);
    expect(pdf.build).not.toHaveBeenCalled();
  });
});
