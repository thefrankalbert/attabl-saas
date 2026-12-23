// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, act, cleanup, fireEvent } from '@testing-library/react';

// Defaut 19 du 18/12 : apres un import, le meme fichier ne doit pas pouvoir
// repartir une seconde fois, et un import sans souci ferme la fenetre.

const toast = vi.fn();
vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));
vi.mock('@/hooks/useItemTermParams', () => ({ useItemTermParams: () => ({}) }));

import MenuImportExcel from '../MenuImportExcel';
import type { Menu } from '@/types/admin.types';

afterEach(() => {
  cleanup();
  toast.mockClear();
  vi.unstubAllGlobals();
});

const menus = [{ id: 'm1', name: 'Carte' }] as unknown as Menu[];

async function importer(body: object) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })),
  );
  const onImportComplete = vi.fn();
  const onCancel = vi.fn();
  const { container } = render(
    <MenuImportExcel menus={menus} onImportComplete={onImportComplete} onCancel={onCancel} />,
  );
  fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
    target: { files: [new File(['x'], 'carte.xlsx')] },
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'importExcel' }));
  });
  return { onImportComplete, onCancel };
}

const base = { categoriesCreated: 1, itemsCreated: 3, itemsUpdated: 0, errors: [] };

describe('fin d un import Excel de carte', () => {
  it('import complet : la fenetre se ferme', async () => {
    const { onImportComplete, onCancel } = await importer({ ...base, itemsSkipped: 0 });
    expect(onImportComplete).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('import partiel : la fenetre reste pour lire les erreurs, sans pouvoir renvoyer le fichier', async () => {
    const { onImportComplete, onCancel } = await importer({
      ...base,
      itemsSkipped: 1,
      errors: [{ row: 4, message: 'prix manquant' }],
    });
    expect(onImportComplete).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'importExcel' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'chooseFile' })).toBeEnabled();
    expect(screen.getByText('rowError')).toBeInTheDocument();
  });

  it('erreurs sans ligne ecartee : pas d annonce de succes, fenetre ouverte', async () => {
    const { onCancel } = await importer({
      ...base,
      itemsSkipped: 0,
      errors: [{ row: 7, message: 'categorie inconnue' }],
    });
    expect(onCancel).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith({ title: 'importPartial' });
    expect(toast).not.toHaveBeenCalledWith({ title: 'importSuccess' });
  });

  it('import complet (temoin) : annonce de succes', async () => {
    await importer({ ...base, itemsSkipped: 0 });
    expect(toast).toHaveBeenCalledWith({ title: 'importSuccess' });
  });
});
