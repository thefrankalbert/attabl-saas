import { revalidateTag, revalidatePath } from 'next/cache';
import { CACHE_TAG_MENUS } from '@/lib/cache-tags';
import { getAuthenticatedUser, AuthError } from '@/lib/auth/get-session';
import { NextResponse } from 'next/server';
import { revalidateMenuLimiter, getClientIp } from '@/lib/rate-limit';
import { verifyOrigin } from '@/lib/csrf';
import { isSuperAdmin } from '@/lib/auth/require-super-admin';
import { verifierSessionPlateforme } from '@/lib/auth/session-plateforme';

export async function POST(request: Request) {
  const originErr = verifyOrigin(request);
  if (originErr) return originErr;

  const ip = getClientIp(request);
  const { success: allowed } = await revalidateMenuLimiter.check(ip);
  if (!allowed) {
    return NextResponse.json(
      { error: 'Trop de requêtes. Réessayez plus tard.' },
      { status: 429, headers: { 'Retry-After': '60' } },
    );
  }

  let user: { id: string };
  let supabase: Awaited<ReturnType<typeof getAuthenticatedUser>>['supabase'];
  try {
    ({ user, supabase } = await getAuthenticatedUser());
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  let slug: string | undefined;
  try {
    const body = (await request.json()) as unknown;
    if (body && typeof body === 'object' && 'slug' in body) {
      const s = (body as Record<string, unknown>).slug;
      if (typeof s === 'string' && s.length > 0 && s.length < 100) slug = s;
    }
  } catch {
    // body is optional
  }

  if (!slug) {
    // Sans slug, la route vide le cache de TOUTES les cartes: reserve a un
    // membre vivant d'au moins un restaurant, pas a n'importe quel compte.
    const { data: anyMembership } = await supabase
      .from('admin_users')
      .select('tenant_id')
      .eq('user_id', user.id)
      .eq('is_active', true)
      .is('deleted_at', null)
      .limit(1)
      .maybeSingle();
    if (!anyMembership) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
  }
  if (slug) {
    // IDOR guard: only a member (or super_admin) of the slug's tenant may
    // revalidate that tenant's public ISR pages. Without this any authenticated
    // user could bust an arbitrary tenant's menu cache.
    const { data: tenant } = await supabase
      .from('tenants')
      .select('id')
      .eq('slug', slug)
      .maybeSingle();
    if (!tenant) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const { data: membership } = await supabase
      .from('admin_users')
      .select('tenant_id')
      .eq('user_id', user.id)
      .eq('tenant_id', tenant.id)
      .eq('is_active', true)
      .is('deleted_at', null)
      .limit(1)
      .maybeSingle();
    // Non membre = acces de super administrateur: meme garde que partout
    // (`isSuperAdmin` filtre is_active ET deleted_at, N3 du test d'intrusion),
    // avec une session de plateforme conforme (aal2, facteurs approuves, code
    // de moins de 12 h).
    if (
      !membership &&
      !(
        (await isSuperAdmin(supabase, user.id)) &&
        (await verifierSessionPlateforme(supabase, user)).ok
      )
    ) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    revalidateTag(CACHE_TAG_MENUS, 'max');
    revalidatePath(`/sites/${slug}`);
    revalidatePath(`/sites/${slug}/menu`);
  } else {
    revalidateTag(CACHE_TAG_MENUS, 'max');
  }
  return NextResponse.json({ revalidated: true });
}
