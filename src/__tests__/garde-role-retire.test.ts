/**
 * Garde du lot 4 PR C : le code servi ne lit ni n'ecrit plus `admin_users.role`,
 * `invitations.role`, ni le jeton d'invitation en clair (`?token=`, colonne
 * `invitations.token`).
 *
 * POURQUOI. MIG5 supprime ces colonnes. Une seule lecture ou ecriture oubliee
 * casse la connexion, la console de plateforme, l'equipe ou le renvoi d'une
 * invitation le jour de la migration, et rien ne le signale avant. Ce test
 * tourne dans la porte "tests" de la CI. C'est une aide contre l'oubli, pas une
 * preuve : la preuve du jour J reste le pre-vol et l'essai sur la base de test.
 *
 * Liste blanche : seulement l'ecriture de `account_deletion_log.role` (autre
 * table, gardee) par `tracer(` dans account-deletion.service.ts.
 *
 * LIMITES ASSUMEES (heuristique par motifs, documentee ici et non cachee) :
 * une cle ou une liste de colonnes DYNAMIQUE (`row[k]`, `select(COLS)` avec
 * `COLS = 'role'`, `select(\`id, ${c}\`)`) et un objet `token` construit dans
 * une AUTRE fonction ou un autre fichier que l'appel `.from('invitations')`
 * echappent a toute garde par motifs. Le motif "objet construit" ne voit que
 * l'objet litteral assigne a une variable dans un fichier qui parle de la
 * table `invitations`. Le reste est couvert par le pre-vol et l'essai sur la
 * base de test (voir plus haut), pas par ce test.
 *
 * `.select('*')` n'est pas signale : lire toutes les colonnes ne casse pas
 * quand l'une disparait, et toute lecture de `role` sur le resultat est prise
 * par les motifs d'acces (`x.role`, `{ role } =`, `x['role']`).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const POSTES =
  'owner|admin|manager|super_admin|cashier|chef|waiter|bartender|reception|cook|crew|sales|production';

/** `token` seul, jamais `token_hash` ni `tokenHash`. */
const TOKEN = String.raw`\btoken\b(?!_)`;

