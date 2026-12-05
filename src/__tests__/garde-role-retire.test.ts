/**
 * Garde du lot 4 PR C : le code servi ne lit ni n'ecrit plus `admin_users.role`,
 * `invitations.role`, ni le jeton d'invitation en clair (`?token=`).
 *
 * POURQUOI. MIG5 supprime ces colonnes. Une seule lecture oubliee casse la
 * connexion, la console de plateforme ou l'equipe le jour de la migration, et
 * rien ne le signale avant. Ce test tourne dans la porte "tests" de la CI.
 *
 * Liste blanche : seulement l'ecriture de `account_deletion_log.role` (autre
 * table, gardee) par `tracer(` dans account-deletion.service.ts.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const POSTES =
  'owner|admin|manager|super_admin|cashier|chef|waiter|bartender|reception|cook|crew|sales|production';

export const MOTIFS: { nom: string; re: RegExp }[] = [
  { nom: 'filtre PostgREST role.eq', re: /\brole\.(eq|neq|in|is)\./ },
  { nom: 'filtre .eq("role")', re: /\.(eq|neq|in|is|not|match|order|filter)\(\s*['"`]role['"`]/ },
  { nom: 'colonne role dans un select', re: /\.select\(\s*['"`][^'"`]*\brole\b[^'"`]*['"`]/ },
  // Tout acces `x.role` (lecture d'une ligne), sauf `auth.role()` et `request.jwt.claim.role`.
  { nom: 'acces x.role', re: /\b(?!claim\b|auth\b)\w+\??\.role\b(?!\s*\()/ },
  { nom: 'ecriture role: <poste>', re: new RegExp(`\\brole\\s*:\\s*['"\`](${POSTES})['"\`]`) },
  { nom: 'match/update { role }', re: /\.(update|insert|upsert|match)\(\s*\{[^}]*\brole\b/ },
  { nom: 'SQL au.role', re: /\b(au|sa|op|o|a)\.role\b/ },
  { nom: "SQL role = 'super_admin'", re: /\brole\s*=\s*'(super_admin|owner|admin)'/ },
  {
    nom: 'SQL liste de colonnes (..., role, ...)',
    re: /\((?:[^()]*,\s*)?role\s*,[^()]*\)\s*values/i,
  },
  {
    nom: 'SQL SELECT ... role ... FROM admin_users',
    re: /\bselect\b[^;]*?\brole\b[^;]*?\bfrom\s+(public\.)?(admin_users|invitations)\b/i,
  },
  { nom: 'lien ?token=', re: /searchParams\.get\(\s*['"]token['"]\s*\)/ },
];

/**
 * Lignes legitimes : ecriture de `account_deletion_log.role` (autre table),
 * dans le seul fichier du service, et seulement a l'interieur d'un appel ou de
 * la signature de `tracer(` (relecture F6 : jamais un fichier entier).
 */
