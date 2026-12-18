/**
 * Acceptation d'une invitation et listing des invitations en attente.
 *
 * Accepter une invitation, c'est DONNER a quelqu'un l'acces aux donnees d'un
 * restaurant: ses commandes, son chiffre d'affaires, son personnel. Le lien
 * circule par email, donc il peut etre transfere, garde des mois, reclique
 * deux fois, ou lu par quelqu'un d'autre. Chacun de ces cas doit se refermer.
 *
 * Ces deux methodes n'avaient aucun test. Elles sont ici couvertes sur les
 * scenarios qui font vraiment perdre le controle d'un compte:
 * jeton expire, jeton deja consomme, double clic, et course entre la
 * verification et l'ecriture.
 *
 * Le fichier voisin `invitation.service.test.ts` couvre la creation, la
 * validation et le renvoi. Il a son propre harnais de simulation, volontairement
 * laisse tel quel: celui d'ici doit gerer `rpc`, les notifications et la
 * pagination, que l'autre ne connait pas.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createInvitationService } from '../invitation.service';
import { ServiceError } from '../errors';
import { inviterStillAllows } from '../invitation-rights';

// Lot 4: le controle de l'invitant a l'acceptation a ses propres tests
// (invitation-rights.test.ts). Ici l'invitant a toujours le droit.
vi.mock('../invitation-rights', () => ({ inviterStillAllows: vi.fn(async () => 'allowed') }));
vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

/**
 * Adresse de la session du titulaire. Depuis la refutation R1 du contre-audit,
 * l'adhesion d'un compte qui EXISTE DEJA exige une session authentifiee portant
 * l'adresse invitee (voir invitation.token-consent.test.ts): le jeton seul ne
 * prouve rien, l'invitant peut le lire. Les cas ci-dessous qui partent d'un
 * membre existant fournissent donc cette session; ce qu'ils verifient (reprise
 * de l'identite, arguments de la RPC, notification, courses) est inchange.
 */
const SESSION_TITULAIRE = 'nouveau@example.com';
/**
 * Identifiant du compte auth de cette session. Depuis la refutation R1' du
 * contre-audit LOT 4, c'est CE compte qui est enrole - plus le `user_id` lu
 * dans `admin_users`, colonne miroir modifiable par un owner. Il est
 * volontairement DIFFERENT du `user_id` des lignes miroir simulees ci-dessous,
 * pour que les assertions distinguent les deux sources.
 */
const SESSION_USER_ID = 'compte-auth-de-la-session';

/** Invitation valide par defaut: en attente, expire dans une heure. */
function invitationValide(surcharge: Record<string, unknown> = {}) {
  return {
    id: 'inv-001',
    tenant_id: 'tenant-du-resto',
    email: 'nouveau@example.com',
    postes: ['waiter'],
    permission_overrides: null,
    invited_by: 'owner-1',
    token: 'jeton-valide',
    expires_at: new Date(Date.now() + 3600_000).toISOString(),
    status: 'pending',
    created_at: new Date().toISOString(),
    accepted_at: null,
    ...surcharge,
  };
}

interface Options {
  /** Ligne rendue par la recherche du jeton (null = introuvable). */
  invitation?: Record<string, unknown> | null;
  /** Membre deja rattache a cet email (null = compte a creer). */
  membreExistant?: { user_id: string; email: string } | null;
  /** Erreur renvoyee par la creation du compte d'authentification. */
  erreurCreationCompte?: { message: string; code?: string; reasons?: string[] } | null;
  /** Erreur renvoyee par la procedure d'adhesion en base. */
  erreurRpc?: { code?: string; message: string } | null;
  /** Valeur rendue par la procedure d'adhesion. */
  resultatRpc?: unknown;
  /** Erreur a l'insertion de la notification d'equipe. */
  erreurNotification?: { message: string } | null;
  /** Lignes rendues par le listing des invitations en attente. */
  lignes?: Array<Record<string, unknown>>;
  /** Erreur du listing. */
  erreurListing?: { message: string } | null;
  /** Total renvoye par le comptage exact. */
  total?: number;
  /** Erreur au marquage des invitations expirees. */
  erreurExpiration?: { message: string } | null;
}

