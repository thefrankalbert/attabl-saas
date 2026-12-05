import type { IconSvgElement } from '@hugeicons/react';
import { Alert02Icon, CancelCircleIcon, Tick02Icon } from '@hugeicons/core-free-icons';
import type { Ingredient } from '@/types/inventory.types';
import type { BadgeTone } from '@/components/admin/shared/StatusBadge';
import { getStockLevel } from '@/lib/inventory/stock-level';

export function getStockBadge(
  ing: Ingredient,
  t: (key: string) => string,
): { label: string; tone: BadgeTone; icon: IconSvgElement } {
  const level = getStockLevel(ing);
  if (level === 'out')
    return { label: t('outOfStock'), tone: 'destructive', icon: CancelCircleIcon };
  if (level === 'low') return { label: t('lowStock'), tone: 'warning', icon: Alert02Icon };
  return { label: t('stockOk'), tone: 'success', icon: Tick02Icon };
}
