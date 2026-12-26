// @vitest-environment happy-dom
// Un fichier de code perdu que Next ne redemande pas : seul le HTML et son script
// en ligne peuvent reagir (constat du 2026-12-25).
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));

import { IncompletePageNotice } from '@/components/shared/IncompletePageNotice';
import { BOOT_GUARD_SCRIPT, INCOMPLETE_PAGE_ID } from '../boot-guard';

const CHUNK = '/_next/static/chunks/a.js';
let page: Document;
let ecoute: Record<string, { fn: (e?: unknown) => void; capture?: boolean }>;
let ecouteDocument: typeof ecoute;
let contexte: Record<string, unknown>;

const balises = () => [...page.head.querySelectorAll('script')];
const visible = () => !page.getElementById(INCOMPLETE_PAGE_ID)!.hidden;
/** Type inconnu : happy-dom ne tente pas de telecharger le fichier. */
const balise = () => {
  const script = page.createElement('script');
  script.type = 'essai';
  return script;
};
const ajoute = (src: string) => {
  const script = balise();
  script.setAttribute('src', src);
  page.head.appendChild(script);
  return script;
};
/** L'echec d'un script ne remonte pas : seule la capture l'entend depuis window. */
const echoue = (script: Element) => {
  if (ecoute.error.capture) ecoute.error.fn({ target: script });
};
/** `load` d'un script ne va jamais jusqu'a window : seul le document l'entend. */
const arrive = (script: Element) => {
  if (ecouteDocument.load.capture) ecouteDocument.load.fn({ target: script });
};
const lance = () => runInNewContext(BOOT_GUARD_SCRIPT, contexte);
/** Epuise les trois relances du dernier script. */
const perdPourDeBon = () => {
  for (let i = 0; i < 4; i++) {
    echoue(balises().at(-1)!);
    vi.advanceTimersByTime(6000);
  }
};

