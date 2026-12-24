// @vitest-environment happy-dom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClientProvider, dehydrate, hydrate } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import { makeQueryClient } from '@/components/providers/QueryProvider';
import RecipesClient from '../RecipesClient';

// D190: a la deuxieme visite la page lit le cache de l'appareil, ecrit en JSON.
// Les identifiants des plats avec fiche doivent survivre a cet aller-retour.

const getRecipesOverview = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useParams: () => ({ site: 'resto' }) }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));
vi.mock('@/services/inventory.service', () => ({
  createInventoryService: () => ({ getRecipesOverview }),
}));
vi.mock('@/hooks/queries', () => ({
  useIngredients: () => ({ data: [], isError: false, refetch: vi.fn() }),
}));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ can: () => true }) }));
vi.mock('@/app/actions/inventory', () => ({ actionSetRecipe: vi.fn() }));
vi.mock('@/components/features/inventory/RecipeImportExcel', () => ({ default: () => null }));

const visite = (client: ReturnType<typeof makeQueryClient>) =>
  render(
    <NextIntlClientProvider locale="fr-FR" messages={messages}>
      <QueryClientProvider client={client}>
        <RecipesClient tenantId="t1" />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );

afterEach(cleanup);

describe('RecipesClient - cache de l appareil', () => {
  it('garde le compte des fiches a la deuxieme visite, sans relire la base', async () => {
    const plat = (id: string) => ({ id, name: `Plat ${id}`, price: 1000, category_id: 'c1' });
    getRecipesOverview.mockResolvedValue({
      menuItems: [plat('a'), plat('b'), plat('c')],
      recipeItemIds: new Set(['a', 'b']),
    });

    const premier = makeQueryClient();
    visite(premier);
    expect(await screen.findByText(/2 sur 3/)).toBeTruthy();
    const surDisque = JSON.stringify(dehydrate(premier));
    cleanup();

    const second = makeQueryClient();
    hydrate(second, JSON.parse(surDisque));
    visite(second);
    expect(await screen.findByText(/2 sur 3/)).toBeTruthy();
    expect(getRecipesOverview).toHaveBeenCalledTimes(1);
  });
});
