// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import type { MenuItem } from '@/types/admin.types';
import { ItemFormModal } from '../ItemFormModal';

// Defaut 15 (Le Restaurant, 18/12): une photo choisie ouvre le recadrage. Cliquer
// "Mettre a jour" sans "Appliquer" affichait "Article mis a jour" et perdait la
// photo, car elle n'est envoyee qu'au clic sur "Appliquer". L'enregistrement doit
// etre bloque avec un message tant que le recadrage n'est pas applique.

const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));
vi.mock('react-easy-crop', () => ({ default: () => null }));

afterEach(() => {
  cleanup();
  toast.mockReset();
});

const noop = () => {};

function renderModal(onSubmit: () => void) {
  return render(
    <NextIntlClientProvider locale="fr-FR" messages={messages}>
      <ItemFormModal
        isOpen
        onClose={noop}
        editingItem={{ id: 'i1', name: 'Brochettes' } as MenuItem}
        categories={[]}
        secondaryCurrencies={[]}
        saving={false}
        onSubmit={onSubmit}
        state={{
          name: 'Brochettes',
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
          formStep: 3,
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
          setFormStep: noop,
        }}
      />
    </NextIntlClientProvider>,
  );
}

function choosePhoto() {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error('champ photo introuvable');
  const file = new File(['x'], 'brochettes.jpg', { type: 'image/jpeg' });
  fireEvent.change(input, { target: { files: [file] } });
}

describe('Modifier l article: recadrage non applique (defaut 15)', () => {
  it('bloque "Mettre a jour" avec un message tant que le recadrage est ouvert', async () => {
    const onSubmit = vi.fn();
    renderModal(onSubmit);
    choosePhoto();
    await screen.findByRole('button', { name: /Appliquer/ });

    fireEvent.click(screen.getByRole('button', { name: messages.items.update }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: messages.common.photoCropPending, variant: 'destructive' }),
    );
  });

  it('temoin: sans photo en attente, "Mettre a jour" enregistre', () => {
    const onSubmit = vi.fn();
    renderModal(onSubmit);

    fireEvent.click(screen.getByRole('button', { name: messages.items.update }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(toast).not.toHaveBeenCalled();
  });
});
