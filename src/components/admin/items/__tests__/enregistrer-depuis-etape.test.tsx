// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';
import type { MenuItem } from '@/types/admin.types';

// Defaut 16, sur le VRAI hook (contre-revue de #729) : en modification,
// "Mettre a jour" a l'etape 1 ou 2 doit enregistrer. Le hook n'enregistrait
// qu'a l'etape 3, sans message.

const { update, create } = vi.hoisted(() => ({
  update: vi.fn(async () => ({ success: true })),
  create: vi.fn(async () => ({ success: true })),
}));
vi.mock('@/app/actions/menu-items', () => ({
  actionUpdateMenuItem: update,
  actionCreateMenuItem: create,
}));
vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

import { useItemForm } from '../useItemForm';

afterEach(() => {
  cleanup();
  update.mockClear();
  create.mockClear();
});

const item = {
  id: 'i1',
  name: 'Brochettes',
  price: 2500,
  category_id: 'c1',
  is_available: true,
  is_featured: false,
} as unknown as MenuItem;

function hook() {
  return renderHook(() =>
    useItemForm({ tenantId: 't1', secondaryCurrencies: [], onSaved: vi.fn() }),
  ).result;
}

describe('enregistrer un article depuis une etape', () => {
  it('modification, etape 1 : enregistre', async () => {
    const r = hook();
    act(() => r.current.openEditModal(item));
    expect(r.current.formStep).toBe(1);
    await act(async () => r.current.handleSubmit());
    expect(update).toHaveBeenCalledWith('t1', 'i1', expect.objectContaining({ price: 2500 }));
  });

  it('creation, etape 1 (temoin) : rien n est cree avant la derniere etape', async () => {
    const r = hook();
    act(() => {
      r.current.setName('Riz gras');
      r.current.setCategoryId('c1');
    });
    await act(async () => r.current.handleSubmit());
    expect(create).not.toHaveBeenCalled();
  });
});
