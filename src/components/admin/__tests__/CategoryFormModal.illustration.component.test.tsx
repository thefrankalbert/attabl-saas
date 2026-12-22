// @vitest-environment happy-dom
import React, { useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { CategoryFormModal } from '@/components/admin/categories/CategoryFormModal';
import { illustrationIconValue } from '@/components/tenant/client/category-illustration';

vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
vi.mock('@/hooks/useSegmentTerms', () => ({ useSegmentTerms: () => ({}) }));
vi.mock('@/components/shared/pending-image-upload', () => ({
  usePendingPhotoGuard: () => () => false,
}));
vi.mock('@/components/shared/ImageUpload', () => ({ default: () => null }));
vi.mock('@/components/admin/CategoryIconPicker', () => ({ CategoryIconPicker: () => null }));
vi.mock('@/components/admin/categories/IllustrationPicker', () => ({
  IllustrationPicker: () => null,
}));
vi.mock('@/components/admin/AdminModal', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

function Harness({
  initialIcon,
  initialImage,
  open = true,
}: {
  initialIcon: string | null;
  initialImage: string | null;
  open?: boolean;
}) {
  const [iconName, setIconName] = useState<string | null>(initialIcon);
  const [imageUrl, setImageUrl] = useState<string | null>(initialImage);
  return (
    <>
      <output data-testid="state">{JSON.stringify({ iconName, imageUrl })}</output>
      <CategoryFormModal
        isOpen={open}
        onClose={vi.fn()}
        editingCategory={null}
        categories={[]}
        menus={[]}
        saving={false}
        name="Entrees"
        setName={vi.fn()}
        nameEn=""
        setNameEn={vi.fn()}
        displayOrder={1}
        setDisplayOrder={vi.fn()}
        preparationZone="kitchen"
        setPreparationZone={vi.fn()}
        isFeaturedOnHome={false}
        setIsFeaturedOnHome={vi.fn()}
        menuId=""
        setMenuId={vi.fn()}
        isActive
        setIsActive={vi.fn()}
        iconName={iconName}
        setIconName={setIconName}
        imageUrl={imageUrl}
        setImageUrl={setImageUrl}
        onSubmit={vi.fn()}
      />
    </>
  );
}

const state = () => JSON.parse(screen.getByTestId('state').textContent ?? '{}');

describe('CategoryFormModal: bascule de l illustration', () => {
  afterEach(cleanup);

  it('rend la photo et l icone quand on active puis desactive l illustration', () => {
    render(<Harness initialIcon="salad" initialImage="https://x/photo.jpg" />);
    const toggle = screen.getByRole('switch', { name: 'illustrationLibrary' });

    fireEvent.click(toggle);
    expect(state().imageUrl).toBeNull();
    expect(state().iconName).not.toBe('salad');

    fireEvent.click(toggle);
    expect(state()).toEqual({ iconName: 'salad', imageUrl: 'https://x/photo.jpg' });
  });

  it('temoin negatif : sans photo de depart, la desactivation ne fabrique pas de photo', () => {
    render(<Harness initialIcon={null} initialImage={null} />);
    const toggle = screen.getByRole('switch', { name: 'illustrationLibrary' });
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    expect(state().imageUrl).toBeNull();
    expect(state().iconName).toBeNull();
  });

  it('remet la reserve a zero a la fermeture : rien ne fuit vers la categorie suivante', () => {
    const { rerender } = render(<Harness initialIcon="salad" initialImage="https://x/a.jpg" />);
    const toggle = screen.getByRole('switch', { name: 'illustrationLibrary' });
    fireEvent.click(toggle);
    rerender(<Harness initialIcon="salad" initialImage="https://x/a.jpg" open={false} />);
    rerender(<Harness initialIcon="salad" initialImage="https://x/a.jpg" open />);
    fireEvent.click(screen.getByRole('switch', { name: 'illustrationLibrary' }));
    expect(state()).toEqual({ iconName: null, imageUrl: null });
  });

  it('categorie deja en illustration a l ouverture : la couper ne fabrique ni photo ni icone', () => {
    render(<Harness initialIcon={illustrationIconValue('rice')} initialImage={null} />);
    fireEvent.click(screen.getByRole('switch', { name: 'illustrationLibrary' }));
    expect(state()).toEqual({ iconName: null, imageUrl: null });
  });
});
