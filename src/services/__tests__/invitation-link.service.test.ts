import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createHash } from 'node:crypto';
import { createInvitationLinkService, MAX_PENDING_LINKS } from '../invitation-link.service';
import { ServiceError } from '../errors';
import type { Invitation } from '@/types/invitation.types';

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

const { mockInviterAllows, mockNotify, mockAssertNotMember } = vi.hoisted(() => ({
  mockInviterAllows: vi.fn(),
  mockNotify: vi.fn(),
  mockAssertNotMember: vi.fn(),
}));
vi.mock('../invitation-rights', () => ({ inviterStillAllows: mockInviterAllows }));
vi.mock('../invitation-notify', () => ({ notifyMemberJoined: mockNotify }));
vi.mock('../invitation.service', () => ({
  MEMBER_REMOVED: 'MEMBER_REMOVED',
  createInvitationService: () => ({ assertNotAlreadyMember: mockAssertNotMember }),
}));

/** Une requete simulee : chaque appel est journalise, le resultat vient de `resolve`. */
interface Call {
  table: string;
  op: string;
  payload?: unknown;
  filters: Array<[string, string, unknown]>;
}

function fakeClient(resolve: (call: Call) => unknown) {
  const calls: Call[] = [];
  const rpc = vi.fn();
  const deleteUser = vi.fn(async () => ({ error: null }));
  const from = (table: string) => {
    const call: Call = { table, op: 'select', filters: [] };
    calls.push(call);
    const chain: Record<string, unknown> = {};
    const result = () => Promise.resolve(resolve(call));
    for (const op of ['select', 'insert', 'update']) {
      chain[op] = (payload?: unknown) => {
        if (op !== 'select' || call.op === 'select') call.op = op;
        if (op !== 'select') call.payload = payload;
        return chain;
      };
    }
    for (const f of ['eq', 'lt', 'in', 'is']) {
      chain[f] = (col: string, val: unknown) => {
        call.filters.push([f, col, val]);
        return chain;
      };
    }
    chain.single = result;
    chain.maybeSingle = result;
    chain.then = (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) =>
      result().then(ok, ko);
    return chain;
  };
  return {
    client: { from, rpc, auth: { admin: { deleteUser } } } as never,
    calls,
    rpc,
    deleteUser,
  };
}

const sha = (value: string) => createHash('sha256').update(value).digest('hex');

const linkInvitation = (over: Partial<Invitation> = {}): Invitation => ({
  id: 'inv-1',
  tenant_id: 't-1',
  canal: 'lien',
  email: null,
  prenom_prevu: 'Awa',
  postes: ['waiter'],
  permission_overrides: null,
  invited_by: 'au-gerant',
  expires_at: new Date(Date.now() + 3_600_000).toISOString(),
  status: 'pending',
  created_at: new Date().toISOString(),
  accepted_at: null,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  mockInviterAllows.mockResolvedValue('allowed');
  mockNotify.mockResolvedValue(undefined);
  mockAssertNotMember.mockResolvedValue(undefined);
});

