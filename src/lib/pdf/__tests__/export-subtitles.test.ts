import { describe, expect, it } from 'vitest';
import { createTranslator } from 'next-intl';
import fr from '@/messages/fr-FR.json';
import en from '@/messages/en-US.json';

// Sous-titres des PDF: cles reelles + pluriel ICU, rendus comme dans l'application.
describe('sous-titres des exports PDF', () => {
  const cases = [
    ['fr-FR', fr, 'commandes', 'lignes', 'ligne', 'Généré le', 'généré le'],
    ['en-US', en, 'orders', 'rows', 'row', 'Generated on', 'generated on'],
  ] as const;
  for (const [locale, messages, orders, rows, row, gen, genLower] of cases) {
    it(`${locale}: sous-titre complet (nombre, pluriel, date)`, () => {
      const admin = createTranslator({ locale, messages, namespace: 'admin' });
      const bill = createTranslator({ locale, messages, namespace: 'billingExport' });
      expect(admin('ordersPdfMeta', { count: 25, date: '12/12/2026 11:40' })).toBe(
        `25 ${orders} - ${genLower} 12/12/2026 11:40`,
      );
      expect(admin('ordersPdfMeta', { count: 1, date: 'd' })).toContain(
        `1 ${orders.replace(/s$/, '')}`,
      );
      expect(bill('generatedOn', { date: '12/12/2026 11:40' })).toBe(`${gen} 12/12/2026 11:40`);
      expect(bill('count', { count: 25 })).toBe(`25 ${rows}`);
      expect(bill('count', { count: 1 })).toBe(`1 ${row}`);
    });
  }
});
