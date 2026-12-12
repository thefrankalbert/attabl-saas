import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fr from '@/messages/fr-FR.json';
import en from '@/messages/en-US.json';
import { SEGMENT_LABEL_MAP } from '../AdminBreadcrumbs';

const ADMIN_DIR = join(process.cwd(), 'src/app/sites/[site]/admin');

/** Segments statiques des routes admin (ni [param], ni (groupe)). */
function staticSegments(dir: string, acc = new Set<string>()): Set<string> {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (!statSync(full).isDirectory() || name === '__tests__') continue;
    if (!name.startsWith('[') && !name.startsWith('(')) acc.add(name);
    staticSegments(full, acc);
  }
  return acc;
}

function missingLabels(segments: Iterable<string>): string[] {
  const sidebarFr = fr.sidebar as unknown as Record<string, string>;
  const sidebarEn = en.sidebar as unknown as Record<string, string>;
  return [...segments].filter((s) => {
    const key = SEGMENT_LABEL_MAP[s];
    return !key || !sidebarFr[key] || !sidebarEn[key];
  });
}

describe('AdminBreadcrumbs: chaque page admin a un titre traduit', () => {
  it('aucun segment de route admin ne tombe sur son nom brut', () => {
    expect(missingLabels(staticSegments(ADMIN_DIR))).toEqual([]);
  });

  it('temoin negatif: un segment inconnu est bien signale', () => {
    expect(missingLabels(['segment-inexistant'])).toEqual(['segment-inexistant']);
  });
});
