/**
 * Defaut 19 (Le Restaurant, 18/12) : un seul fichier Excel remplit plusieurs
 * cartes grace a la colonne "Carte". Les noms ne designent que les cartes du
 * restaurant connecte ; un nom inconnu ecarte la ligne, sans rien importer
 * ailleurs.
 */
import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createExcelImportService } from '../excel-import.service';
import type { ParsedRow } from '../excel-import/types';

function db(menus: { id: string; name: string }[]) {
  const eq = vi.fn(async () => ({ data: menus, error: null }));
  const select = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ select }));
  return { client: { from } as unknown as SupabaseClient, from, eq };
}

const ligne = (rowNumber: number, menu: string | null): ParsedRow => ({
  rowNumber,
  category: 'Plats',
  categoryEn: null,
  name: `Plat ${rowNumber}`,
  nameEn: null,
  description: null,
  descriptionEn: null,
  price: 1000,
  isAvailable: null,
  isFeatured: null,
  menu,
});

describe('splitByMenu', () => {
  it('repartit par nom (casse ignoree), vide = carte choisie, filtre le restaurant', async () => {
    const { client, from, eq } = db([
      { id: 'm-bar', name: 'Bar' },
      { id: 'm-pdj', name: 'Petit-déjeuner' },
    ]);
    const { groups, errors } = await createExcelImportService(client).splitByMenu('t1', 'm-def', [
      ligne(2, null),
      ligne(3, 'bar'),
      ligne(4, ' Petit-déjeuner '),
    ]);
    expect(from).toHaveBeenCalledWith('menus');
    expect(eq).toHaveBeenCalledWith('tenant_id', 't1');
    expect(errors).toEqual([]);
    expect([...groups.entries()].map(([k, v]) => [k, v.map((r) => r.rowNumber)])).toEqual([
      ['m-def', [2]],
      ['m-bar', [3]],
      ['m-pdj', [4]],
    ]);
  });

  it('carte inconnue (ou d un autre restaurant) : ligne ecartee avec son numero', async () => {
    const { client } = db([{ id: 'm-bar', name: 'Bar' }]);
    const { groups, errors } = await createExcelImportService(client).splitByMenu('t1', 'm-def', [
      ligne(5, 'Terrasse'),
    ]);
    expect(groups.size).toBe(0);
    expect(errors).toHaveLength(1);
    expect(errors[0].row).toBe(5);
    expect(errors[0].message).toContain('"Terrasse"');
  });

  it('aucune colonne Carte (temoin) : pas de lecture des cartes', async () => {
    const { client, from } = db([]);
    const { groups } = await createExcelImportService(client).splitByMenu('t1', 'm-def', [
      ligne(2, null),
    ]);
    expect(from).not.toHaveBeenCalled();
    expect(groups.get('m-def')).toHaveLength(1);
  });
});