describe('fichier de code perdu', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    page = new DOMParser().parseFromString(
      renderToStaticMarkup(await IncompletePageNotice()),
      'text/html',
    );
    ecoute = {};
    ecouteDocument = {};
    // Pas de `location` : un rechargement ferait echouer l'essai.
    contexte = {
      document: {
        head: page.head,
        createElement: balise,
        querySelectorAll: (selecteur: string) => page.querySelectorAll(selecteur),
        getElementById: (id: string) => page.getElementById(id),
        addEventListener: (nom: string, fn: () => void, capture?: boolean) =>
          (ecouteDocument[nom] = { fn, capture }),
      },
      setTimeout,
      addEventListener: (nom: string, fn: () => void, capture?: boolean) =>
        (ecoute[nom] = { fn, capture }),
    };
    contexte.self = contexte;
    lance();
  });
  afterEach(() => vi.useRealTimers());

  it('redemande le meme fichier, sans message', () => {
    echoue(ajoute(CHUNK));
    vi.advanceTimersByTime(699);
    expect(balises()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(balises().map((b) => b.getAttribute('src'))).toEqual([CHUNK, CHUNK]);
    expect(visible()).toBe(false);
  });

  it('perdu a chaque fois : trois relances, puis le message et plus rien', () => {
    ajoute(CHUNK);
    perdPourDeBon();
    expect(balises()).toHaveLength(4);
    expect(visible()).toBe(true);
    vi.advanceTimersByTime(600_000);
    expect(balises()).toHaveLength(4);
  });

  it('retour du reseau : redemande, et le message s efface quand le fichier arrive', () => {
    ajoute(CHUNK);
    perdPourDeBon();
    ecoute.online.fn();
    ecoute.online.fn();
    expect(balises()).toHaveLength(5);
    expect(visible()).toBe(true);
    arrive(balises().at(-1)!);
    expect(visible()).toBe(false);
  });

  it('plusieurs balises pour le meme fichier : une seule demande', () => {
    const [a, b, c] = [ajoute(CHUNK), ajoute(CHUNK), ajoute(CHUNK)];
    [a, b, c].forEach(echoue);
    vi.advanceTimersByTime(700);
    expect(balises()).toHaveLength(4);
    // Les trois echecs ne comptent que pour une relance : il en reste deux.
    perdPourDeBon();
    expect(balises()).toHaveLength(6);
  });

  it('Next reprend le fichier (balise retiree) : on ne double pas', () => {
    const script = ajoute(CHUNK);
    echoue(script);
    script.remove();
    vi.advanceTimersByTime(10_000);
    expect(balises()).toHaveLength(0);
    expect(visible()).toBe(false);
  });

  it.each([200, 5000])('Next reprend puis abandonne apres %i ms : on prend le relais', (delai) => {
    const script = ajoute(CHUNK);
    echoue(script);
    script.remove();
    vi.advanceTimersByTime(delai);
    const deNext = ajoute(CHUNK);
    echoue(deNext);
    deNext.remove();
    vi.advanceTimersByTime(700);
    expect(balises()).toHaveLength(1);
    perdPourDeBon();
    expect(visible()).toBe(true);
  });

  it('fichier arrive entre-temps : rien de plus', () => {
    const script = ajoute(CHUNK);
    echoue(script);
    arrive(script);
    vi.advanceTimersByTime(10_000);
    expect(balises()).toHaveLength(1);
  });

  it('page deja chargee : les fichiers suivants restent a Next', () => {
    ecoute.load.fn();
    echoue(ajoute(CHUNK));
    vi.advanceTimersByTime(10_000);
    expect(balises()).toHaveLength(1);
    expect(visible()).toBe(false);
  });

  it('script d un autre site, ou erreur de code : ne touche a rien', () => {
    echoue(ajoute('https://js.stripe.com/v3'));
    ecoute.error.fn({ target: contexte });
    vi.advanceTimersByTime(10_000);
    expect(balises()).toHaveLength(1);
  });

  it('page hors ligne : jamais de second message par-dessus', () => {
    contexte.attablPageHorsLigne = true;
    ajoute(CHUNK);
    perdPourDeBon();
    expect(visible()).toBe(false);
  });

  it('relance qui echoue apres le chargement de la page : on continue', () => {
    echoue(ajoute(CHUNK));
    vi.advanceTimersByTime(700);
    ecoute.load.fn();
    perdPourDeBon();
    expect(visible()).toBe(true);
  });

  describe('fichier perdu avant l arrivee du script', () => {
    const AUTRE = '/_next/static/chunks/b.js';
    beforeEach(() => {
      ajoute(CHUNK);
      ajoute(AUTRE);
      lance();
    });

    it('redemande celui dont on ne sait rien, 3 fois en tout, puis le dit', () => {
      arrive(balises()[1]!);
      ecoute.load.fn();
      vi.advanceTimersByTime(699);
      expect(balises()).toHaveLength(2);
      vi.advanceTimersByTime(1);
      expect(balises().map((b) => b.getAttribute('src'))).toEqual([CHUNK, AUTRE, CHUNK]);
      perdPourDeBon();
      expect(balises()).toHaveLength(5);
      expect(visible()).toBe(true);
    });

    it('React a demarre : pareil, un fichier coupe en route ressemble a un fichier entier', () => {
      (contexte.document as Record<string, unknown>).__reactContainer$x = {};
      arrive(balises()[1]!);
      ecoute.load.fn();
      vi.advanceTimersByTime(700);
      expect(balises().map((b) => b.getAttribute('src'))).toEqual([CHUNK, AUTRE, CHUNK]);
    });

    it('laisse la balise des vieux navigateurs (nomodule)', () => {
      const connues = balises();
      ajoute('/_next/static/chunks/polyfills.js').setAttribute('nomodule', '');
      lance();
      connues.forEach((b) => arrive(b));
      ecoute.load.fn();
      vi.advanceTimersByTime(700);
      expect(balises()).toHaveLength(3);
    });

    it('echec entendu entre-temps : une seule demande', () => {
      echoue(balises()[0]!);
      arrive(balises()[1]!);
      ecoute.load.fn();
      vi.advanceTimersByTime(700);
      expect(balises()).toHaveLength(3);
    });
  });

  it('attend de plus en plus : 0,7 puis 2 puis 6 secondes', () => {
    ajoute(CHUNK);
    [700, 2000, 6000].forEach((delai, i) => {
      echoue(balises().at(-1)!);
      vi.advanceTimersByTime(delai - 1);
      expect(balises()).toHaveLength(i + 1);
      vi.advanceTimersByTime(1);
      expect(balises()).toHaveLength(i + 2);
    });
  });

  it('le message se ferme, et ne revient pas', () => {
    ajoute(CHUNK);
    perdPourDeBon();
    page.querySelector('button')!.onclick!(new MouseEvent('click') as never);
    expect(visible()).toBe(false);
    ecoute.online.fn();
    perdPourDeBon();
    expect(visible()).toBe(false);
  });

  it('"Reessayer" recharge l adresse affichee, sans JavaScript', () => {
    expect(page.querySelector('a')!.getAttribute('href')).toBe('');
  });

  it('layout racine : script module async dans le head avec le nonce, message dans le body', () => {
    const layout = readFileSync('src/app/layout.tsx', 'utf8');
    const head = layout.slice(layout.indexOf('<head>'), layout.indexOf('</head>'));
    expect(head).toContain('BOOT_GUARD_SCRIPT');
    expect(head).toContain('nonce={nonce}');
    // Sans ces deux attributs, il attend les feuilles de style (voir layout.tsx).
    expect(head).toMatch(/type="module"\s+async/);
    expect(layout.slice(layout.indexOf('<body'))).toContain('<IncompletePageNotice />');
  });
});
