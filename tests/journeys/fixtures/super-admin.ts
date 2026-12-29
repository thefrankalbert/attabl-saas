import { execFileSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { assertNotProduction, journeyEnv } from './env';
import { ensureAuthUser, getAdmin } from './seed';
import { cookiesDeSession, type SessionCookies } from './session-cookies';

const PLATEFORME = '__platform';

/** Code TOTP (RFC 6238, SHA-1, 30 s, 6 chiffres) du secret base32 donne. */
function codeTotp(secretBase32: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...secretBase32.replace(/=+$/, '').toUpperCase()]
    .map((c) => alphabet.indexOf(c).toString(2).padStart(5, '0'))
    .join('');
  const cle = Buffer.from((bits.match(/.{8}/g) ?? []).map((o) => parseInt(o, 2)));
  const compteur = Buffer.alloc(8);
  compteur.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const h = createHmac('sha1', cle).update(compteur).digest();
  const n = h.readUInt32BE(h[19] & 15) & 0x7fffffff;
  return String(n % 1_000_000).padStart(6, '0');
}

/**
 * Session d'un super administrateur du banc LOCAL, avec un vrai second facteur
 * verifie a l'instant (aal2). Le facteur est approuve en SQL, comme en
 * production: aucune cle d'API n'a le droit de le faire.
 */
export async function sessionSuperAdmin(): Promise<SessionCookies> {
  assertNotProduction();
  const base = process.env.JOURNEY_LOCAL_DB ?? '';
  if (new URL(base).hostname !== '127.0.0.1') throw new Error('base locale attendue');

  const email = `plateforme-${Date.now()}@example.test`;
  const password = randomBytes(18).toString('base64url');
  const userId = await ensureAuthUser(email, password);

  const db = getAdmin();
  const lu = await db.from('tenants').select('id').eq('slug', PLATEFORME).maybeSingle();
  let tenantId = lu.data?.id as string | undefined;
  if (!tenantId) {
    const cree = await db
      .from('tenants')
      .insert({ slug: PLATEFORME, name: 'Plateforme', is_active: true })
      .select('id')
      .single();
    if (cree.error) throw new Error(`restaurant plateforme: ${cree.error.message}`);
    tenantId = cree.data.id as string;
  }
  const { error } = await db.from('admin_users').insert({
    tenant_id: tenantId,
    user_id: userId,
    email,
    full_name: 'Operateur de test',
    postes: [],
    is_super_admin: true,
    is_active: true,
  });
  if (error) throw new Error(`compte super administrateur: ${error.message}`);

  const sb = createClient(journeyEnv.supabaseUrl, journeyEnv.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const connexion = await sb.auth.signInWithPassword({ email, password });
  if (connexion.error) throw new Error(`connexion: ${connexion.error.message}`);
  const facteur = await sb.auth.mfa.enroll({ factorType: 'totp' });
  if (facteur.error) throw new Error(`second facteur: ${facteur.error.message}`);
  const verifie = await sb.auth.mfa.challengeAndVerify({
    factorId: facteur.data.id,
    code: codeTotp(facteur.data.totp.secret),
  });
  if (verifie.error) throw new Error(`code: ${verifie.error.message}`);

  execFileSync('psql', [
    base,
    '-v',
    'ON_ERROR_STOP=1',
    '-q',
    '-c',
    `INSERT INTO private.super_admin_facteurs_approuves (factor_id, user_id)
     SELECT id, user_id FROM auth.mfa_factors WHERE user_id = '${userId}' AND status = 'verified'`,
  ]);

  const { data } = await sb.auth.getSession();
  if (!data.session) throw new Error('session aal2 absente');
  return cookiesDeSession(data.session);
}
