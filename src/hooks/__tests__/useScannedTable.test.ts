// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import {
  readScannedTable,
  readScannedTableToken,
  saveScannedTable,
  clearScannedTable,
  useScannedTable,
} from '../useScannedTable';
import { SCANNED_TABLE_TTL_MS } from '@/lib/qr/table-param';

// The cart reads `attabl_<slug>_table` when the order is placed: this key is
// what attaches an order to its table.
describe('useScannedTable', () => {
  beforeEach(() => localStorage.clear());

  it('persists the table carried by the scanned url and returns it', () => {
    const { result } = renderHook(() => useScannedTable('resto', 'TER-1'));
    expect(readScannedTable('resto')).toBe('TER-1');
    expect(JSON.parse(localStorage.getItem('attabl_resto_table') ?? '{}')).toMatchObject({
      table: 'TER-1',
    });
    expect(result.current).toBe('TER-1');
  });

  it('a new scan replaces a table remembered from an earlier visit', () => {
    localStorage.setItem('attabl_resto_table', 'OLD-9');
    const { result } = renderHook(() => useScannedTable('resto', 'SAL-1'));
    expect(readScannedTable('resto')).toBe('SAL-1');
    expect(result.current).toBe('SAL-1');
  });

  it('without a scanned table, returns the remembered one untouched', () => {
    localStorage.setItem('attabl_resto_table', 'OLD-9');
    const { result } = renderHook(() => useScannedTable('resto'));
    expect(result.current).toBe('OLD-9');
  });

  it('re-renders when the table is changed in the same tab (table picker)', () => {
    const { result } = renderHook(() => useScannedTable('resto', 'TER-1'));
    act(() => saveScannedTable('resto', 'TER-2'));
    expect(result.current).toBe('TER-2');
  });

  it('keys the table per tenant', () => {
    renderHook(() => useScannedTable('resto', 'TER-1'));
    expect(localStorage.getItem('attabl_other_table')).toBeNull();
  });

  it('readScannedTable reads back what saveScannedTable wrote (cart order-time read)', () => {
    expect(readScannedTable('resto')).toBeNull();
    saveScannedTable('resto', 'TER-1');
    expect(readScannedTable('resto')).toBe('TER-1');
    expect(readScannedTable('other')).toBeNull();
  });

  /**
   * Audit du 2026-11-14: la table restait memorisee sans limite. Un client
   * revenu le lendemain par un simple lien commandait pour la table de la veille.
   */
  it('oublie une table scannee il y a plus de 6 heures', () => {
    saveScannedTable('resto', 'TER-1');
    expect(readScannedTable('resto', Date.now() + SCANNED_TABLE_TTL_MS - 1000)).toBe('TER-1');
    expect(readScannedTable('resto', Date.now() + SCANNED_TABLE_TTL_MS + 1000)).toBeNull();
  });

  it('garde une table ecrite dans l ancien format (client deja assis)', () => {
    localStorage.setItem('attabl_resto_table', 'OLD-9');
    expect(readScannedTable('resto')).toBe('OLD-9');
    localStorage.setItem('attabl_resto_table', '12');
    expect(readScannedTable('resto')).toBe('12');
  });

  // D5 (audit 2026-12-03): le jeton signe du QR voyage avec la table.
  it('D5: garde le jeton du QR scanne (?k=) et le rend pour la commande', () => {
    window.history.replaceState(null, '', '/?table=TER-1&k=abcdefghijklmnopqrstuv');
    renderHook(() => useScannedTable('resto', 'TER-1'));
    expect(readScannedTableToken('resto')).toBe('abcdefghijklmnopqrstuv');
    window.history.replaceState(null, '', '/');
  });

  it('D5 temoin: une table choisie a la main n a pas de jeton', () => {
    saveScannedTable('resto', 'TER-1');
    expect(readScannedTableToken('resto')).toBeNull();
  });

  it('D5: un jeton mal forme est ignore', () => {
    saveScannedTable('resto', 'TER-1', 'court');
    expect(readScannedTableToken('resto')).toBeNull();
  });

  it('D5: la navigation vers ?table= seul (scan dans l app) garde le jeton de la meme table', () => {
    saveScannedTable('resto', 'TER-1', 'abcdefghijklmnopqrstuv');
    window.history.replaceState(null, '', '/menu?table=TER-1');
    renderHook(() => useScannedTable('resto', 'TER-1'));
    expect(readScannedTableToken('resto')).toBe('abcdefghijklmnopqrstuv');
    window.history.replaceState(null, '', '/');
  });

  it('mirrors the table in a cookie for the server-rendered home, and drops it on clear', () => {
    saveScannedTable('resto', 'LE10');
    expect(document.cookie).toContain('attabl_resto_table=LE10');
    // Witness: another restaurant has its own cookie, untouched.
    expect(document.cookie).not.toContain('attabl_autre_table');
    clearScannedTable('resto');
    expect(document.cookie).not.toContain('attabl_resto_table=LE10');
  });
});
