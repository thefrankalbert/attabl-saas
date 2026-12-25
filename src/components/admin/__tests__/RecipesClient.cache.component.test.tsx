// @vitest-environment happy-dom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClientProvider, dehydrate, hydrate } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import { makeQueryClient } from '@/components/providers/QueryProvider';
import RecipesClient from '../RecipesClient';

// D190: a la deuxieme visite la page lit le cache de l'appareil, ecrit en JSON.
// Les identifiants des plats avec fiche doivent survivre a cet aller-retour.

const getRecipesOverview = vi.hoisted(() => vi.fn());
const getRecipesForItem = vi.hoisted(() => vi.fn());
const actionSetRecipe = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useParams: () => ({ site: 'resto' }) }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));
vi.mock('@/services/inventory.service', () => ({
  createInventoryService: () => ({ getRecipesOverview, getRecipesForItem }),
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

const plat = (id: string) => ({ id, name: `Plat ${id}`, price: 1000, category_id: 'c1' });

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

  it('ancien cache avec {}: la page s ouvre et une fiche s enregistre', async () => {
    getRecipesOverview.mockReturnValue(new Promise(() => {}));
    actionSetRecipe.mockResolvedValue({ success: true });
    getRecipesForItem.mockResolvedValue([
      { ingredient_id: 'i1', ingredient: { name: 'Riz', unit: 'kg' }, quantity_needed: 1 },
    ]);
    const client = makeQueryClient();
    client.setQueryData(['recipes-data', 't1'], {
      menuItems: [plat('a'), plat('b')],
      recipeIds: {},
    });
    visite(client);
    expect(await screen.findByText(/0 sur 2/)).toBeTruthy();

    fireEvent.click(screen.getByText('Plat a'));
    // Attendre la fiche: enregistrer avant son chargement enverrait une fiche vide.
    await screen.findByDisplayValue('1');
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer/ }));
    expect(await screen.findByText(/1 sur 2/)).toBeTruthy();
  });
});

describe('RecipesClient - ne jamais enregistrer une fiche non chargee', () => {
  const ligne = (n: number) => [
    {
      ingredient_id: `i${n}`,
      ingredient: { name: `Article ${n}`, unit: 'kg' },
      quantity_needed: n,
    },
  ];
  const bouton = () => screen.getByRole<HTMLButtonElement>('button', { name: /Enregistre/ });
  const differee = <T,>() => {
    let finir!: (v: T) => void;
    const promesse = new Promise<T>((r) => (finir = r));
    return { promesse, finir };
  };
  const ouvrir = () => {
    getRecipesOverview.mockResolvedValue({
      menuItems: [plat('a'), plat('b')],
      recipeItemIds: new Set(['a', 'b']),
    });
    actionSetRecipe.mockReset();
    visite(makeQueryClient());
    return screen.findByText('Plat a');
  };

  it('bouton inactif pendant le chargement, actif ensuite', async () => {
    const lecture = differee<unknown>();
    getRecipesForItem.mockReturnValue(lecture.promesse);
    fireEvent.click(await ouvrir());
    expect(bouton().disabled).toBe(true);
    fireEvent.click(bouton());
    expect(actionSetRecipe).not.toHaveBeenCalled();

    lecture.finir(ligne(1));
    await screen.findByDisplayValue('1');
    expect(bouton().disabled).toBe(false);
  });

  it('bouton inactif si le chargement a echoue', async () => {
    getRecipesForItem.mockRejectedValue(new Error('reseau'));
    fireEvent.click(await ouvrir());
    await waitFor(() => expect(screen.queryByText(messages.common.loading)).toBeNull());
    expect(bouton().disabled).toBe(true);
    fireEvent.click(bouton());
    expect(actionSetRecipe).not.toHaveBeenCalled();
  });

  it('changer de plat pendant un enregistrement garde la fiche du nouveau plat', async () => {
    getRecipesForItem.mockImplementation(async (id: string) => ligne(id === 'a' ? 1 : 2));
    const ecriture = differee<unknown>();
    fireEvent.click(await ouvrir());
    actionSetRecipe.mockReturnValue(ecriture.promesse);
    await screen.findByDisplayValue('1');
    fireEvent.click(bouton());
    fireEvent.click(screen.getByText('Plat b'));
    await screen.findByDisplayValue('2');

    ecriture.finir({ success: true });
    await waitFor(() => expect(bouton().disabled).toBe(false));
    expect(screen.queryByDisplayValue('1')).toBeNull();
    expect(screen.getByDisplayValue('2')).toBeTruthy();
  });

  it.each([
    ['A, B, A', ['Plat b', 'Plat a']],
    ['deux clics sur A', ['Plat a', 'Plat a']],
  ])('revenir sur le plat pendant son enregistrement relit la fiche: %s', async (_, clics) => {
    let enBase = 1;
    getRecipesForItem.mockImplementation(async (id: string) => ligne(id === 'a' ? enBase : 2));
    const ecriture = differee<unknown>();
    await ouvrir();
    const plats = { 'Plat a': screen.getByText('Plat a'), 'Plat b': screen.getByText('Plat b') };
    fireEvent.click(plats['Plat a']);
    actionSetRecipe.mockReturnValue(ecriture.promesse);
    fireEvent.change(await screen.findByDisplayValue('1'), { target: { value: '7' } });
    fireEvent.click(bouton());
    for (const clic of clics) fireEvent.click(plats[clic as keyof typeof plats]);
    await screen.findByDisplayValue('1'); // ancienne fiche, lue avant l'ecriture
    expect(bouton().disabled).toBe(true);

    enBase = 7;
    ecriture.finir({ success: true });
    await waitFor(() => expect(bouton().disabled).toBe(false));
    expect(screen.getByDisplayValue('7')).toBeTruthy();
  });
});
