import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * La fonction de rattrapage M5 est jetable : la migration la supprime apres
 * usage. Le test pgTAP en rejoue une COPIE. Ce test lit les deux fichiers et
 * exige que la copie soit identique a la migration, pour qu'ils ne divergent
 * jamais (sinon le test prouverait un code que la production n'a pas execute).
 */
const FONCTION = '"private"."rattraper_notes_soldees_remboursees"()';

function bloc(fichier: string): string {
  const texte = readFileSync(path.resolve(process.cwd(), fichier), 'utf8');
  const debut = texte.indexOf(`CREATE OR REPLACE FUNCTION ${FONCTION}`);
  const finMarqueur = `REVOKE ALL ON FUNCTION ${FONCTION} FROM PUBLIC;`;
  const fin = texte.indexOf(finMarqueur);
  expect(debut).toBeGreaterThanOrEqual(0);
  expect(fin).toBeGreaterThan(debut);
  return texte.slice(debut, fin + finMarqueur.length);
}

const MIGRATION = 'supabase/migrations/20261213140000_monnaie_rendue_et_remboursement.sql';
const TEST = 'supabase/tests/rls/monnaie_rattrapage_m5.test.sql';

describe('rattrapage M5: migration et test pgTAP', () => {
  it('la copie du test est identique a la fonction de la migration', () => {
    expect(bloc(TEST)).toBe(bloc(MIGRATION));
  });

  it('la migration supprime la fonction apres usage', () => {
    const texte = readFileSync(path.resolve(process.cwd(), MIGRATION), 'utf8');
    expect(texte).toContain(`DROP FUNCTION ${FONCTION};`);
  });

  it('temoin negatif: une copie modifiee serait detectee', () => {
    expect(bloc(TEST).replace('v_n + 1', 'v_n + 2')).not.toBe(bloc(MIGRATION));
  });
});
