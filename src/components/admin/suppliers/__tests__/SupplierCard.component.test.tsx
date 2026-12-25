// @vitest-environment happy-dom
import React, { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import SupplierCard from '../SupplierCard';
import type { Supplier } from '@/types/supplier.types';

// Les cartes remplacent le tableau jusqu'a xl: sans la suppression ici, elle
// devenait impossible sur tablette et petit ordinateur.

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

const supplier = { id: 's1', name: 'Grossiste', address: 'Zone 4', is_active: true } as Supplier;

function Harness({ onDelete }: { onDelete: (id: string) => void }) {
  const [confirm, setConfirm] = useState<string | null>(null);
  return (
    <SupplierCard
      supplier={supplier}
      openEdit={vi.fn()}
      onToggleActive={vi.fn()}
      canEdit
      confirmingDelete={confirm === supplier.id}
      setDeleteConfirm={setConfirm}
      onDelete={onDelete}
    />
  );
}

describe('SupplierCard', () => {
  it('montre l adresse', () => {
    render(<Harness onDelete={vi.fn()} />);
    expect(screen.getByText('Zone 4')).toBeInTheDocument();
  });

  it('supprime seulement apres confirmation', () => {
    const onDelete = vi.fn();
    render(<Harness onDelete={onDelete} />);
    fireEvent.click(screen.getByRole('button', { name: 'delete' }));
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'confirmAction' }));
    expect(onDelete).toHaveBeenCalledWith('s1');
  });
});
