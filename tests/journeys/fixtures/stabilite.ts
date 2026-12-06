/**
 * Detecteurs de stabilite et d'ergonomie tactile du parcours 10, mesures sur la
 * page RENDUE (jamais deduits des classes CSS, cf .claude/rules/11 section 0).
 * Chacun a un temoin negatif dans le parcours 10 (page fabriquee avec le defaut).
 */
import type { Page } from '@playwright/test';

/**
 * Layout Instability API (base du CLS des Core Web Vitals): enregistre tous les
 * decalages de la page, avec ou sans clic recent, et les elements deplaces.
 * A passer a `context.addInitScript`.
 */
export function observerSauts(): void {
  const w = window as unknown as {
    __sauts: Array<{ v: number; input: boolean; src: string[] }>;
  };
  w.__sauts = [];
  const decrire = (n: Node | null): string => {
    if (!(n instanceof Element)) return n?.nodeName ?? '?';
    const cls = [...n.classList].slice(0, 4).join('.');
    return `${n.tagName.toLowerCase()}${n.id ? '#' + n.id : ''}${cls ? '.' + cls : ''}`;
  };
  try {
    new PerformanceObserver((liste) => {
      for (const e of liste.getEntries() as Array<
        PerformanceEntry & {
          value: number;
          hadRecentInput: boolean;
          sources?: Array<{ node: Node | null; previousRect: DOMRect; currentRect: DOMRect }>;
        }
      >) {
        w.__sauts.push({
          v: e.value,
          input: e.hadRecentInput,
          src: (e.sources ?? []).map(
            (x) =>
              `${decrire(x.node)} y${Math.round(x.previousRect.y)}->${Math.round(x.currentRect.y)} x${Math.round(x.previousRect.x)}->${Math.round(x.currentRect.x)} @${Math.round(e.startTime)}ms`,
          ),
        });
      }
    }).observe({ type: 'layout-shift', buffered: true });
  } catch {
    // navigateur sans l'API: aucune mesure de saut
  }
}

/** Somme des decalages hors clic (le CLS) et elements deplaces. */
export async function lireSautsChargement(page: Page): Promise<{ cls: number; sources: string[] }> {
  return page.evaluate(() => {
    const sauts = (
      window as unknown as { __sauts: Array<{ v: number; input: boolean; src: string[] }> }
    ).__sauts.filter((e) => !e.input);
    return {
      cls: Number(sauts.reduce((s, e) => s + e.v, 0).toFixed(3)),
      sources: sauts
        .filter((e) => e.v > 0.01)
        .flatMap((e) => e.src)
        .slice(0, 6),
    };
  });
}

/**
 * Fait defiler toute la page puis revient en haut, comme un visiteur: les
 * apparitions au defilement (titres mot par mot, images differees) sont alors
 * dans leur etat final. Sans cela, un mot encore cache dans son masque
 * d'animation passait pour un texte coupe.
 */
export async function parcourirPage(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const sc =
      document.getElementById('main-content') ??
      [...document.querySelectorAll<HTMLElement>('body *')].find(
        (el) =>
          /(auto|scroll)/.test(getComputedStyle(el).overflowY) &&
          el.scrollHeight > el.clientHeight + 1 &&
          el.clientHeight > window.innerHeight * 0.6,
      ) ??
      document.scrollingElement;
    if (!sc) return;
    for (let y = 0; y <= sc.scrollHeight; y += sc.clientHeight * 0.7) {
      sc.scrollTop = y;
      await new Promise((r) => setTimeout(r, 120));
    }
    await new Promise((r) => setTimeout(r, 900));
    sc.scrollTop = 0;
    await new Promise((r) => setTimeout(r, 300));
  });
}

/**
 * Double defilement: une zone qui defile DANS une autre zone qui defile (ou
 * dans le document qui defile). Une seule zone de defilement par page est le
 * contrat (regle 08). Exemptes: fenetres, menus, listes deroulantes, zones
 * ScrollArea de shadcn et toute liste validee qui porte `data-defilement-voulu`.
 */
export async function doublesDefilements(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const defile = (el: Element): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      if (!/(auto|scroll)/.test(getComputedStyle(el).overflowY)) return false;
      const r = el.getBoundingClientRect();
      return r.height >= 120 && r.width >= 120 && el.scrollHeight > el.clientHeight + 1;
    };
    const doc = document.scrollingElement;
    const docDefile = !!doc && doc.scrollHeight > window.innerHeight + 1;
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('body *')) {
      if (!defile(el)) continue;
      if (
        el.closest(
          '[role="dialog"], [role="listbox"], [role="menu"], [data-slot="scroll-area-viewport"], [data-defilement-voulu]',
        )
      )
        continue;
      let parent = el.parentElement;
      let imbrique = docDefile;
      while (parent && !imbrique) {
        if (defile(parent)) imbrique = true;
        parent = parent.parentElement;
      }
      if (!imbrique) continue;
      const nom = `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${[...el.classList].slice(0, 3).join('.')}`;
      out.push(`${nom} (${Math.round(el.getBoundingClientRect().height)}px)`);
    }
    return out;
  });
}

