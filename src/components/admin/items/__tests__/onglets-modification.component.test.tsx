// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import type { MenuItem } from '@/types/admin.types';
import { ItemFormModal, type FormStep } from '../ItemFormModal';

// Defaut 16 (Le Restaurant, 18/12): changer la photo d'un article obligeait a
// repasser Informations, Prix, Photo. En modification, chaque onglet s'ouvre
// directement et "Mettre a jour" est la a chaque etape. Une creation garde le
// parcours guide.

const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));
vi.mock('react-easy-crop', () => ({ default: () => null }));

afterEach(() => {
  cleanup();
  toast.mockReset();
});

const noop = () => {};

function renderModal(opts: { editing: boolean; name?: string; onSubmit?: () => void }) {
  const setFormStep = vi.fn();
  const onSubmit = opts.onSubmit ?? vi.fn();
  render(
    <NextIntlClientProvider locale="fr-FR" messages={messages}>
      <ItemFormModal
        isOpen
        onClose={noop}
        editingItem={opts.editing ? ({ id: 'i1', name: 'Brochettes' } as MenuItem) : null}
        categories={[]}
        secondaryCurrencies={[]}
        saving={false}
        onSubmit={onSubmit}
        state={{
          name: opts.name ?? 'Brochettes',
          nameEn: '',
          description: '',
          descriptionEn: '',
          price: 2500,
          categoryId: 'c1',
          imageUrl: '',
          galleryImages: [],
          isAvailable: true,
          isFeatured: false,
          allergens: [],
          calories: '',
          prices: {},
          formStep: 1,
        }}
        setters={{
          setName: noop,
          setNameEn: noop,
          setDescription: noop,
          setDescriptionEn: noop,
          setPrice: noop,
          setCategoryId: noop,
          setImageUrl: noop,
          setGalleryImages: noop,
          setIsAvailable: noop,
          setIsFeatured: noop,
          setAllergens: noop,
          setCalories: noop,
          setPrices: noop,
          setFormStep,
        }}
      />
    </NextIntlClientProvider>,
  );
  return { setFormStep, onSubmit };
}

const ongletPhoto = () => screen.getByRole('button', { name: /Photo/ });
const etapeDemandee = (spy: ReturnType<typeof vi.fn>): FormStep | undefined => {
  const updater = spy.mock.calls.at(-1)?.[0] as ((p: FormStep) => FormStep) | undefined;
  return updater?.(1);
};

describe('onglets de la fiche article', () => {
  it('modification : l onglet Photo s ouvre directement depuis l etape 1', () => {
    const { setFormStep } = renderModal({ editing: true });
    fireEvent.click(ongletPhoto());
    expect(etapeDemandee(setFormStep)).toBe(3);
  });

  it('modification : "Mettre a jour" est la des l etape 1', () => {
    const { onSubmit } = renderModal({ editing: true });
    fireEvent.click(screen.getByRole('button', { name: 'Mettre à jour' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('modification avec un nom vide : ni saut, ni enregistrement', () => {
    const { setFormStep, onSubmit } = renderModal({ editing: true, name: ' ' });
    fireEvent.click(ongletPhoto());
    fireEvent.click(screen.getByRole('button', { name: 'Mettre à jour' }));
    expect(setFormStep).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalled();
  });

  it('creation (temoin) : pas de saut en avant, pas de bouton Creer a l etape 1', () => {
    const { setFormStep } = renderModal({ editing: false });
    fireEvent.click(ongletPhoto());
    expect(setFormStep).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Créer' })).not.toBeInTheDocument();
  });
});