describe('createLinkInvitation', () => {
  it('n ecrit que l empreinte et rend le jeton brut une seule fois', async () => {
    const fake = fakeClient((call) => {
      if (call.op === 'select' && call.filters.length === 3) return { count: 0, error: null };
      if (call.op === 'insert')
        return { data: { ...linkInvitation(), ...(call.payload as object) }, error: null };
      return { error: null };
    });
    const { invitation, token } = await createInvitationLinkService(
      fake.client,
    ).createLinkInvitation({
      tenantId: 't-1',
      postes: ['waiter'],
      invitedBy: 'au-gerant',
      firstName: 'Awa',
    });
    const insert = fake.calls.find((c) => c.op === 'insert')!.payload as Record<string, unknown>;
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    expect(insert.token).toBeUndefined();
    expect(insert.token_hash).toBe(sha(token));
    expect(insert).toMatchObject({
      canal: 'lien',
      email: null,
      prenom_prevu: 'Awa',
      tenant_id: 't-1',
    });
    expect(invitation.canal).toBe('lien');
  });

  it(`plafond de ${MAX_PENDING_LINKS} liens en attente par restaurant`, async () => {
    const fake = fakeClient((call) =>
      call.op === 'select' ? { count: MAX_PENDING_LINKS, error: null } : { error: null },
    );
    await expect(
      createInvitationLinkService(fake.client).createLinkInvitation({
        tenantId: 't-1',
        postes: ['waiter'],
        invitedBy: 'au-gerant',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION', details: { reason: 'LINK_LIMIT' } });
    expect(fake.calls.some((c) => c.op === 'insert')).toBe(false);
  });
});

describe('regenerateLinkToken ("Nouveau lien")', () => {
  it('nouvelle empreinte, canal lien seulement, restaurant filtre', async () => {
    const fake = fakeClient(() => ({ data: linkInvitation(), error: null }));
    const { token } = await createInvitationLinkService(fake.client).regenerateLinkToken(
      'inv-1',
      't-1',
    );
    const update = fake.calls[0];
    expect((update.payload as Record<string, unknown>).token_hash).toBe(sha(token));
    // Lot 4 C : la colonne `token` (retiree par MIG5) n'est plus ecrite.
    expect(Object.keys(update.payload as Record<string, unknown>)).not.toContain('token');
    expect(update.filters).toEqual(
      expect.arrayContaining([
        ['eq', 'tenant_id', 't-1'],
        ['eq', 'canal', 'lien'],
        ['eq', 'status', 'pending'],
      ]),
    );
  });

  it('plus en attente : CONFLICT', async () => {
    const fake = fakeClient(() => ({ data: null, error: null }));
    await expect(
      createInvitationLinkService(fake.client).regenerateLinkToken('inv-1', 't-1'),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});

describe('convertLinkToEmail (conception A.4, constat M4)', () => {
  const input = (over: Partial<Invitation> = {}) => ({
    invitation: linkInvitation(over),
    oldTokenHash: 'ancienne',
    email: 'awa@gmail.com',
    phone: '+22670123456',
  });

  it('une seule ecriture conditionnelle sur l ancienne empreinte : canal e-mail, nouveau jeton', async () => {
    const fake = fakeClient((call) => ({
      data: { ...linkInvitation(), ...(call.payload as object) },
      error: null,
    }));
    const result = await createInvitationLinkService(fake.client).convertLinkToEmail(input());
    expect(result.outcome).toBe('converted');
    const update = fake.calls[0];
    const payload = update.payload as Record<string, unknown>;
    expect(payload).toMatchObject({
      canal: 'email',
      email: 'awa@gmail.com',
      telephone_contact: '+22670123456',
    });
    if (result.outcome === 'converted') expect(payload.token_hash).toBe(sha(result.token));
    // Lot 4 C : la colonne `token` (retiree par MIG5) n'est plus ecrite.
    expect(Object.keys(payload)).not.toContain('token');
    expect(update.filters).toEqual(
      expect.arrayContaining([
        ['eq', 'token_hash', 'ancienne'],
        ['eq', 'canal', 'lien'],
        ['eq', 'status', 'pending'],
      ]),
    );
  });

  it.each([
    ['deja membre', new ServiceError('deja', 'VALIDATION')],
    ['membre retire', new ServiceError('retire', 'CONFLICT', { reason: 'MEMBER_REMOVED' })],
  ])('%s : refus, invitation annulee, aucun jeton rendu', async (_cas, err) => {
    mockAssertNotMember.mockRejectedValue(err);
    const fake = fakeClient(() => ({ error: null }));
    const result = await createInvitationLinkService(fake.client).convertLinkToEmail(input());
    expect(result).toEqual({ outcome: 'refused' });
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0].payload).toEqual({ status: 'cancelled' });
  });

  it('doublon d invitation e-mail (23505) : refus et lien annule', async () => {
    const fake = fakeClient((call) =>
      (call.payload as Record<string, unknown>)?.canal === 'email'
        ? { data: null, error: { code: '23505', message: 'duplicate' } }
        : { error: null },
    );
    const result = await createInvitationLinkService(fake.client).convertLinkToEmail(input());
    expect(result).toEqual({ outcome: 'refused' });
    expect(fake.calls[1].payload).toEqual({ status: 'cancelled' });
  });

  it('lien deja converti (course perdue, zero ligne) : refus sans jeton', async () => {
    const fake = fakeClient(() => ({ data: null, error: null }));
    expect(await createInvitationLinkService(fake.client).convertLinkToEmail(input())).toEqual({
      outcome: 'refused',
    });
  });

  it('une invitation deja e-mail ne se convertit pas', async () => {
    const fake = fakeClient(() => ({ error: null }));
    expect(
      await createInvitationLinkService(fake.client).convertLinkToEmail(input({ canal: 'email' })),
    ).toEqual({ outcome: 'refused' });
    expect(fake.calls).toHaveLength(0);
  });
});

describe('acceptLinkInvitation', () => {
  const accept = { tokenHash: 'h', userId: 'u-1', email: 'awa@gmail.com', phone: undefined };

  it('succes : adhesion par la base, notification, slug rendu', async () => {
    const fake = fakeClient(() => ({ error: null }));
    fake.rpc.mockResolvedValue({ data: { tenantSlug: 'jardin', tenantId: 't-1' }, error: null });
    const out = await createInvitationLinkService(fake.client).acceptLinkInvitation(
      linkInvitation(),
      accept,
    );
    expect(out).toEqual({ tenantSlug: 'jardin', tenantId: 't-1', memberName: 'Awa' });
    expect(fake.rpc).toHaveBeenCalledWith('accept_link_invitation', {
      p_token_hash: 'h',
      p_user_id: 'u-1',
      p_email: 'awa@gmail.com',
      p_full_name: null,
      p_phone: null,
    });
    expect(mockNotify).toHaveBeenCalledWith(
      fake.client,
      expect.objectContaining({
        tenantId: 't-1',
        invitedBy: 'au-gerant',
        memberEmail: 'awa@gmail.com',
      }),
    );
  });

  it('invitant qui n a plus le droit : refus AVANT la base, invitation annulee', async () => {
    mockInviterAllows.mockResolvedValue('denied');
    const fake = fakeClient(() => ({ error: null }));
    await expect(
      createInvitationLinkService(fake.client).acceptLinkInvitation(linkInvitation(), accept),
    ).rejects.toMatchObject({ code: 'CONFLICT', details: { reason: 'INVITER_NOT_ALLOWED' } });
    expect(fake.rpc).not.toHaveBeenCalled();
    expect(fake.calls[0].payload).toEqual({ status: 'cancelled' });
  });

  it('lecture de l invitant en panne (M2) : refus reessayable, invitation NON annulee, base non appelee', async () => {
    mockInviterAllows.mockResolvedValue('unknown');
    const fake = fakeClient(() => ({ error: null }));
    await expect(
      createInvitationLinkService(fake.client).acceptLinkInvitation(linkInvitation(), accept),
    ).rejects.toMatchObject({
      code: 'INTERNAL',
      details: { reason: 'INVITER_CHECK_UNAVAILABLE' },
    });
    expect(fake.rpc).not.toHaveBeenCalled();
    // Temoin negatif : aucune ecriture, donc aucune annulation.
    expect(fake.calls).toHaveLength(0);
  });

  it.each([
    ['INVITATION_NOT_FOUND', 'NOT_FOUND'],
    ['INVITATION_EXPIRED', 'VALIDATION'],
    ['INVITER_NOT_ALLOWED', 'CONFLICT'],
    ['INVITER_SELF', 'AUTH'],
    ['MEMBER_REMOVED', 'CONFLICT'],
    ['ALREADY_MEMBER', 'CONFLICT'],
  ])('refus %s rendu par la base (jsonb, N1) : %s, sans notification', async (code, attendu) => {
    const fake = fakeClient(() => ({ error: null }));
    fake.rpc.mockResolvedValue({ data: { error: code }, error: null });
    await expect(
      createInvitationLinkService(fake.client).acceptLinkInvitation(linkInvitation(), accept),
    ).rejects.toMatchObject({ code: attendu, details: { reason: code } });
    expect(mockNotify).not.toHaveBeenCalled();
  });

  // B75: la derniere place a ete prise entre la verification et l'adhesion.
  it('formule pleine (declencheur de places) : CONFLICT et message clair', async () => {
    const fake = fakeClient(() => ({ error: null }));
    fake.rpc.mockResolvedValue({
      data: null,
      error: { code: '23514', message: 'Seat limit reached (staff) for plan starter' },
    });
    const err = await createInvitationLinkService(fake.client)
      .acceptLinkInvitation(linkInvitation(), accept)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ServiceError);
    expect((err as ServiceError).code).toBe('CONFLICT');
    expect((err as ServiceError).message).toContain('plus de place libre');
    expect((err as ServiceError).message).not.toContain('Seat limit');
  });

  it('erreur Postgres : message generique, jamais le texte de la base', async () => {
    const fake = fakeClient(() => ({ error: null }));
    fake.rpc.mockResolvedValue({
      data: null,
      error: { code: '23505', message: 'duplicate key admin_users_tenant_user_vivant' },
    });
    const err = await createInvitationLinkService(fake.client)
      .acceptLinkInvitation(linkInvitation(), accept)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ServiceError);
    expect((err as ServiceError).code).toBe('INTERNAL');
    expect((err as ServiceError).message).not.toContain('admin_users');
  });
});

describe('deleteFreshOrphanAccount (compte Google cree pour rien)', () => {
  const iat = Date.parse('2026-12-05T10:00:00Z');

  it('compte ne apres le cookie et sans aucune ligne : supprime', async () => {
    const fake = fakeClient(() => ({ count: 0, error: null }));
    expect(
      await createInvitationLinkService(fake.client).deleteFreshOrphanAccount(
        'u-1',
        '2026-12-05T10:01:00Z',
        iat,
      ),
    ).toBe(true);
    expect(fake.deleteUser).toHaveBeenCalledWith('u-1');
  });

  it('compte ne AVANT le cookie : jamais touche', async () => {
    const fake = fakeClient(() => ({ count: 0, error: null }));
    expect(
      await createInvitationLinkService(fake.client).deleteFreshOrphanAccount(
        'u-1',
        '2026-12-05T09:59:00Z',
        iat,
      ),
    ).toBe(false);
    expect(fake.deleteUser).not.toHaveBeenCalled();
  });

  it('compte qui a deja une ligne de membre : jamais touche', async () => {
    const fake = fakeClient(() => ({ count: 1, error: null }));
    expect(
      await createInvitationLinkService(fake.client).deleteFreshOrphanAccount(
        'u-1',
        '2026-12-05T10:01:00Z',
        iat,
      ),
    ).toBe(false);
    expect(fake.deleteUser).not.toHaveBeenCalled();
  });
});