const FICHIER_TRACE = 'src/services/account-deletion.service.ts';
function estTraceDeSuppression(fichier: string, texte: string, index: number): boolean {
  if (!fichier.endsWith(FICHIER_TRACE)) return false;
  const avant = texte.slice(0, index).split('\n').slice(-4).join('\n');
  return /\btracer\(|account_deletion_log/.test(
    avant + texte.slice(index, texte.indexOf('\n', index)),
  );
}

const EXCLUS = /(__tests__|\.test\.|\.spec\.|database\.generated\.ts$|node_modules)/;
const EXTENSIONS = /\.(ts|tsx|js|cjs|mjs|sql|sh)$/;

function fichiers(dir: string): string[] {
  return readdirSync(dir).flatMap((nom) => {
    const chemin = join(dir, nom);
    if (EXCLUS.test(chemin)) return [];
    return statSync(chemin).isDirectory() ? fichiers(chemin) : EXTENSIONS.test(nom) ? [chemin] : [];
  });
}

/**
 * Retire les commentaires en gardant les numeros de ligne : un commentaire qui
 * raconte l'histoire de `role` n'est pas une lecture. `//` et `--` ne comptent
 * qu'en debut de ligne ou apres un blanc (une URL `https://` reste du code).
 */
export function sansCommentaires(fichier: string, texte: string): string {
  let t = texte.replace(/\/\*[\s\S]*?\*\//g, (bloc) => bloc.replace(/[^\n]/g, ' '));
  t = t.replace(/(^|\s)\/\/[^\n]*/g, '$1');
  if (/\.(sql|sh)$/.test(fichier)) t = t.replace(/(^|\s)--[^\n]*/g, '$1');
  if (/\.sh$/.test(fichier)) t = t.replace(/^\s*#[^\n]*/gm, '');
  return t;
}

/** Rend `fichier:ligne motif` pour chaque lecture ou ecriture trouvee. */
export function detecter(fichier: string, brut: string): string[] {
  const texte = sansCommentaires(fichier, brut);
  const trouves: string[] = [];
  for (const { nom, re } of MOTIFS) {
    const global = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
    for (const m of texte.matchAll(global)) {
      if (estTraceDeSuppression(fichier, texte, m.index ?? 0)) continue;
      const numero = texte.slice(0, m.index).split('\n').length;
      trouves.push(`${fichier}:${numero} ${nom}`);
    }
  }
  return trouves;
}

describe('garde : plus aucune lecture de role ni de ?token= (lot 4 PR C)', () => {
  it('temoin positif : la detection trouve chaque forme de l ancien code', () => {
    const ancien = [
      ".or('is_super_admin.eq.true,role.eq.super_admin')",
      ".neq('role', 'admin')",
      ".select('is_super_admin, role')",
      ".select(\n  'id, tenant_id, role, postes',\n)",
      "row.role === 'super_admin'",
      ': u.role}',
      "role: 'owner',",
      '.update({ postes, role })',
      'SELECT au.id, au.role FROM admin_users au',
      'SELECT email, role, is_super_admin FROM admin_users WHERE email = $1',
      "WHERE au.is_super_admin = true OR role = 'super_admin'",
      'insert into public.admin_users (id,user_id,tenant_id,email,role,is_active) values',
      "return searchParams.get('token');",
    ];
    for (const extrait of ancien) {
      expect(detecter('extrait.ts', extrait), extrait).not.toEqual([]);
    }
  });

  it('temoin negatif : les formes legitimes ne sont pas signalees', () => {
    const legitime = [
      '<div role="button">',
      "await tracer({ userId, role: 'staff', tenantId: null, channel });",
      "messages: [{ role: 'user', content: prompt }]",
      "select set_config('request.jwt.claim.role', 'service_role', true)",
      "// `role` n'est pas ecrit : la base le projette depuis `postes`.",
      "const url = 'https://attabl.com/x'; // role.eq.super_admin dans un commentaire",
    ];
    // La ligne `tracer` n'est blanchie que dans son fichier :
    expect(detecter(FICHIER_TRACE, legitime[1])).toEqual([]);
    expect(
      detecter(FICHIER_TRACE, "await tracer({\n  userId,\n  role: 'owner',\n  tenantId,\n});"),
    ).toEqual([]);
    // ...mais une insertion admin_users dans ce meme fichier reste signalee.
    expect(
      detecter(
        FICHIER_TRACE,
        "await admin.from('admin_users').insert({ user_id, role: 'owner' });",
      ),
    ).not.toEqual([]);
    expect(detecter('autre.ts', legitime[0])).toEqual([]);
    expect(detecter('autre.ts', legitime[2])).toEqual([]);
    expect(detecter('autre.ts', legitime[3])).toEqual([]);
    expect(detecter('autre.ts', legitime[4])).toEqual([]);
    expect(detecter('autre.ts', legitime[5])).toEqual([]);
    // ...et reste signalee dans un autre fichier.
    expect(
      detecter('src/services/autre.service.ts', "await tracer({ role: 'owner' });"),
    ).not.toEqual([]);
  });

  it('src et scripts ne lisent ni n ecrivent plus role ni ?token=', () => {
    const racine = process.cwd();
    const trouves = ['src', 'scripts'].flatMap((d) =>
      fichiers(join(racine, d)).flatMap((f) =>
        detecter(relative(racine, f), readFileSync(f, 'utf8')),
      ),
    );
    expect(trouves).toEqual([]);
  });
});
