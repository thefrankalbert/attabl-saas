// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/react';
import { OrderReadyAlert } from '../OrderReadyAlert';
import { PermissionsProvider } from '@/contexts/PermissionsContext';
import { getEffectiveLevels } from '@/lib/permissions';
import type { Poste } from '@/types/permission.types';

// Lot 2 des roles : l'alerte "commande prete" lit `orders` et s'y abonne. Un
// poste de cuisine ne lit plus cette table : pour lui, ni requete ni abonnement.

const useOrderReadyAlert = vi.fn();
vi.mock('@/hooks/useOrderReadyAlert', () => ({
  useOrderReadyAlert: (...args: unknown[]) => useOrderReadyAlert(...args),
}));

function renderAs(poste: Poste) {
  const postes: Poste[] = [poste];
  return render(
    <PermissionsProvider postes={postes} levels={getEffectiveLevels({ postes })}>
      <OrderReadyAlert tenantId="t1" adminUserId="member-1" />
    </PermissionsProvider>,
  );
}

beforeEach(() => useOrderReadyAlert.mockClear());

describe('OrderReadyAlert - selon la lecture des commandes', () => {
  it.each(['chef', 'cook', 'production'] as const)(
    '%s : alerte inactive (aucun identifiant de membre transmis)',
    (poste) => {
      renderAs(poste);
      expect(useOrderReadyAlert).toHaveBeenCalledWith('t1', undefined);
    },
  );

  it.each(['waiter', 'cashier', 'manager', 'owner'] as const)(
    'temoin, %s : alerte active',
    (poste) => {
      renderAs(poste);
      expect(useOrderReadyAlert).toHaveBeenCalledWith('t1', 'member-1');
    },
  );
});
