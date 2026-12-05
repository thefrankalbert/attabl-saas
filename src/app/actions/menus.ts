'use server';

import { revalidateTag } from 'next/cache';
import { CACHE_TAG_MENUS } from '@/lib/cache-tags';
import {
  createMenuSchema,
  reorderMenusSchema,
  updateMenuSchema,
} from '@/lib/validations/menu.schema';
import '@/lib/validations/zod-fr-error-map';
import { createMenuService } from '@/services/menu.service';
import { getStorageCleanup } from '@/services/storage-cleanup.service';
import { createPlanEnforcementService } from '@/services/plan-enforcement.service';
import { createAuditService } from '@/services/audit.service';
import { createAdminClient } from '@/lib/supabase/admin';
import { ServiceError } from '@/services/errors';
import { getAuthenticatedUserForTenant, AuthError } from '@/lib/auth/get-session';
import { assertTenantServing, TenantLockedError } from '@/lib/billing/assert-tenant-serving';

type ActionResponse = {
  success?: boolean;
  error?: string;
  data?: unknown;
};

/**
 * SECURITY: Authenticates user and verifies tenant membership + droit `menu.edit`.
 * tenantId is verified against the session (IDOR prevention).
 */
async function checkMenuPermissions(tenantId: string) {
  try {
    // `menu.edit` decide seule: une liste de postes ici annulait le droit que
    // le proprietaire accorde dans /settings/permissions.
    const { user, supabase, postes } = await getAuthenticatedUserForTenant(tenantId, 'menu.edit');
    // Coupure du restaurant: toute action de ce fichier est une ecriture.
    await assertTenantServing(tenantId);
    // Journal d'audit: tous les postes de l'auteur (cumul), separes par '+'.
    return { error: null, supabase, user, postesLabel: postes.join('+') };
  } catch (err) {
    // Avant AuthError: un restaurant coupe n'a pas un probleme de permission,
    // et le message generique ci-dessous l'enverrait chercher un droit manquant.
    if (err instanceof TenantLockedError) {
      return { error: err.message, supabase: null, user: null, postesLabel: undefined };
    }
    if (err instanceof AuthError) {
      if (err.status === 401)
        return { error: 'Non authentifie', supabase: null, user: null, postesLabel: undefined };
      return {
        error: 'Permissions insuffisantes',
        supabase: null,
        user: null,
        postesLabel: undefined,
      };
    }
    return {
      error: 'Permissions insuffisantes',
      supabase: null,
      user: null,
      postesLabel: undefined,
    };
  }
}

/**
 * Create a new menu (carte).
 */
export async function actionCreateMenu(
  tenantId: string,
  formData: {
    name: string;
    name_en?: string;
    description?: string;
    description_en?: string;
    venue_id?: string | null;
    parent_menu_id?: string | null;
    image_url?: string;
    is_active?: boolean;
    is_transversal_menu?: boolean;
    display_order?: number;
  },
): Promise<ActionResponse> {
  const { error: permError, supabase, user, postesLabel } = await checkMenuPermissions(tenantId);
  if (permError || !supabase) return { error: permError || 'Erreur serveur' };

  // Validate input
  const parsed = createMenuSchema.safeParse(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message || 'Données invalides' };
  }

  try {
    // Check plan limits
    const { data: tenant, error: tenantError } = await supabase
      .from('tenants')
      .select(
        'id, name, slug, is_active, created_at, subscription_plan, subscription_status, trial_ends_at',
      )
      .eq('id', tenantId)
      .single();

    // Fail closed: a failed tenant read must not silently skip plan enforcement.
    if (tenantError) {
      return { error: 'Erreur serveur' };
    }

    if (tenant) {
      const enforcement = createPlanEnforcementService(supabase);
      await enforcement.canAddMenu(tenant);
    }

    const menuService = createMenuService(supabase);
    const menu = await menuService.createMenu(tenantId, parsed.data);

    // Fire-and-forget audit log
    const audit = createAuditService(createAdminClient(), {
      tenantId,
      userId: user?.id,
      userEmail: user?.email ?? undefined,
      userRole: postesLabel,
    });
    audit.log({
      action: 'create',
      entityType: 'menu',
      entityId: (menu as { id: string }).id,
      newData: parsed.data,
    });

    revalidateTag(CACHE_TAG_MENUS, 'max');
    return { success: true, data: menu };
  } catch (err) {
    if (err instanceof ServiceError) {
      return { error: err.message };
    }
    return { error: 'Erreur lors de la création de la carte' };
  }
}

