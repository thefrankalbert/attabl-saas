'use client';

import { useEffect, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { VUES, type VueId } from './contexte';

const zone = () => document.getElementById('main-content');

/**
 * La page ouverte est dans l'adresse (`?vue=clients&id=...`) : le retour du navigateur
 * et un lien garde fonctionnent, sans redemander les donnees au serveur.
 */
export function useNavigation() {
  const params = useSearchParams();
  const vue = VUES.find((v) => v === params.get('vue')) ?? 'vue';
  const id = vue === 'clients' ? params.get('id') : null;
  /** Ou en etait la liste quand on a ouvert une fiche. */
  const hauteurListe = useRef(0);
  const avant = useRef({ vue, id });

  useEffect(() => {
    const { vue: ancienne, id: ancienId } = avant.current;
    if (ancienne === vue && ancienId === id) return;
    avant.current = { vue, id };
    const retour = vue === 'clients' && !id && ancienId !== null;
    const main = zone();
    main?.scrollTo({ top: retour ? hauteurListe.current : 0 });
    main?.focus({ preventScroll: true });
  }, [vue, id]);

  function pousser(suite: VueId, fiche: string | null) {
    const p = new URLSearchParams(window.location.search);
    if (suite === 'vue') p.delete('vue');
    else p.set('vue', suite);
    if (fiche) p.set('id', fiche);
    else p.delete('id');
    const requete = p.toString();
    window.history.pushState(null, '', requete ? `?${requete}` : window.location.pathname);
  }

  function ouvrirFiche(fiche: string) {
    if (vue === 'clients' && !id) hauteurListe.current = zone()?.scrollTop ?? 0;
    pousser('clients', fiche);
  }

  return {
    vue,
    id,
    aller: (suite: VueId) => pousser(suite, null),
    ouvrirFiche,
  };
}
