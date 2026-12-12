import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import fr from '@/messages/fr-FR.json';

/**
 * Un message qui contient {stockItem}, {stockItems} ou {stockItemLabel} ne
 * s'affiche que si l'appelant passe ces mots (useStockTranslations ou
 * getStockTermParams). Lu par un `useTranslations` simple, l'ecran montre le
 * texte brut "{stockItemLabel}" : c'etait l'en-tete de la liste du stock
 * (constate au navigateur le 2026-12-12, lot C stock).
 */
describe('messages du stock : les mots du segment sont toujours fournis', () => {
  const keys: string[] = [];
  const walk = (o: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(o)) {
      if (v && typeof v === 'object') walk(v as Record<string, unknown>);
      else if (typeof v === 'string' && /\{stockItem/.test(v)) keys.push(k);
    }
  };
  walk(fr as Record<string, unknown>);

  function sources(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        if (name === '__tests__' || name === 'messages') continue;
        sources(path, out);
      } else if (/\.(ts|tsx)$/.test(name)) out.push(path);
    }
    return out;
  }
  const files = sources('src').map((f) => ({ f, s: readFileSync(f, 'utf8') }));

  it('temoin : des messages a mots du segment existent et sont utilises', () => {
    expect(keys.length).toBeGreaterThan(0);
    expect(files.some(({ s }) => keys.some((k) => s.includes(`'${k}'`)))).toBe(true);
  });

  it('chaque fichier qui lit un de ces messages fournit les mots', () => {
    const fautifs = files
      .filter(({ s }) => keys.some((k) => s.includes(`'${k}'`)))
      .filter(
        ({ s }) =>
          !s.includes('useStockTranslations') &&
          !s.includes('getStockTermParams') &&
          !s.includes('stockItem'),
      )
      .map(({ f }) => f);
    expect(fautifs).toEqual([]);
  });
});