/**
 * Update an existing menu.
 */
export async function actionUpdateMenu(
  tenantId: string,
  formData: {
    id: string;
    name?: string;
    name_en?: string;
    description?: string;
    description_en?: string;
    venue_id?: string | null;
    parent_menu_id?: string | null;
    image_url?: string;
    is_active?: boolean;
    is_transversal_menu?: boolean;
    display_order?: number;
  },
): Promise<ActionResponse> {
  const { error: permError, supabase, user, postesLabel } = await checkMenuPermissions(tenantId);
  if (permError || !supabase) return { error: permError || 'Erreur serveur' };

  const parsed = updateMenuSchema.safeParse(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message || 'Données invalides' };
  }

  try {
    const menuService = createMenuService(supabase);
    const cleanup = getStorageCleanup();
    const previousImages =
      parsed.data.image_url !== undefined
        ? await cleanup.imageUrlsOf('menus', parsed.data.id, tenantId)
        : [];
    const menu = await menuService.updateMenu(tenantId, parsed.data);
    if (parsed.data.image_url !== undefined) await cleanup.release(tenantId, previousImages);

    // Fire-and-forget audit log
    const audit = createAuditService(createAdminClient(), {
      tenantId,
      userId: user?.id,
      userEmail: user?.email ?? undefined,
      userRole: postesLabel,
    });
    audit.log({
      action: 'update',
      entityType: 'menu',
      entityId: parsed.data.id,
      newData: parsed.data,
    });

    revalidateTag(CACHE_TAG_MENUS, 'max');
    return { success: true, data: menu };
  } catch (err) {
    if (err instanceof ServiceError) {
      return { error: err.message };
    }
    return { error: 'Erreur lors de la mise à jour de la carte' };
  }
}

/**
 * Delete a menu.
 */
export async function actionDeleteMenu(tenantId: string, menuId: string): Promise<ActionResponse> {
  const { error: permError, supabase, user, postesLabel } = await checkMenuPermissions(tenantId);
  if (permError || !supabase) return { error: permError || 'Erreur serveur' };

  try {
    const menuService = createMenuService(supabase);
    const cleanup = getStorageCleanup();
    const previousImages = await cleanup.imageUrlsOf('menus', menuId, tenantId);
    await menuService.deleteMenu(menuId, tenantId);
    await cleanup.release(tenantId, previousImages);

    // Fire-and-forget audit log
    const audit = createAuditService(createAdminClient(), {
      tenantId,
      userId: user?.id,
      userEmail: user?.email ?? undefined,
      userRole: postesLabel,
    });
    audit.log({ action: 'delete', entityType: 'menu', entityId: menuId });

    revalidateTag(CACHE_TAG_MENUS, 'max');
    return { success: true };
  } catch (err) {
    if (err instanceof ServiceError) {
      return { error: err.message };
    }
    return { error: 'Erreur lors de la suppression de la carte' };
  }
}

/**
 * Reorder menus.
 */
export async function actionReorderMenus(
  tenantId: string,
  orderedIds: string[],
): Promise<ActionResponse> {
  const parsedIds = reorderMenusSchema.safeParse(orderedIds);
  if (!parsedIds.success) return { error: 'Invalid input' };

  const { error: permError, supabase } = await checkMenuPermissions(tenantId);
  if (permError || !supabase) return { error: permError || 'Erreur serveur' };

  try {
    const menuService = createMenuService(supabase);
    await menuService.reorderMenus(tenantId, parsedIds.data);

    revalidateTag(CACHE_TAG_MENUS, 'max');
    return { success: true };
  } catch (err) {
    if (err instanceof ServiceError) {
      return { error: err.message };
    }
    return { error: 'Erreur lors du réordonnancement' };
  }
}