export const MOTIFS: { nom: string; re: RegExp; siFichier?: RegExp }[] = [
  { nom: 'filtre PostgREST role.eq', re: /\brole\.(eq|neq|in|is)\./ },
  { nom: 'filtre .eq("role")', re: /\.(eq|neq|in|is|not|match|order|filter)\(\s*['"`]role['"`]/ },
  { nom: 'colonne role dans un select', re: /\.select\(\s*['"`][^'"`]*\brole\b[^'"`]*['"`]/ },
  // Tout acces `x.role` (lecture d'une ligne), y compris apres `]` ou `)`
  // (`data[0].role`, `fn().role`, `(await q).role`), sauf `auth.role()` et
  // `request.jwt.claim.role`.
  { nom: 'acces x.role', re: /(?:\b(?!claim\b|auth\b)\w+|[\])])\??\.role\b(?!\s*\()/ },
  // `({ role }) =>` et `function f({ role }: Row)` : la ligne est lue par parametre.
  {
    nom: 'destructuration en parametre',
    re: /\(\s*\{[^{}]*\brole\b[^{}]*\}\s*(?::[^)]*)?\)\s*(?::[^=;{]*)?(?:=>|\{)/,
  },
  { nom: "acces x['role']", re: /\[\s*['"`]role['"`]\s*\]/ },
  { nom: 'destructuration { role } =', re: /\{[^{}]*\brole\b[^{}]*\}\s*=(?!=)/ },
  { nom: 'ecriture role: <poste>', re: new RegExp(`\\brole\\s*:\\s*['"\`](${POSTES})['"\`]`) },
  { nom: 'match/update { role }', re: /\.(update|insert|upsert|match)\(\s*\{[^}]*\brole\b/ },
  {
    nom: 'liste de colonnes role/token dans une chaine',
    re: /['"`](?:[^'"`\n]*,\s*(?:role|token)\s*(?:,[^'"`\n]*)?|\s*(?:role|token)\s*,[^'"`\n]*)['"`]/,
  },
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
  {
    nom: 'ecriture { token } (insert/update/upsert)',
    re: new RegExp(String.raw`\.(update|insert|upsert|match)\(\s*\{[^}]*${TOKEN}\s*[:,}]`),
  },
  {
    nom: 'ecriture token: sur invitations',
    re: new RegExp(String.raw`\.from\(\s*['"\`]invitations['"\`]\s*\)[\s\S]{0,400}?${TOKEN}\s*:`),
  },
  {
    nom: 'colonne token dans un select',
    re: new RegExp(String.raw`\.select\(\s*['"\`][^'"\`]*${TOKEN}[^'"\`]*['"\`]`),
  },
  { nom: 'filtre .eq("token")', re: /\.(eq|neq|in|is|not|match|order|filter)\(\s*['"`]token['"`]/ },
  {
    // Heuristique : objet litteral avec une cle `token` assigne a une variable,
    // dans un fichier qui touche `invitations` (l'ecriture se fait plus bas par
    // `.update(payload)`).
    nom: 'ecriture token par objet construit (invitations)',
    re: new RegExp(
      String.raw`\b(?:const|let|var)\s+\w+\s*(?::[^=\n]+)?=\s*\{[^{}]*${TOKEN}\s*[:,}][^{}]*\}`,
    ),
    siFichier: /\.from\(\s*['"`]invitations['"`]\s*\)/,
  },
  { nom: 'filtre PostgREST token.eq', re: /\btoken\.(eq|neq|in|is)\./ },
  {
    nom: 'SQL SELECT ... token ... FROM invitations',
    re: new RegExp(
      String.raw`\bselect\b[^;]*?${TOKEN}[^;]*?\bfrom\s+(public\.)?invitations\b`,
      'i',
    ),
  },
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

/** L'exclusion porte sur le chemin RELATIF a la racine (audit F1 : passage a vide). */
function fichiers(racine: string, dir: string): string[] {
  return readdirSync(join(racine, dir)).flatMap((nom) => {
    const chemin = join(dir, nom);
    if (EXCLUS.test(chemin)) return [];
    return statSync(join(racine, chemin)).isDirectory()
      ? fichiers(racine, chemin)
      : EXTENSIONS.test(nom)
        ? [chemin]
        : [];
  });
}

/**
 * Retire les commentaires en gardant les numeros de ligne et les chaines : un
 * commentaire qui raconte l'histoire de `role` n'est pas une lecture, une
 * chaine `.select('... role ...')` en est une.
 *
 * Lecture caractere par caractere (audit F1) : un `/*` ecrit dans un
 * commentaire `//`, une chaine ou une expression reguliere (`\/*`) n'ouvre
 * plus un faux bloc qui effacait du code jusqu'au prochain `*\/`. En TS/JS une
 * chaine `'` ou `"` s'arrete a la fin de la ligne : une expression reguliere
 * qui contient un guillemet ne peut pas avaler la suite du fichier, et dans le
 * doute rien n'est efface (une erreur ne peut que signaler trop, jamais cacher).
 */
export function sansCommentaires(fichier: string, texte: string): string {
  const sql = /\.sql$/.test(fichier);
  const sh = /\.sh$/.test(fichier);
  const sortie = texte.split('');
  const effacer = (debut: number, fin: number) => {
    for (let k = debut; k < fin; k++) if (sortie[k] !== '\n') sortie[k] = ' ';
  };
  const finDeLigne = (i: number) => {
    const fin = texte.indexOf('\n', i);
    return fin === -1 ? texte.length : fin;
  };
  let guillemet: string | null = null;
  let i = 0;
  while (i < texte.length) {
    const c = texte[i];
    const suivant = texte[i + 1];
    if (guillemet) {
      if (c === '\\' && !sql) i += 2;
      else {
        if (c === guillemet || (c === '\n' && !sql && !sh && guillemet !== '`')) guillemet = null;
        i += 1;
      }
      continue;
    }
    const apresBlanc = i === 0 || /\s/.test(texte[i - 1]);
    if (c === '\\' && !sql) {
      i += 2;
    } else if (c === '/' && suivant === '*' && !sh) {
      const fin = texte.indexOf('*/', i + 2);
      const bout = fin === -1 ? texte.length : fin + 2;
      effacer(i, bout);
      i = bout;
    } else if (c === '/' && suivant === '/' && !sql && !sh) {
      const bout = finDeLigne(i);
      effacer(i, bout);
      i = bout;
    } else if (
      c === '-' &&
      suivant === '-' &&
      (sql || (sh && apresBlanc && texte[i + 2] === ' '))
    ) {
      const bout = finDeLigne(i);
      effacer(i, bout);
      i = bout;
    } else if (c === '#' && sh && apresBlanc) {
      const bout = finDeLigne(i);
      effacer(i, bout);
      i = bout;
    } else {
      if (c === "'" || c === '"' || (c === '`' && !sql)) guillemet = c;
      i += 1;
    }
  }
  return sortie.join('');
}

/** Rend `fichier:ligne motif` pour chaque lecture ou ecriture trouvee. */
export function detecter(fichier: string, brut: string): string[] {
  const texte = sansCommentaires(fichier, brut);
  const trouves: string[] = [];
  for (const { nom, re, siFichier } of MOTIFS) {
    if (siFichier && !siFichier.test(texte)) continue;
    const global = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
    for (const m of texte.matchAll(global)) {
      if (estTraceDeSuppression(fichier, texte, m.index ?? 0)) continue;
      const numero = texte.slice(0, m.index).split('\n').length;
      trouves.push(`${fichier}:${numero} ${nom}`);
    }
  }
  return trouves;
}

/** Noms des motifs qui signalent un extrait (pour prouver CHAQUE motif). */
function motifsTouches(fichier: string, extrait: string): string[] {
  return [...new Set(detecter(fichier, extrait).map((t) => t.replace(/^\S+ /, '')))];
}

describe('garde : plus aucune lecture de role ni de ?token= (lot 4 PR C)', () => {
  it('temoin positif : chaque motif trouve sa forme de l ancien code', () => {
    const parMotif: [string, string][] = [
      ['filtre PostgREST role.eq', ".or('is_super_admin.eq.true,role.eq.super_admin')"],
      ['filtre .eq("role")', ".neq('role', 'admin')"],
      ['colonne role dans un select', ".select(\n  'id, tenant_id, role, postes',\n)"],
      ['acces x.role', "row.role === 'super_admin'"],
      ["acces x['role']", "if (ligne['role'] === 'owner') return;"],
      ['destructuration { role } =', 'const { role, postes } = ligne;'],
      ['ecriture role: <poste>', "role: 'owner',"],
      ['match/update { role }', '.update({ postes, role })'],
      ['liste de colonnes role/token dans une chaine', "const COLONNES = 'id, role, postes';"],
      ['SQL au.role', 'SELECT au.id, au.role FROM admin_users au'],
      ["SQL role = 'super_admin'", "WHERE au.is_super_admin = true OR role = 'super_admin'"],
      [
        'SQL liste de colonnes (..., role, ...)',
        'insert into public.admin_users (id,user_id,tenant_id,email,role,is_active) values',
      ],
      [
        'SQL SELECT ... role ... FROM admin_users',
        'SELECT email, role, is_super_admin FROM admin_users WHERE email = $1',
      ],
      ['lien ?token=', "return searchParams.get('token');"],
      ['ecriture { token } (insert/update/upsert)', '.update({ token_hash: h, token: null })'],
      [
        'ecriture token: sur invitations',
        "const r = supabase\n  .from('invitations')\n  .update(\n    { ...base, token: null },\n  );",
      ],
      ['colonne token dans un select', ".select('id, token, expires_at')"],
      ['filtre .eq("token")', ".eq('token', jeton)"],
      [
        'ecriture token par objet construit (invitations)',
        "const payload = { token: null, expires_at: e };\nawait supabase.from('invitations').update(payload);",
      ],
      ['destructuration en parametre', 'rows.map(({ role }) => role)'],
      ['filtre PostgREST token.eq', ".or('token.eq.abc,token_hash.eq.def')"],
      [
        'SQL SELECT ... token ... FROM invitations',
        'select i.token from public.invitations i where i.id = $1',
      ],
    ];
    const noms = MOTIFS.map((m) => m.nom);
    // Chaque motif a son temoin, et chaque temoin declenche SON motif.
    expect(parMotif.map(([nom]) => nom).sort()).toEqual([...noms].sort());
    for (const [nom, extrait] of parMotif) {
      expect(motifsTouches('extrait.ts', extrait), extrait).toContain(nom);
    }
    // Formes ratees avant la passe finale (contre-audit PR #570 C1).
    for (const extrait of [
      'const r = data[0].role;',
      'const r = getRow().role;',
      'const r = (await q).role;',
      'const r = lignes?.[0]?.role;',
    ]) {
      expect(motifsTouches('extrait.ts', extrait), extrait).toContain('acces x.role');
    }
    for (const extrait of [
      'function f({ role }: Row) { return 1; }',
      'const g = ({ role, id }: Row): string => id;',
      'export async function h({ id, role }: Row): Promise<void> {}',
    ]) {
      expect(motifsTouches('extrait.ts', extrait), extrait).toContain(
        'destructuration en parametre',
      );
    }
    // Les trois ecritures retirees par le lot 4 C (audit PR #570 M1) sont vues.
    expect(
      detecter(
        'src/services/invitation-link.service.ts',
        "await supabase\n  .from('invitations')\n  .update({\n    token_hash: hashInvitationToken(token),\n    token: null,\n    expires_at: getExpiresAt(),\n  })",
      ),
    ).not.toEqual([]);
  });

  it('temoin negatif : les formes legitimes ne sont pas signalees', () => {
    const legitime = [
      '<div role="button">',
      "messages: [{ role: 'user', content: prompt }]",
      "select set_config('request.jwt.claim.role', 'service_role', true)",
      "// `role` n'est pas ecrit : la base le projette depuis `postes`.",
      "const url = 'https://attabl.com/x'; // role.eq.super_admin dans un commentaire",
      ".eq('token_hash', h)",
      '.update({ token_hash: hashInvitationToken(token), expires_at: e })',
      ".select('id, token_hash, expires_at')",
      'const { tokenHash, invitationId } = input;',
      'const { data: invitation, error } = await supabase',
      "if (role === 'owner') return;",
      'return { invitation: data as Invitation, token };',
      "const libelle = 'Role, poste et droits';",
      '-- `role` est retire par MIG5\nselect id from public.admin_users;',
    ];
    legitime.push(
      // Acces apres `]` / `)` sans `.role` : pas de faux positif.
      'const r = data[0].id;',
      'const r = fn().roleLabel;',
      'const ok = auth.role();',
      // Appel avec un objet litteral `{ role }`, jamais un parametre destructure.
      "await ia.complete({ role: 'user', content: prompt });",
      'tracerSansFichier({ role })',
      // `token` construit mais hors d'un fichier qui touche `invitations`.
      "const csrf = { token: 'x' };",
      // Fichier qui touche `invitations`, objet SANS cle `token` (token_hash seul).
      "const payload = { token_hash: h, expires_at: e };\nawait supabase.from('invitations').update(payload);",
    );
    for (const extrait of legitime) {
      const fichier = extrait.startsWith('--') ? 'extrait.sql' : 'autre.ts';
      expect(detecter(fichier, extrait), extrait).toEqual([]);
    }
    // La ligne `tracer` n'est blanchie que dans son fichier :
    const trace = "await tracer({ userId, role: 'staff', tenantId: null, channel });";
    expect(detecter(FICHIER_TRACE, trace)).toEqual([]);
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
    // ...et reste signalee dans un autre fichier.
    expect(
      detecter('src/services/autre.service.ts', "await tracer({ role: 'owner' });"),
    ).not.toEqual([]);
  });

  it('commentaires : un faux bloc ne cache plus de code (audit F1)', () => {
    // Forme reelle de src/proxy.ts : `/auth/*` dans un commentaire de ligne,
    // puis du code, puis un vrai bloc `/** ... */` plus loin.
    const proxy = [
      '// /onboarding et /auth/*: chemins publics',
      'const ligne = await lire();',
      "if (ligne.role === 'owner') ouvrir();",
      '/** vrai bloc */',
      'export const fin = 1;',
    ].join('\n');
    expect(detecter('src/proxy.ts', proxy)).toEqual(['src/proxy.ts:3 acces x.role']);
    // Meme piege par une chaine et par une expression reguliere `\/*`.
    const chaine = "const motif = '/api/*';\nconst r = row.role;\n/** bloc */";
    expect(detecter('a.ts', chaine)).toEqual(['a.ts:2 acces x.role']);
    const regex = 'const re = /^\\/api\\/*/;\nconst r = row.role;\n/** bloc */';
    expect(detecter('a.ts', regex)).toEqual(['a.ts:2 acces x.role']);
    // Temoin : un vrai bloc et un vrai commentaire de ligne restent effaces.
    expect(detecter('a.ts', '/* row.role */\n// row.role\nconst x = 1;')).toEqual([]);
    expect(detecter('a.sql', 'select 1; -- au.role\n/* au.role */')).toEqual([]);
    // Un `--` dans une chaine SQL n'ouvre pas de commentaire.
    expect(detecter('a.sql', "select '--', au.role from public.admin_users au;")).not.toEqual([]);
    // Shell : `--flag` reste du code, `-- texte` et `# texte` sont des commentaires.
    expect(detecter('a.sh', 'psql --single-transaction -c "select au.role from x au"')).not.toEqual(
      [],
    );
    expect(detecter('a.sh', '# au.role\necho ok -- au.role')).toEqual([]);
  });

  it('src et scripts ne lisent ni n ecrivent plus role ni la colonne token', () => {
    const racine = process.cwd();
    const lus = ['src', 'scripts'].flatMap((d) => fichiers(racine, d));
    // Temoin anti passage a vide : la garde lit vraiment l'arbre (1398 au 2026-12-05).
    expect(lus.length).toBeGreaterThan(1000);
    expect(lus).toContain(join('src', 'proxy.ts'));
    const trouves = lus.flatMap((f) => detecter(f, readFileSync(join(racine, f), 'utf8')));
    expect(trouves).toEqual([]);
  });
});
