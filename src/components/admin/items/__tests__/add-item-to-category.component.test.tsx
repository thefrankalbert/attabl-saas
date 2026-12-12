// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { renderHook, act } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import { SegmentFamilyProvider } from '@/contexts/SegmentFamilyContext';
import type { Category } from '@/types/admin.types';
import { AddItemToCategoryButton } from '../AddItemToCategoryButton';
import { useAddItemToCategory } from '../useAddItemToCategory';
import { useItemForm } from '../useItemForm';

// Ajout d'un article depuis une categorie: le "+" ouvre le vrai formulaire avec la
// categorie deja choisie; openNewModal ignore l'evenement d'un clic ordinaire.

const { perms } = vi.hoisted(() => ({ perms: { allowed: true } }));
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ can: () => perms.allowed }),
}));
vi.mock('@/app/actions/menu-items', () => ({
  actionCreateMenuItem: vi.fn(),
  actionUpdateMenuItem: vi.fn(),
}));
vi.mock('@/lib/revalidate', () => ({ revalidateMenuCache: vi.fn() }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

const categories = [
  { id: 'c1', name: 'Entrees' },
  { id: 'c2', name: 'Boissons' },
] as Category[];

function Harness() {
  const add = useAddItemToCategory({
    tenantId: 't1',
    tenantSlug: 'demo',
    categories,
    onSaved: vi.fn(),
  });
  return (
    <>
      <AddItemToCategoryButton categoryName="Boissons" onClick={() => add.openFor('c2')} />
      {add.modal}
    </>
  );
}

const wrap = (ui: React.ReactNode) => (
  <NextIntlClientProvider locale="fr-FR" messages={messages}>
    <SegmentFamilyProvider establishmentType="restaurant">{ui}</SegmentFamilyProvider>
  </NextIntlClientProvider>
);

afterEach(() => {
  cleanup();
  perms.allowed = true;
});

describe('Ajouter un article depuis une categorie', () => {
  it('le bouton + ouvre le formulaire complet avec la categorie choisie', () => {
    render(wrap(<Harness />));
    const button = screen.getByRole('button', { name: 'Ajouter un article dans Boissons' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(button);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Nouvel article' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /cat/i })).toHaveTextContent('Boissons');
  });

  it("sans les droits d'edition et de prix, aucun bouton", () => {
    perms.allowed = false;
    render(wrap(<Harness />));
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('useItemForm.openNewModal', () => {
  const setup = () =>
    renderHook(() => useItemForm({ tenantId: 't1', secondaryCurrencies: [], onSaved: vi.fn() }), {
      wrapper: ({ children }) => (
        <NextIntlClientProvider locale="fr-FR" messages={messages}>
          {children}
        </NextIntlClientProvider>
      ),
    });

  it("ignore l'evenement d'un clic (onClick={openNewModal})", () => {
    const { result } = setup();
    act(() => result.current.openNewModal({ type: 'click' }));
    expect(result.current.showModal).toBe(true);
    expect(result.current.categoryId).toBe('');
  });

  it('accepte une categorie initiale sous forme de chaine', () => {
    const { result } = setup();
    act(() => result.current.openNewModal('c2'));
    expect(result.current.categoryId).toBe('c2');
  });
});
