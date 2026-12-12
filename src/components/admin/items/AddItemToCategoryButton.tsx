'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import { PlusSignIcon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { usePermissions } from '@/hooks/usePermissions';
import { useSegmentTerms } from '@/hooks/useSegmentTerms';
import { MENU_WITH_PRICE } from '@/lib/admin-roles';

interface Props {
  categoryName: string;
  onClick: () => void;
}

/**
 * Bouton "+" d'une categorie. Creer un article fixe aussi son prix : sans
 * `menu.edit` ET `menu.price`, pas de bouton (le serveur refuserait).
 */
export function AddItemToCategoryButton({ categoryName, onClick }: Props) {
  const t = useTranslations('items');
  const terms = useSegmentTerms();
  const canAdd = usePermissions().can(MENU_WITH_PRICE);
  if (!canAdd) return null;
  const label = t('addInCategory', { addItem: terms.addItem, name: categoryName });
  return (
    <Button variant="ghost" size="icon" onClick={onClick} aria-label={label} title={label}>
      <HugeiconsIcon icon={PlusSignIcon} size={16} strokeWidth={1.5} />
    </Button>
  );
}
