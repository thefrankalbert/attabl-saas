import { describe, it, expect } from 'vitest';
import { parseMySales } from '../useMySales';

describe('parseMySales', () => {
  it('une ligne commandes et deux moyens, dont un net negatif (remboursement saisi)', () => {
    expect(
      parseMySales([
        { nature: 'commandes', moyen: null, nombre: '4', montant: '23000' },
        { nature: 'encaisse', moyen: 'cash', nombre: 3, montant: 15000 },
        { nature: 'encaisse', moyen: 'momo', nombre: '1', montant: '-2000' },
      ]),
    ).toEqual({
      orders: { count: 4, amount: 23000 },
      collected: [
        { method: 'cash', count: 3, amount: 15000 },
        { method: 'momo', count: 1, amount: -2000 },
      ],
      collectedTotal: 13000,
    });
  });

  it('entree vide, null ou non tableau : des zeros, sans exception', () => {
    const zeros = { orders: { count: 0, amount: 0 }, collected: [], collectedTotal: 0 };
    expect(parseMySales([])).toEqual(zeros);
    expect(parseMySales(null)).toEqual(zeros);
    expect(parseMySales({})).toEqual(zeros);
  });

  it('sans ligne commandes, le compte des commandes est a zero mais l encaisse reste lu (temoin)', () => {
    const r = parseMySales([{ nature: 'encaisse', moyen: 'cash', nombre: 2, montant: 9000 }]);
    expect(r.orders).toEqual({ count: 0, amount: 0 });
    expect(r.collectedTotal).toBe(9000);
  });

  it('un moyen absent devient une chaine vide et un montant illisible vaut 0', () => {
    const r = parseMySales([{ nature: 'encaisse', moyen: null, nombre: 'x', montant: 'y' }]);
    expect(r.collected).toEqual([{ method: '', count: 0, amount: 0 }]);
  });
});