/**
 * Journal des appels observes. C'est lui qui permet de verifier ce que le
 * service a REELLEMENT demande a la base - notamment qu'il n'a PAS cree de
 * compte quand il devait refuser.
 */
interface Journal {
  creationCompte: Array<Record<string, unknown>>;
  rpc: Array<{ nom: string; args: Record<string, unknown> }>;
  notifications: Array<Record<string, unknown>>;
  filtresListing: Array<{ col: string; val: unknown }>;
  plage: Array<{ de: number; a: number }>;
  expires: string[][];
  misAJour: Array<Record<string, unknown>>;
  suppressionsCompte: string[];
}

function creerSimulation(options: Options = {}) {
  const journal: Journal = {
    creationCompte: [],
    rpc: [],
    notifications: [],
    filtresListing: [],
    plage: [],
    expires: [],
    misAJour: [],
    suppressionsCompte: [],
  };

  const invitation = options.invitation === undefined ? invitationValide() : options.invitation;

  const supabase = {
    auth: {
      admin: {
        deleteUser: vi.fn(async (id: string) => {
          journal.suppressionsCompte.push(id);
          return { error: null };
        }),
        createUser: vi.fn(async (payload: Record<string, unknown>) => {
          journal.creationCompte.push(payload);
          if (options.erreurCreationCompte) {
            return { data: { user: null }, error: options.erreurCreationCompte };
          }
          return { data: { user: { id: 'utilisateur-cree' } }, error: null };
        }),
      },
    },

    rpc: vi.fn(async (nom: string, args: Record<string, unknown>) => {
      journal.rpc.push({ nom, args });
      if (options.erreurRpc) return { data: null, error: options.erreurRpc };
      return {
        data: options.resultatRpc === undefined ? { tenantSlug: 'mon-resto' } : options.resultatRpc,
        error: null,
      };
    }),

    from(table: string) {
      if (table === 'invitations') {
        return {
          // Deux formes de lecture partagent ce constructeur: la recherche par
          // jeton (`.eq().eq().single()`) et le listing pagine
          // (`.eq().eq().order().range()`). Le meme objet sert les deux.
          select: (_colonnes: string, opts?: { count?: string }) => {
            const chaine: Record<string, unknown> = {};
            chaine.eq = (col: string, val: unknown) => {
              journal.filtresListing.push({ col, val });
              return chaine;
            };
            chaine.single = async () =>
              invitation
                ? { data: invitation, error: null }
                : { data: null, error: { code: 'PGRST116', message: 'introuvable' } };
            chaine.order = () => chaine;
            chaine.range = async (de: number, a: number) => {
              journal.plage.push({ de, a });
              return {
                data: options.erreurListing ? null : (options.lignes ?? []),
                error: options.erreurListing ?? null,
                count: opts?.count === 'exact' ? (options.total ?? 0) : null,
              };
            };
            return chaine;
          },
          update: (payload: Record<string, unknown>) => {
            journal.misAJour.push(payload);
            // Chaine d'egalites de longueur libre (lot 4: numero de contact,
            // annulation), resolue a la fin comme PostgREST.
            const resultat = { error: options.erreurExpiration ?? null };
            const chaine: Record<string, unknown> = {
              eq: () => chaine,
              in: async (_col: string, ids: string[]) => {
                journal.expires.push(ids);
                return resultat;
              },
              then: (ok: (v: unknown) => unknown) => Promise.resolve(resultat).then(ok),
            };
            return chaine;
          },
        };
      }

      if (table === 'admin_users') {
        return {
          select: () => ({
            eq: (col: string) =>
              // B54: lecture de l'etat de l'adresse dans CE restaurant (membre
              // retire ?). Aucun membre retire dans ces scenarios.
              col === 'tenant_id'
                ? { limit: async () => ({ data: [], error: null, count: 0 }) }
                : {
                    // `.limit(1)` et plus `.maybeSingle()`: admin_users n'est unique
                    // que par (tenant_id, email), donc un employe de deux restaurants
                    // a deux lignes et `.maybeSingle()` echouait en PGRST116
                    // (reserve S1' du contre-audit LOT 4).
                    limit: async () => ({
                      data: options.membreExistant ? [options.membreExistant] : [],
                      error: null,
                    }),
                  },
          }),
        };
      }

      if (table === 'notifications') {
        return {
          insert: async (payload: Record<string, unknown>) => {
            journal.notifications.push(payload);
            return { error: options.erreurNotification ?? null };
          },
        };
      }

      throw new Error(`table non simulee: ${table}`);
    },
  };

  const service = createInvitationService(
    supabase as unknown as Parameters<typeof createInvitationService>[0],
  );
  return { service, journal, supabase };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('acceptInvitation - refus', () => {
  it('refuse un jeton expire SANS creer de compte ni donner d acces', async () => {
    // Le scenario le plus courant: le lien dort dans une boite mail et
    // ressort des semaines plus tard. Le refus ne suffit pas - il faut
    // qu'aucune trace d'acces n'ait ete creee au passage.
    const { service, journal } = creerSimulation({
      invitation: invitationValide({ expires_at: new Date(Date.now() - 1000).toISOString() }),
    });

    await expect(service.acceptInvitation({ token: 'jeton-vieux' })).rejects.toThrow(
      'Cette invitation a expiré',
    );
    expect(journal.creationCompte).toHaveLength(0);
    expect(journal.rpc).toHaveLength(0);
  });

  it('marque l invitation expiree en base au passage', async () => {
    const { service, journal } = creerSimulation({
      invitation: invitationValide({ expires_at: new Date(Date.now() - 1000).toISOString() }),
    });

    await expect(service.acceptInvitation({ token: 'jeton-vieux' })).rejects.toThrow();

    expect(journal.misAJour).toContainEqual({ status: 'expired' });
  });

  it('refuse un jeton inconnu ou deja consomme', async () => {
    // Meme message pour les deux cas, volontairement: distinguer "inconnu" de
    // "deja utilise" dirait a un attaquant quels jetons ont existe.
    const { service, journal } = creerSimulation({ invitation: null });

    await expect(service.acceptInvitation({ token: 'jeton-invente' })).rejects.toThrow(
      'Invitation introuvable ou déjà utilisée',
    );
    expect(journal.creationCompte).toHaveLength(0);
    expect(journal.rpc).toHaveLength(0);
  });

  it('refuse un nouveau compte sans nom ni mot de passe', async () => {
    const { service, journal } = creerSimulation({ membreExistant: null });

    await expect(service.acceptInvitation({ token: 'jeton-valide' })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    expect(journal.creationCompte).toHaveLength(0);
  });

  it('refuse quand le mot de passe manque, meme avec le nom', async () => {
    const { service } = creerSimulation({ membreExistant: null });

    await expect(
      service.acceptInvitation({ token: 'jeton-valide', fullName: 'Awa' }),
    ).rejects.toBeInstanceOf(ServiceError);
  });

  it('remonte une erreur de creation de compte sans donner l acces NI le message de la base', async () => {
    // L'assertion d'origine exigeait que le message brut de GoTrue ("mot de
    // passe trop faible") remonte jusqu'au client. C'est exactement l'oracle
    // d'enumeration de comptes de la reserve S2': sur ce chemin, le message
    // dit si l'adresse invitee possede deja un compte. Le contrat change donc
    // de forme et devient plus exigeant: le refus reste un refus, l'acces
    // n'est pas donne, ET le detail de la base ne sort plus.
    const { service, journal } = creerSimulation({
      membreExistant: null,
      erreurCreationCompte: { message: 'mot de passe trop faible' },
    });

    const promesse = service.acceptInvitation({
      token: 'jeton-valide',
      fullName: 'Awa',
      password: 'court',
    });

    await expect(promesse).rejects.toMatchObject({ code: 'INTERNAL' });
    await expect(promesse).rejects.not.toThrow(/mot de passe trop faible/);
    expect(journal.rpc).toHaveLength(0);
  });
});

describe('acceptInvitation - adresse deja enregistree sans ligne de membre (audit PR #550 F1)', () => {
  it('createUser refuse email_exists : message clair, rien de brut, aucune adhesion', async () => {
    const { service, journal } = creerSimulation({
      membreExistant: null,
      erreurCreationCompte: {
        message: 'A user with this email address has already been registered',
        code: 'email_exists',
      },
    });
    const promesse = service.acceptInvitation({
      token: 'jeton-valide',
      fullName: 'Awa',
      password: 'Maquis-2026!Awa',
    });
    await expect(promesse).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(promesse).rejects.toThrow(/connectez-vous avec l'adresse/);
    await expect(promesse).rejects.not.toThrow(/already been registered/);
    expect(journal.rpc).toHaveLength(0);
  });

  it('temoin negatif : une autre erreur de GoTrue reste generique', async () => {
    const { service } = creerSimulation({
      membreExistant: null,
      erreurCreationCompte: { message: 'boom', code: 'unexpected_failure' },
    });
    await expect(
      service.acceptInvitation({ token: 'jeton-valide', fullName: 'Awa', password: 'court' }),
    ).rejects.toMatchObject({ code: 'INTERNAL' });
  });

  it('weak_password pwned : refus VALIDATION portant WEAK_PASSWORD + pwned, aucune adhesion', async () => {
    const { service, journal } = creerSimulation({
      membreExistant: null,
      erreurCreationCompte: { message: 'weak', code: 'weak_password', reasons: ['pwned'] },
    });
    await expect(
      service.acceptInvitation({
        token: 'jeton-valide',
        fullName: 'Awa',
        password: 'Maquis-2026!Awa',
      }),
    ).rejects.toMatchObject({
      code: 'VALIDATION',
      details: { reason: 'WEAK_PASSWORD', pwned: true },
    });
    expect(journal.rpc).toHaveLength(0);
  });

  it('weak_password sans la raison pwned : meme code, pwned faux', async () => {
    const { service } = creerSimulation({
      membreExistant: null,
      erreurCreationCompte: { message: 'weak', code: 'weak_password', reasons: ['length'] },
    });
    await expect(
      service.acceptInvitation({ token: 'jeton-valide', fullName: 'Awa', password: 'court' }),
    ).rejects.toMatchObject({
      code: 'VALIDATION',
      details: { reason: 'WEAK_PASSWORD', pwned: false },
    });
  });
});

describe('acceptInvitation - course entre la verification et l ecriture', () => {
  it('traduit une expiration detectee en base en refus lisible', async () => {
    // La verification a dit "valide", puis l'invitation a expire avant
    // l'ecriture. C'est la base qui tranche en dernier, et elle a raison.
    const { service } = creerSimulation({
      membreExistant: { user_id: 'u-1', email: 'nouveau@example.com' },
      erreurRpc: { message: 'INVITATION_EXPIRED: trop tard' },
    });

    await expect(
      service.acceptInvitation({
        token: 'jeton-valide',
        authenticatedEmail: SESSION_TITULAIRE,
        authenticatedUserId: SESSION_USER_ID,
      }),
    ).rejects.toMatchObject({
      code: 'VALIDATION',
      message: 'Cette invitation a expiré',
    });
  });

  it('refuse un rejeu quand l invitation a ete consommee entre-temps', async () => {
    // Double clic sur le lien, ou deux personnes qui ouvrent le meme email.
    // Le second passage doit repartir les mains vides, pas creer une seconde
    // adhesion.
    const { service } = creerSimulation({
      membreExistant: { user_id: 'u-1', email: 'nouveau@example.com' },
      erreurRpc: { message: 'INVITATION_NOT_FOUND: deja consommee' },
    });

    await expect(
      service.acceptInvitation({
        token: 'jeton-valide',
        authenticatedEmail: SESSION_TITULAIRE,
        authenticatedUserId: SESSION_USER_ID,
      }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  // B75: la derniere place a ete prise entre la verification et l'adhesion.
  it('formule pleine (declencheur de places) : CONFLICT et message clair', async () => {
    const { service } = creerSimulation({
      membreExistant: { user_id: 'u-1', email: 'nouveau@example.com' },
      erreurRpc: { code: '23514', message: 'Seat limit reached (staff) for plan starter' },
    });

    const err = await service
      .acceptInvitation({
        token: 'jeton-valide',
        authenticatedEmail: SESSION_TITULAIRE,
        authenticatedUserId: SESSION_USER_ID,
      })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ServiceError);
    expect((err as ServiceError).code).toBe('CONFLICT');
    expect((err as ServiceError).message).toContain('plus de place libre');
  });

  it('remonte toute autre panne d adhesion en erreur interne', async () => {
    const { service } = creerSimulation({
      membreExistant: { user_id: 'u-1', email: 'nouveau@example.com' },
      erreurRpc: { message: 'deadlock detected' },
    });

    await expect(
      service.acceptInvitation({
        token: 'jeton-valide',
        authenticatedEmail: SESSION_TITULAIRE,
        authenticatedUserId: SESSION_USER_ID,
      }),
    ).rejects.toMatchObject({
      code: 'INTERNAL',
    });
  });

  it('reste lisible quand la panne n a pas de message', async () => {
    // Avant, le message rendu au client concatenait celui de la base (vide ->
    // "Erreur inconnue"). Depuis S2' il est generique dans tous les cas: ce que
    // ce test verrouille, c'est qu'une panne sans message reste une erreur
    // INTERNE lisible, et non une chaine vide ou un "undefined".
    const { service } = creerSimulation({
      membreExistant: { user_id: 'u-1', email: 'nouveau@example.com' },
      erreurRpc: { message: '' },
    });

    await expect(
      service.acceptInvitation({
        token: 'jeton-valide',
        authenticatedEmail: SESSION_TITULAIRE,
        authenticatedUserId: SESSION_USER_ID,
      }),
    ).rejects.toMatchObject({
      code: 'INTERNAL',
      message: 'Impossible de vous ajouter à ce restaurant pour le moment. Réessayez plus tard.',
    });
  });
});

describe('acceptInvitation - chemin nominal', () => {
  it('rattache un membre deja connu sans creer de second compte', async () => {
    // Quelqu'un qui travaille deja dans un autre restaurant du reseau: on
    // reutilise son identite, on ne lui fabrique pas un doublon.
    const { service, journal } = creerSimulation({
      membreExistant: { user_id: 'utilisateur-existant', email: 'nouveau@example.com' },
    });

    const res = await service.acceptInvitation({
      token: 'jeton-valide',
      authenticatedEmail: SESSION_TITULAIRE,
      authenticatedUserId: SESSION_USER_ID,
    });

    expect(res).toEqual({ tenantSlug: 'mon-resto' });
    expect(journal.creationCompte).toHaveLength(0);
    // R1': le compte rattache est celui de la SESSION, pas le `user_id` lu dans
    // la ligne miroir ('utilisateur-existant'). L'assertion est plus exigeante
    // qu'avant: elle distingue les deux sources au lieu de les confondre.
    expect(journal.rpc[0].args.p_user_id).toBe(SESSION_USER_ID);
    expect(journal.rpc[0].args.p_user_id).not.toBe('utilisateur-existant');
  });

  it('cree le compte pour un nouvel arrivant, avec email deja confirme', async () => {
    // L'email est confirme d'office: l'invitation EST la preuve que l'adresse
    // appartient bien a la personne, on ne lui redemande pas de la valider.
    const { service, journal } = creerSimulation({ membreExistant: null });

    await service.acceptInvitation({
      token: 'jeton-valide',
      fullName: 'Awa Traore',
      password: 'motdepasse-solide',
    });

    expect(journal.creationCompte[0]).toMatchObject({
      email: 'nouveau@example.com',
      email_confirm: true,
      user_metadata: { full_name: 'Awa Traore' },
    });
    expect(journal.rpc[0].args.p_user_id).toBe('utilisateur-cree');
  });

  it('utilise l identifiant relu en base, jamais celui fourni par l appelant', async () => {
    // Point de securite central: l'adhesion porte sur l'invitation retrouvee
    // via le jeton. Un identifiant d'invitation qui viendrait du client
    // permettrait de se greffer sur le restaurant de quelqu'un d'autre.
    const { service, journal } = creerSimulation({
      invitation: invitationValide({ id: 'inv-reelle', tenant_id: 'tenant-reel' }),
      membreExistant: { user_id: 'u-1', email: 'nouveau@example.com' },
    });

    await service.acceptInvitation({
      token: 'jeton-valide',
      authenticatedEmail: SESSION_TITULAIRE,
      authenticatedUserId: SESSION_USER_ID,
    });

    expect(journal.rpc[0].nom).toBe('accept_invitation_membership');
    expect(journal.rpc[0].args.p_invitation_id).toBe('inv-reelle');
  });

  it('retombe sur l email quand aucun nom n est fourni', async () => {
    const { service, journal } = creerSimulation({
      membreExistant: { user_id: 'u-1', email: 'nouveau@example.com' },
    });

    await service.acceptInvitation({
      token: 'jeton-valide',
      authenticatedEmail: SESSION_TITULAIRE,
      authenticatedUserId: SESSION_USER_ID,
    });

    expect(journal.rpc[0].args.p_full_name).toBe('nouveau@example.com');
  });

  it('previent l equipe du restaurant concerne, et de lui seul', async () => {
    const { service, journal } = creerSimulation({
      invitation: invitationValide({ tenant_id: 'tenant-du-resto' }),
      membreExistant: { user_id: 'u-1', email: 'nouveau@example.com' },
    });

    await service.acceptInvitation({
      token: 'jeton-valide',
      fullName: 'Awa',
      authenticatedEmail: SESSION_TITULAIRE,
      authenticatedUserId: SESSION_USER_ID,
    });

    expect(journal.notifications[0]).toMatchObject({
      tenant_id: 'tenant-du-resto',
      user_id: null,
      type: 'success',
    });
    expect(journal.notifications[0].body).toContain('Awa');
  });

  it('n annule PAS l adhesion si la notification echoue', async () => {
    // Une notification ratee ne doit jamais renvoyer un nouvel employe vers
    // une page d'erreur alors qu'il est bel et bien rattache.
    const { service } = creerSimulation({
      membreExistant: { user_id: 'u-1', email: 'nouveau@example.com' },
      erreurNotification: { message: 'table pleine' },
    });

    await expect(
      service.acceptInvitation({
        token: 'jeton-valide',
        authenticatedEmail: SESSION_TITULAIRE,
        authenticatedUserId: SESSION_USER_ID,
      }),
    ).resolves.toEqual({
      tenantSlug: 'mon-resto',
    });
  });

  it('rend une chaine vide plutot que undefined si la base ne donne pas de slug', async () => {
    const { service } = creerSimulation({
      membreExistant: { user_id: 'u-1', email: 'nouveau@example.com' },
      resultatRpc: null,
    });

    await expect(
      service.acceptInvitation({
        token: 'jeton-valide',
        authenticatedEmail: SESSION_TITULAIRE,
        authenticatedUserId: SESSION_USER_ID,
      }),
    ).resolves.toEqual({
      tenantSlug: '',
    });
  });
});

describe('getPendingInvitations', () => {
  it('ne lit que les invitations en attente du restaurant demande', async () => {
    const { service, journal } = creerSimulation({ lignes: [], total: 0 });

    await service.getPendingInvitations('tenant-du-resto');

    expect(journal.filtresListing).toContainEqual({ col: 'tenant_id', val: 'tenant-du-resto' });
    expect(journal.filtresListing).toContainEqual({ col: 'status', val: 'pending' });
  });

  it('B66: une erreur de lecture ne renvoie pas le message Postgres', async () => {
    const { service } = creerSimulation({
      erreurListing: { message: 'relation "invitations_x" permission denied' },
    });
    const err = await service.getPendingInvitations('tenant-du-resto').catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'INTERNAL' });
    expect((err as Error).message).not.toContain('invitations_x');
  });

  it('pagine par 25 par defaut', async () => {
    const { service, journal } = creerSimulation({ lignes: [], total: 0 });

    await service.getPendingInvitations('tenant-du-resto');

    expect(journal.plage).toEqual([{ de: 0, a: 24 }]);
  });

  it('calcule la bonne fenetre pour une page demandee', async () => {
    const { service, journal } = creerSimulation({ lignes: [], total: 0 });

    await service.getPendingInvitations('tenant-du-resto', { page: 3, pageSize: 10 });

    expect(journal.plage).toEqual([{ de: 20, a: 29 }]);
  });

  it('ecarte les invitations perimees et les marque en base', async () => {
    // Une invitation perimee restait affichee comme "en attente": on croyait
    // avoir invite quelqu'un qui ne pouvait plus entrer.
    const perimee = invitationValide({
      id: 'inv-perimee',
      expires_at: new Date(Date.now() - 1000).toISOString(),
    });
    const vivante = invitationValide({ id: 'inv-vivante' });
    const { service, journal } = creerSimulation({ lignes: [perimee, vivante], total: 2 });

    const res = await service.getPendingInvitations('tenant-du-resto');

    expect(res.invitations.map((i) => i.id)).toEqual(['inv-vivante']);
    expect(journal.expires).toEqual([['inv-perimee']]);
  });

  it('ne touche pas la base quand rien n est perime', async () => {
    const { service, journal } = creerSimulation({ lignes: [invitationValide()], total: 1 });

    await service.getPendingInvitations('tenant-du-resto');

    expect(journal.expires).toHaveLength(0);
  });

  it('rend quand meme la liste si le marquage des perimees echoue', async () => {
    // Le nettoyage est opportuniste: son echec ne doit pas priver le gerant de
    // sa liste.
    const perimee = invitationValide({
      id: 'inv-perimee',
      expires_at: new Date(Date.now() - 1000).toISOString(),
    });
    const { service } = creerSimulation({
      lignes: [perimee, invitationValide({ id: 'inv-vivante' })],
      total: 2,
      erreurExpiration: { message: 'verrou indisponible' },
    });

    const res = await service.getPendingInvitations('tenant-du-resto');

    expect(res.invitations.map((i) => i.id)).toEqual(['inv-vivante']);
  });

  it('rend le total exact du comptage, pas la taille de la page', async () => {
    const { service } = creerSimulation({ lignes: [invitationValide()], total: 87 });

    const res = await service.getPendingInvitations('tenant-du-resto', { pageSize: 1 });

    expect(res.total).toBe(87);
  });

  it('remonte une panne de lecture en erreur interne', async () => {
    const { service } = creerSimulation({ erreurListing: { message: 'connexion perdue' } });

    await expect(service.getPendingInvitations('tenant-du-resto')).rejects.toMatchObject({
      code: 'INTERNAL',
    });
  });
});

/**
 * Lot 4 : controle de l'invitant AVANT toute creation de compte (M7), et
 * compensation du compte cree quand l'adhesion echoue ensuite (M6).
 */
describe('acceptInvitation - lot 4 (invitant, compte orphelin, numero)', () => {
  const nouveauCompte = { token: 'jeton', fullName: 'Awa Traore', password: 'Maquis-2026!Awa' };

  it('invitant qui n a plus le droit : refus, createUser JAMAIS appele, invitation annulee', async () => {
    vi.mocked(inviterStillAllows).mockResolvedValueOnce('denied');
    const { service, journal } = creerSimulation({ membreExistant: null });
    await expect(service.acceptInvitation(nouveauCompte)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'INVITER_NOT_ALLOWED' },
    });
    expect(journal.creationCompte).toHaveLength(0);
    expect(journal.rpc).toHaveLength(0);
    expect(journal.misAJour).toContainEqual({ status: 'cancelled' });
  });

  it('lecture de l invitant en panne (M2) : reessayable, createUser JAMAIS appele, invitation NON annulee', async () => {
    vi.mocked(inviterStillAllows).mockResolvedValueOnce('unknown');
    const { service, journal } = creerSimulation({ membreExistant: null });
    await expect(service.acceptInvitation(nouveauCompte)).rejects.toMatchObject({
      code: 'INTERNAL',
      details: { reason: 'INVITER_CHECK_UNAVAILABLE' },
    });
    expect(journal.creationCompte).toHaveLength(0);
    expect(journal.rpc).toHaveLength(0);
    expect(journal.misAJour).not.toContainEqual({ status: 'cancelled' });
  });

  it('adhesion refusee par la base APRES createUser (jsonb, N1) : le compte cree est supprime', async () => {
    const { service, journal } = creerSimulation({
      membreExistant: null,
      resultatRpc: { error: 'INVITER_NOT_ALLOWED' },
    });
    await expect(service.acceptInvitation(nouveauCompte)).rejects.toMatchObject({
      details: { reason: 'INVITER_NOT_ALLOWED' },
    });
    expect(journal.creationCompte).toHaveLength(1);
    expect(journal.suppressionsCompte).toEqual(['utilisateur-cree']);
    expect(journal.notifications).toHaveLength(0);
  });

  it('erreur de la base APRES createUser : le compte cree est supprime', async () => {
    const { service, journal } = creerSimulation({
      membreExistant: null,
      erreurRpc: { message: 'panne' },
    });
    await expect(service.acceptInvitation(nouveauCompte)).rejects.toBeInstanceOf(ServiceError);
    expect(journal.suppressionsCompte).toEqual(['utilisateur-cree']);
  });

  it('expiration rendue en jsonb : refus lisible', async () => {
    const { service } = creerSimulation({
      membreExistant: null,
      resultatRpc: { error: 'INVITATION_EXPIRED' },
    });
    await expect(service.acceptInvitation(nouveauCompte)).rejects.toThrow(
      'Cette invitation a expiré',
    );
  });

  it('temoin : adhesion reussie, aucun compte supprime', async () => {
    const { service, journal } = creerSimulation({ membreExistant: null });
    await service.acceptInvitation(nouveauCompte);
    expect(journal.creationCompte).toHaveLength(1);
    expect(journal.suppressionsCompte).toHaveLength(0);
  });

  it('un compte qui existait deja n est jamais supprime, meme si l adhesion echoue', async () => {
    const { service, journal } = creerSimulation({
      membreExistant: { user_id: 'ancien', email: SESSION_TITULAIRE },
      erreurRpc: { message: 'panne' },
    });
    await expect(
      service.acceptInvitation({
        token: 'jeton',
        authenticatedEmail: SESSION_TITULAIRE,
        authenticatedUserId: SESSION_USER_ID,
      }),
    ).rejects.toBeInstanceOf(ServiceError);
    expect(journal.suppressionsCompte).toHaveLength(0);
  });

  it('une invitation par lien ne s accepte pas par ce parcours', async () => {
    const { service, journal } = creerSimulation({
      invitation: invitationValide({ canal: 'lien', email: null }),
    });
    await expect(service.acceptInvitation(nouveauCompte)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(journal.creationCompte).toHaveLength(0);
  });
});
