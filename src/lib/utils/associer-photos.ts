/**
 * Photos en lot (defaut 18 du 18/12) : chaque fichier est rapproche d'un
 * article par son nom. Le rapprochement est une proposition, revue a l'ecran
 * avant tout envoi.
 */
export function normaliserNom(nom: string): string {
  return nom
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export interface PhotoAssociee {
  fichier: string;
  itemId: string | null;
}

/**
 * Nom exact d'abord ; sinon un seul article dont le nom est contenu dans
 * celui du fichier. Ambigu ou inconnu : aucune association. Un article ne
 * recoit qu'une photo (le premier fichier).
 */
export function associerPhotos(
  fichiers: readonly string[],
  items: readonly { id: string; name: string }[],
): PhotoAssociee[] {
  const noms = items
    .map((i) => ({ id: i.id, nom: normaliserNom(i.name) }))
    .filter((i) => i.nom.length > 0);
  const pris = new Set<string>();
  return fichiers.map((fichier) => {
    const f = normaliserNom(fichier);
    const exact = noms.filter((i) => i.nom === f);
    const contenus = noms.filter((i) => ` ${f} `.includes(` ${i.nom} `));
    const candidats = exact.length > 0 ? exact : contenus;
    const choisi = candidats.length === 1 ? candidats[0].id : null;
    if (!choisi || pris.has(choisi)) return { fichier, itemId: null };
    pris.add(choisi);
    return { fichier, itemId: choisi };
  });
}
