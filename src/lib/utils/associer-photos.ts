/**
 * Photos en lot (defaut 18 du 18/12) : chaque fichier est rapproche d'un
 * article par son nom. Le rapprochement est une proposition, revue a l'ecran
 * avant tout envoi.
 */
export function normaliserNom(nom: string): string {
  return nom
    .replace(/œ/gi, 'oe')
    .replace(/æ/gi, 'ae')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Nom de fichier sans son extension (".jpg"), puis normalise. Pas pour un nom d'article : "Castel 0.65" garde son ".65". */
export function normaliserFichier(fichier: string): string {
  return normaliserNom(fichier.replace(/\.[a-z0-9]{2,5}$/i, ''));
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
    const f = normaliserFichier(fichier);
    const exact = noms.filter((i) => i.nom === f);
    const contenus = noms.filter((i) => ` ${f} `.includes(` ${i.nom} `));
    const candidats = exact.length > 0 ? exact : contenus;
    const choisi = candidats.length === 1 ? candidats[0].id : null;
    if (!choisi || pris.has(choisi)) return { fichier, itemId: null };
    pris.add(choisi);
    return { fichier, itemId: choisi };
  });
}

/**
 * Libelle de la liste : deux articles du meme nom sont distingues par leur
 * categorie et leur carte ("Riz gras (Plats, Midi)").
 */
export function libellesArticles(
  items: readonly {
    id: string;
    name: string;
    category?: { name: string } | null;
    menu?: string | null;
  }[],
): { id: string; name: string; label: string }[] {
  const vus = new Map<string, number>();
  items.forEach((i) => vus.set(i.name, (vus.get(i.name) ?? 0) + 1));
  return items.map((i) => ({
    id: i.id,
    name: i.name,
    label: (vus.get(i.name) ?? 0) > 1 ? avecPrecision(i.name, [i.category?.name, i.menu]) : i.name,
  }));
}

function avecPrecision(nom: string, precisions: readonly (string | null | undefined)[]): string {
  const p = precisions.filter(Boolean).join(', ');
  return p ? `${nom} (${p})` : nom;
}

interface CarteArbre {
  id: string;
  name: string;
  children?: readonly CarteArbre[] | null;
}

/** Nom de la carte de chaque categorie, sous-cartes comprises (toute profondeur chargee). */
export function carteParCategorie(
  menus: readonly CarteArbre[],
  categories: readonly { id: string; menu_id?: string | null }[],
): Map<string, string> {
  const nomCarte = new Map<string, string>();
  const parcourir = (liste: readonly CarteArbre[]) =>
    liste.forEach((m) => {
      nomCarte.set(m.id, m.name);
      parcourir(m.children ?? []);
    });
  parcourir(menus);
  const resultat = new Map<string, string>();
  categories.forEach((c) => {
    const nom = c.menu_id ? nomCarte.get(c.menu_id) : undefined;
    if (nom) resultat.set(c.id, nom);
  });
  return resultat;
}