/** Cibles tactiles trop petites sur ecran tactile (regle 03 et WCAG 2.5.8). */
export async function ciblesPetites(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out = new Set<string>();
    const sel =
      'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="tab"], [role="radio"], [role="checkbox"], [role="switch"], [role="menuitem"]';
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
      if (el.closest('.sr-only, [aria-hidden="true"], nextjs-portal')) continue;
      // Lien dans une phrase (son parent porte aussi du texte): exempte par
      // WCAG 2.5.8 (cible en ligne), comme les liens d'un texte courant.
      const parent = el.parentElement;
      if (
        el.tagName === 'A' &&
        parent &&
        [...parent.childNodes].some(
          (n) => n !== el && n.nodeType === 3 && (n.textContent ?? '').trim().length > 1,
        )
      )
        continue;
      // Case/radio natif masque derriere un libelle cliquable.
      if (el instanceof HTMLInputElement && /checkbox|radio/.test(el.type) && el.labels?.length)
        continue;
      // 44 px pour un bouton, un champ ou un controle (regle 03, Apple/Google).
      // Un simple lien texte (ni role bouton, ni composant Button) suit le
      // critere WCAG 2.2 AA 2.5.8: 24 px.
      const lienTexte = el.tagName === 'A' && !el.matches('[role="button"], [data-slot="button"]');
      // Zone sensible reelle: un pseudo-element transparent positionne
      // (src/lib/ui/hit-area.ts) l'agrandit sans changer l'apparence.
      let w = r.width;
      let h = r.height;
      for (const pseudo of ['::before', '::after']) {
        const ps = getComputedStyle(el, pseudo);
        if (ps.content === 'none' || ps.position !== 'absolute') continue;
        // Taille ecrite (w-11 h-11) ou deduite des decalages (-inset-y-[4px]).
        const px = (v: string): number => parseFloat(v) || 0;
        const pw = px(ps.width) || r.width - px(ps.left) - px(ps.right);
        const ph = px(ps.height) || r.height - px(ps.top) - px(ps.bottom);
        w = Math.max(w, pw);
        h = Math.max(h, ph);
      }
      if (Math.min(w, h) >= (lienTexte ? 23.5 : 43.5)) continue;
      const nom = (el.getAttribute('aria-label') ?? el.textContent ?? el.tagName)
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 30);
      out.add(`"${nom}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return [...out];
  });
}

/**
 * Saut a l'interaction (le defaut vu par le proprietaire): choisir une option
 * d'un formulaire ne doit pas deplacer ce qui SUIT (pied de page, bouton
 * principal). Onglets et filtres sont exclus: changer de contenu est leur role.
 * Mesure: position du pied de page (ou fin de page) avant et apres le choix.
 */
export async function sautsInteraction(page: Page): Promise<string[]> {
  const cibles = page.locator(
    'form [role="radio"][aria-checked="false"], [role="radiogroup"] [role="radio"][aria-checked="false"], form [role="checkbox"][aria-checked="false"], form input[type="radio"]:not(:checked), form input[type="checkbox"]:not(:checked)',
  );
  const n = Math.min(await cibles.count(), 6);
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const c = cibles.nth(i);
    if (!(await c.isVisible().catch(() => false))) continue;
    const libelle = ((await c.textContent().catch(() => '')) ?? '').trim().slice(0, 30);
    const avant = await repere(page);
    await page.evaluate(() => {
      (window as unknown as { __sauts: unknown[] }).__sauts = [];
    });
    await c.click({ timeout: 3000 }).catch(() => undefined);
    await page.waitForTimeout(450);
    const apres = await repere(page);
    const decal = await page.evaluate(() =>
      (window as unknown as { __sauts: Array<{ v: number }> }).__sauts.reduce((s, e) => s + e.v, 0),
    );
    const delta = Math.round(apres - avant);
    if (Math.abs(delta) > 2) {
      out.push(`"${libelle}": suite deplacee de ${delta}px, layout-shift ${decal.toFixed(3)}`);
    }
  }
  return out;
}

/** Position (dans le document) du bas du dernier bloc visible: pied de page ou fin de page. */
async function repere(page: Page): Promise<number> {
  return page.evaluate(() => {
    const pied = document.querySelector('footer');
    const sc = document.getElementById('main-content') ?? document.scrollingElement;
    if (pied) {
      const r = pied.getBoundingClientRect();
      return r.top + (sc?.scrollTop ?? 0);
    }
    return sc?.scrollHeight ?? 0;
  });
}
