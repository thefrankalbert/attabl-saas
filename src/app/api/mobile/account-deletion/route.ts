import { NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import { createClient } from '@supabase/supabase-js';
import { isMfaSatisfied, isRecentSignIn } from '@/lib/auth/mfa-assurance';
import { createAdminClient } from '@/lib/supabase/admin';
import { stripe } from '@/lib/stripe/server';
import { adminResetLimiter } from '@/lib/rate-limit';
import { CACHE_TAG_TENANT_DOMAIN, tenantConfigTag } from '@/lib/cache-tags';
import { mobileAccountDeletionSchema } from '@/lib/validations/account-deletion.schema';
import {
  accountDeletionErrorCode,
  createAccountDeletionService,
  type AccountDeletionErrorCode,
} from '@/services/account-deletion.service';
import { ServiceError } from '@/services/errors';
import { logger } from '@/lib/logger';
import { revokeAppleAuthorization } from '@/lib/auth/apple-revocation';

/**
 * Suppression de compte depuis l'application iOS Atfood (Apple 5.1.1(v)).
 *
 * Meme chemin que l'action web (src/app/actions/account-deletion.ts): meme
 * service, memes gardes, memes codes. Seules differences: l'identite vient du
 * jeton `Authorization: Bearer <access_token Supabase>` (pas de cookie), et le
 * restaurant du proprietaire vient du corps (`tenantSlug`), le service
 * verifiant en base que ce compte en est bien proprietaire.
 *
 * Corps: {"kind":"owner"|"staff","tenantSlug":string (owner),"confirmation":string,
 *   "appleAuthorizationCode":string (staff, compte lie a Apple)}
 * Reponses: 200 {"status":"deleted"}; sinon {"error": code} avec
 *   invalid 400, forbidden 403, mismatch 422, ownerMustClose 409,
 *   rateLimited 429, failed 500.
 * forbidden couvre aussi: compte avec facteur hors aal2, et jeton dont la
 *   derniere authentification (claim `amr`) date de plus de 5 minutes.
 *
 * Compte lie a Apple: l'appel `staff` (celui qui efface le compte) exige le
 * code d'autorisation de la reconfirmation Apple (403 sinon); l'autorisation
 * est revoquee par le service juste avant l'effacement. Le code est ignore
 * pour `owner` et pour un compte sans identite Apple.
 */

const STATUS: Record<AccountDeletionErrorCode, number> = {
  invalid: 400,
  forbidden: 403,
  mismatch: 422,
  ownerMustClose: 409,
  rateLimited: 429,
  failed: 500,
};

function refus(error: AccountDeletionErrorCode) {
  return NextResponse.json({ error }, { status: STATUS[error] });
}

function bearerToken(header: string | null): string | null {
  const match = header?.match(/^Bearer\s+(\S+)$/i);
  return match ? match[1] : null;
}

export async function POST(request: Request) {
  const token = bearerToken(request.headers.get('authorization'));
  if (!token) return refus('forbidden');

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return refus('invalid');
  }
  const parsed = mobileAccountDeletionSchema.safeParse(body);
  if (!parsed.success) return refus('invalid');
  const { kind, tenantSlug, confirmation, appleAuthorizationCode } = parsed.data;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    logger.error('Suppression de compte mobile: configuration Supabase absente');
    return refus('failed');
  }
  // Client lie au jeton de l'appelant, sans session stockee.
  const supabase = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser(token);
  if (authError || !user) return refus('forbidden');
  if (!(await isMfaSatisfied(supabase, user, token))) return refus('forbidden');
  // K7.13: l'app se reconnecte (puis code TOTP) juste avant l'appel; un jeton
  // dont la derniere preuve d'identite a plus de 5 minutes est refuse.
  if (!(await isRecentSignIn(supabase, token))) return refus('forbidden');

  // `id` (jamais `identity_id`, l'UUID interne) = `sub` Apple.
  const appleSubs = (user.identities ?? []).filter((i) => i.provider === 'apple').map((i) => i.id);
  if (kind === 'staff' && appleSubs.length && !appleAuthorizationCode) return refus('forbidden');

  // Meme compartiment que l'action web: 3 essais par heure et par COMPTE.
  const { success: allowed } = await adminResetLimiter.check(`account-deletion:${user.id}`);
  if (!allowed) return refus('rateLimited');

  const service = createAccountDeletionService({ admin: createAdminClient(), stripe });
  try {
    if (kind === 'owner' && tenantSlug) {
      await service.closeOwnerRestaurant({
        userId: user.id,
        tenantSlug,
        confirmation,
        channel: 'ios',
      });
      revalidateTag(tenantConfigTag(tenantSlug), 'max');
      revalidateTag(CACHE_TAG_TENANT_DOMAIN, 'max');
    } else if (kind === 'staff') {
      await service.deleteStaffAccount({
        userId: user.id,
        confirmation,
        channel: 'ios',
        ...(appleSubs.length &&
          appleAuthorizationCode && {
            avantEffacement: () =>
              revokeAppleAuthorization({ code: appleAuthorizationCode, expectedSubs: appleSubs }),
          }),
      });
    } else {
      // Proprietaire sans restaurant: jamais de repli sur le compte entier.
      return refus('invalid');
    }
  } catch (err) {
    if (!(err instanceof ServiceError)) {
      logger.error('Suppression de compte mobile: erreur inattendue', err, {
        userId: user.id,
        kind,
      });
    }
    return refus(accountDeletionErrorCode(err));
  }

  return NextResponse.json({ status: 'deleted' });
}
