// @vitest-environment happy-dom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import { makeQueryClient } from '@/components/providers/QueryProvider';
import RecipesClient from '../RecipesClient';

// Taper 0,05 touche par touche enregistrait 5 : le champ se vidait sur le "0".

const getRecipesForItem = vi.hoisted(() => vi.fn());
const actionSetRecipe = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useParams: () => ({ site: 'resto' }) }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));
vi.mock('@/services/inventory.service', () => ({
  createInventoryService: () => ({
    getRecipesOverview: async () => ({
      menuItems: [{ id: 'a', name: 'Plat a', price: 1000, category_id: 'c1' }],
      recipeItemIds: new Set(['a']),
    }),
    getRecipesForItem,
  }),
}));
vi.mock('@/services/recipe-scopes.service', () => ({
  createRecipeScopesService: () => ({
    getRecipeScopesForItem: async () => ({ sizes: [], supplements: [] }),
  }),
}));
vi.mock('@/hooks/queries', () => ({
  useIngredients: () => ({ data: [], isError: false, refetch: vi.fn() }),
}));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ can: () => true }) }));
vi.mock('@/app/actions/inventory', () => ({ actionSetRecipe }));
vi.mock('@/components/features/inventory/RecipeImportExcel', () => ({ default: () => null }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

async function ouvrirFiche(quantite: number) {
  getRecipesForItem.mockResolvedValue([
    { ingredient_id: 'i1', ingredient: { name: 'Riz', unit: 'kg' }, quantity_needed: quantite },
  ]);
  actionSetRecipe.mockResolvedValue({ success: true });
  const user = userEvent.setup();
  render(
    <NextIntlClientProvider locale="fr-FR" messages={messages}>
      <QueryClientProvider client={makeQueryClient()}>
        <RecipesClient tenantId="t1" />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  await user.click(await screen.findByText('Plat a'));
  const champ = await screen.findByRole<HTMLInputElement>('spinbutton');
  const enregistrer = () => user.click(screen.getByRole('button', { name: /Enregistrer/ }));
  return { user, champ, enregistrer };
}

describe('RecipesClient - quantite tapee au clavier', () => {
  it.each(['0.05', '0.005', '0.15', '1.05'])(
    'garde %s a l ecran et l enregistre',
    async (texte) => {
      const { user, champ, enregistrer } = await ouvrirFiche(1);
      await user.clear(champ);
      await user.type(champ, texte);
      expect(champ.value).toBe(texte);
      await enregistrer();
      await waitFor(() => expect(actionSetRecipe).toHaveBeenCalled());
      expect(actionSetRecipe.mock.calls[0][2][0].quantity_needed).toBe(Number(texte));
    },
  );

  it.each(['', '0'])('n enregistre pas une ligne a "%s"', async (texte) => {
    const { user, champ, enregistrer } = await ouvrirFiche(1);
    await user.clear(champ);
    if (texte) await user.type(champ, texte);
    await enregistrer();
    expect(actionSetRecipe).not.toHaveBeenCalled();
  });

  it('taper 0.0 puis effacer laisse le champ vide, sans ligne enregistree', async () => {
    const { user, champ, enregistrer } = await ouvrirFiche(1);
    await user.clear(champ);
    await user.type(champ, '0.0');
    expect(champ.value).toBe('0.0');
    await user.type(champ, '{Backspace>3}');
    expect(champ.value).toBe('');
    await enregistrer();
    expect(actionSetRecipe).not.toHaveBeenCalled();
  });

  it('modifie une fiche enregistree de 0.05 vers 0.02', async () => {
    const { user, champ, enregistrer } = await ouvrirFiche(0.05);
    expect(champ.value).toBe('0.05');
    await user.clear(champ);
    await user.type(champ, '0.02');
    await enregistrer();
    await waitFor(() => expect(actionSetRecipe).toHaveBeenCalled());
    expect(actionSetRecipe.mock.calls[0][2][0].quantity_needed).toBe(0.02);
  });
});
