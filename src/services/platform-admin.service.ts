import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from '@/lib/logger';
import { isSubscriptionUsable } from '@/lib/plans/features';
import { RETENTION } from '@/lib/legal/retention';
import type { SubscriptionStatus } from '@/types/billing';
import { FREEZE_REASONS, freezeReasonLabel } from '@/lib/billing/freeze-reason';
import { ServiceError } from './errors';
import { isSeatLimitError, SEAT_LIMIT_PLATFORM_MESSAGE } from './plan-enforcement.service';
import { arreterFacturationStripe, type StripeSubscriptionApi } from './stop-card-billing.service';
import { createMemberSessionService } from './member-session.service';

/**
 * Platform super-admin service (god mode).
 *
 * Pure business logic for the operator-level actions exposed in the Command
 * Center: suspend / soft-delete tenants and ban / soft-delete admin users.
 * Every mutation is reversible (soft-delete) and recorded in
 * `platform_audit_log`, which outlives the tenant it acted on.
 *
 * MUST be called with the service_role admin client (these operations span
 * tenants and bypass RLS by design). Authorization is enforced by the caller
 * via requireSuperAdmin() - this layer assumes the actor is already trusted.
 */

export interface PlatformActor {
  userId: string;
  email?: string;
}

export type PlatformAction =
  | 'create_client'
  | 'resend_activation'
  | 'client_activated'
  | 'suspend_tenant'
  | 'unsuspend_tenant'
  | 'keep_open_tenant'
  /** Journalise mais finalement pas ouvert (etat change entre-temps, erreur). */
  | 'keep_open_tenant_failed'
  | 'soft_delete_tenant'
  | 'stop_card_billing'
  /** Journalise mais Stripe a refuse: la carte n'est pas arretee. */
  | 'stop_card_billing_failed'
  | 'restore_tenant'
  | 'ban_user'
  | 'unban_user'
  | 'soft_delete_user'
  | 'restore_user'
  | 'impersonate_tenant'
  /** Entree en proprietaire virtuel, par la console OU par l'URL directe. */
  | 'tenant_admin_access'
  | 'set_custom_domain';

export interface AuditInput {
  action: PlatformAction;
  targetType: 'tenant' | 'admin_user';
  targetId: string;
  targetLabel?: string | null;
  tenantId?: string | null;
  reason?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface PlatformAdminService {
  suspendTenant(tenantId: string, actor: PlatformActor, reason?: string): Promise<void>;
  /** `open` faux: suspension levee, mais l'abonnement garde le restaurant ferme. */
  unsuspendTenant(tenantId: string, actor: PlatformActor): Promise<{ open: boolean }>;
  /**
   * Audit C-083 (owner decision 2026-11-12): only the platform sets a tenant's
   * custom domain (a restaurant could otherwise claim another's address). The
   * restaurant sends a request from its settings. null removes the domain.
   */
  setCustomDomain(tenantId: string, actor: PlatformActor, domain: string | null): Promise<void>;
  softDeleteTenant(tenantId: string, actor: PlatformActor, reason?: string): Promise<void>;
  /** `open` faux: sorti de la corbeille, mais gele ou suspendu comme avant. */
  restoreTenant(tenantId: string, actor: PlatformActor): Promise<{ open: boolean }>;
  banAdminUser(adminUserId: string, actor: PlatformActor, reason?: string): Promise<void>;
  unbanAdminUser(adminUserId: string, actor: PlatformActor): Promise<void>;
  softDeleteAdminUser(adminUserId: string, actor: PlatformActor, reason?: string): Promise<void>;
  restoreAdminUser(adminUserId: string, actor: PlatformActor): Promise<void>;
  recordImpersonation(tenantId: string, actor: PlatformActor): Promise<void>;
}

/**
 * Write a god-mode action to the platform audit trail. Returns false (and logs
 * loudly) on failure, never throws. Callers that write AFTER their action treat
 * it as fire-and-forget (an audit row must not roll back what already
 * happened); the virtual-owner gate (`trace-proprietaire-virtuel.ts`) writes
 * BEFORE and refuses the write on false.
 * Shared with the client-creation service (platform-client.service.ts).
 */
export async function recordPlatformAudit(
  admin: SupabaseClient,
  actor: PlatformActor,
  input: AuditInput,
): Promise<boolean> {
  const { error } = await admin.from('platform_audit_log').insert({
    actor_user_id: actor.userId,
    actor_email: actor.email ?? null,
    action: input.action,
    target_type: input.targetType,
    target_id: input.targetId,
    target_label: input.targetLabel ?? null,
    tenant_id: input.tenantId ?? null,
    reason: input.reason ?? null,
    metadata: input.metadata ?? null,
  });
  if (error) {
    logger.error('platform_audit_log insert failed', error, {
      action: input.action,
      targetId: input.targetId,
    });
    return false;
  }
  return true;
}

export function createPlatformAdminService(
  admin: SupabaseClient,
  stripe: StripeSubscriptionApi,
): PlatformAdminService {
  /** See recordPlatformAudit. */
  async function audit(actor: PlatformActor, input: AuditInput): Promise<void> {
    await recordPlatformAudit(admin, actor, input);
  }

  async function getTenantLabel(tenantId: string): Promise<{
    name: string;
    slug: string;
    subscription_status: string;
    freeze_reason: string | null;
    suspended_at: string | null;
  }> {
    const { data, error } = await admin
      .from('tenants')
      .select('name, slug, subscription_status, freeze_reason, suspended_at')
      .eq('id', tenantId)
      .maybeSingle();
    if (error) throw new ServiceError('Erreur lors du chargement du restaurant', 'INTERNAL', error);
    if (!data) throw new ServiceError('Restaurant introuvable', 'NOT_FOUND');
    return data;
  }

  /**
   * Un restaurant dont l'abonnement n'est pas utilisable ne se remet pas en
   * service par un geste de suspension.
   *
   * Le statut d'abonnement est une decision de facturation: essai expire,
   * abonnement supprime, impaye, litige, resiliation, pause. La suspension est
   * une decision de plateforme, independante. `unsuspendTenant` et
   * `restoreTenant` ecrivaient `is_active: true` SANS regarder le statut: lever
   * une suspension sur un restaurant qui ne paie plus le remettait donc en
   * service. C'est une fuite de revenu, pas un detail d'ergonomie.
   *
   * ELARGI LE 2026-11-07. La premiere version de cette garde ne refusait que
   * `frozen`, exactement comme la contrainte `tenants_gel_implique_inactif`
   * qu'elle accompagnait. Or `isSubscriptionUsable` n'autorise que `trial`,
   * `active` et `past_due`: un restaurant `cancelled` ou `paused` passait la
   * garde ET la contrainte, et repassait en service depuis la console. La
   * contrainte `tenants_abonnement_inutilisable_implique_inactif` (migration
   * 20261107140000) couvre desormais les trois statuts; cette garde existe pour
   * que l'opérateur lise une phrase qui lui dit quoi faire, plutôt qu'une
   * violation de contrainte brute.
   *
   * La liste des statuts entitlants n'est PAS recopiee ici: elle vit dans
   * `isSubscriptionUsable`. Une seconde table de verite divergerait au premier
   * statut ajoute.
   *
   * Depuis le 2026-12-29, lever une suspension ou sortir de la corbeille n'est
   * plus refuse pour autant: le geste se fait SANS remettre en service. Refuser
   * laissait un restaurant suspendu PUIS gele sans aucune sortie, et un
   * restaurant gele dans la corbeille jusqu'a l'effacement de ses donnees.
   */
  function assertAbonnementUtilisable(
    tenant: { subscription_status: string; freeze_reason: string | null },
    geste: string,
  ): void {
    if (isSubscriptionUsable(tenant.subscription_status as SubscriptionStatus)) return;
    if (tenant.subscription_status === 'frozen') {
      const cause = freezeReasonLabel(tenant.freeze_reason);
      throw new ServiceError(
        `Ce restaurant est gelé${cause ? ` (${cause})` : ''}. Son abonnement doit repartir avant de ${geste}.`,
        'VALIDATION',
      );
    }
    // Un statut inconnu ou absent doit refuser SANS mentir sur la cause. La
    // premiere version annoncait "resilie" pour tout ce qui n'etait pas en
    // pause, y compris un statut vide: l'operateur serait parti chercher une
    // resiliation qui n'existe pas.
    const etat =
      tenant.subscription_status === 'paused'
        ? 'en pause'
        : tenant.subscription_status === 'cancelled'
          ? 'resilie'
          : null;
    throw new ServiceError(
      etat
        ? `L'abonnement de ce restaurant est ${etat}. Remettez d'abord son abonnement en service avant de ${geste}.`
        : `L'abonnement de ce restaurant n'est pas en service (statut: ${tenant.subscription_status || 'inconnu'}). Vérifiez son abonnement avant de ${geste}.`,
      'VALIDATION',
    );
  }

  async function getAdminUserLabel(
    adminUserId: string,
  ): Promise<{ email: string; tenant_id: string; user_id: string | null }> {
    const { data, error } = await admin
      .from('admin_users')
      .select('email, tenant_id, user_id')
      .eq('id', adminUserId)
      .maybeSingle();
    if (error) throw new ServiceError('Erreur lors du chargement du compte', 'INTERNAL', error);
    if (!data) throw new ServiceError('Compte introuvable', 'NOT_FOUND');
    return data;
  }

  /**
   * B78: PostgREST ne leve rien quand un UPDATE ne touche aucune ligne (restaurant
   * supprime entre-temps, compte retire...). Sans ce controle, le geste etait
   * annonce reussi ET journalise dans l'audit alors qu'il n'avait pas eu lieu.
   * Appele AVANT l'audit et la coupure des sessions.
   */
  function assertLigneTouchee(count: number | null, message: string): void {
    if (!count) throw new ServiceError(message, 'CONFLICT');
  }

  // A-04: retirer l'acces d'un membre coupe aussi sa session (meilleur effort,
  // journalise par le service; ne defait jamais le retrait deja ecrit).
  async function revokeSessions(target: { tenant_id: string; user_id: string | null }) {
    if (!target.user_id) return;
    await createMemberSessionService(admin).revokeSessionsAfterRemoval(
      target.tenant_id,
      target.user_id,
    );
  }

  return {
    async suspendTenant(tenantId, actor, reason) {
      const label = await getTenantLabel(tenantId);
      const { error, count } = await admin
        .from('tenants')
        .update(
          {
            is_active: false,
            suspended_at: new Date().toISOString(),
            suspended_by: actor.userId,
            suspend_reason: reason ?? null,
          },
          { count: 'exact' },
        )
        .eq('id', tenantId)
        .is('deleted_at', null);
      if (error) throw new ServiceError('Échec de la suspension', 'INTERNAL', error);
      assertLigneTouchee(count, 'Ce restaurant est supprimé: il ne peut pas être suspendu.');
      await audit(actor, {
        action: 'suspend_tenant',
        targetType: 'tenant',
        targetId: tenantId,
        targetLabel: `${label.name} (${label.slug})`,
        tenantId,
        reason,
      });
    },

    async setCustomDomain(tenantId, actor, domain) {
      const label = await getTenantLabel(tenantId);
      const { error, count } = await admin
        .from('tenants')
        .update({ custom_domain: domain }, { count: 'exact' })
        .eq('id', tenantId)
        .is('deleted_at', null);
      if (error) {
        if (error.code === '23505') {
          throw new ServiceError(
            'Ce domaine est déjà utilisé par un autre restaurant',
            'CONFLICT',
            error,
          );
        }
        throw new ServiceError("Échec de l'enregistrement du domaine", 'INTERNAL', error);
      }
      assertLigneTouchee(count, 'Ce restaurant est supprimé: son domaine ne peut pas changer.');
      await audit(actor, {
        action: 'set_custom_domain',
        targetType: 'tenant',
        targetId: tenantId,
        targetLabel: `${label.name} (${label.slug})`,
        tenantId,
        reason: domain ?? 'domaine retire',
      });
    },

    async unsuspendTenant(tenantId, actor) {
      const label = await getTenantLabel(tenantId);
      const open = isSubscriptionUsable(label.subscription_status as SubscriptionStatus);
      // Gele sans etre suspendu: il n'y a rien a lever, le refus dit quoi faire.
      if (!label.suspended_at) assertAbonnementUtilisable(label, 'réactiver ce restaurant');
      const { error, count } = await admin
        .from('tenants')
        .update(
          {
            is_active: open,
            suspended_at: null,
            suspended_by: null,
            suspend_reason: null,
          },
          { count: 'exact' },
        )
        .eq('id', tenantId)
        .is('deleted_at', null);
      if (error) throw new ServiceError('Échec de la réactivation', 'INTERNAL', error);
      assertLigneTouchee(
        count,
        'Ce restaurant est supprimé: restaurez-le au lieu de le réactiver.',
      );
      await audit(actor, {
        action: 'unsuspend_tenant',
        targetType: 'tenant',
        targetId: tenantId,
        targetLabel: `${label.name} (${label.slug})`,
        tenantId,
        metadata: { open },
      });
      return { open };
    },

    async softDeleteTenant(tenantId, actor, reason) {
      const label = await getTenantLabel(tenantId);
      // Carte d'abord, fermeture ensuite: un echec chez Stripe laisse tout intact.
      const { data: card, error: cardError } = await admin
        .from('tenants')
        .select('id, deleted_at, stripe_customer_id, stripe_subscription_id')
        .eq('id', tenantId)
        .maybeSingle();
      if (cardError || !card) {
        throw new ServiceError('Échec de la suppression', 'INTERNAL', cardError);
      }
      const hasCard = Boolean(card.stripe_subscription_id);
      if (!card.deleted_at) {
        // Trace AVANT l'appel: si la fermeture echoue ensuite, la carte est deja
        // arretee et rien d'autre ne le dirait.
        const trace = (action: 'stop_card_billing' | 'stop_card_billing_failed') =>
          audit(actor, {
            action,
            targetType: 'tenant',
            targetId: tenantId,
            targetLabel: `${label.name} (${label.slug})`,
            tenantId,
            metadata: { stripe_subscription_id: card.stripe_subscription_id },
          });
        if (hasCard) await trace('stop_card_billing');
        try {
          await arreterFacturationStripe(stripe, card);
        } catch (err) {
          if (hasCard) await trace('stop_card_billing_failed');
          throw err;
        }
      }
      const { error, count } = await admin
        .from('tenants')
        .update(
          {
            deleted_at: new Date().toISOString(),
            deleted_by: actor.userId,
            is_active: false,
            // La carte est arretee: le dire tout de suite, sans attendre Stripe.
            // Sinon une restauration rouvrirait un restaurant que rien ne paie.
            ...(hasCard &&
              label.subscription_status !== 'frozen' && {
                subscription_status: 'frozen',
                freeze_reason: FREEZE_REASONS.SUBSCRIPTION_DELETED,
                stripe_subscription_id: null,
              }),
          },
          { count: 'exact' },
        )
        .eq('id', tenantId)
        .is('deleted_at', null);
      if (error) throw new ServiceError('Échec de la suppression', 'INTERNAL', error);
      assertLigneTouchee(count, 'Ce restaurant est déjà supprimé.');
      await audit(actor, {
        action: 'soft_delete_tenant',
        targetType: 'tenant',
        targetId: tenantId,
        targetLabel: `${label.name} (${label.slug})`,
        tenantId,
        reason,
      });
    },

    async restoreTenant(tenantId, actor) {
      const label = await getTenantLabel(tenantId);
      // Il revient comme il etait: gele ou suspendu, il sort de la corbeille ferme.
      const open =
        isSubscriptionUsable(label.subscription_status as SubscriptionStatus) &&
        !label.suspended_at;
      // Passe le delai de grace de la politique de conservation, les donnees
      // personnelles du restaurant sont (ou vont etre) anonymisées: le remettre en
      // service donnerait un compte vide et des membres sans adresse. La garde
      // porte sur la DATE de suppression, pas seulement sur `anonymized_at`: le
      // cron peut ne pas avoir encore tourne.
      const { data: cycle, error: erreurCycle } = await admin
        .from('tenants')
        .select('deleted_at, anonymized_at')
        .eq('id', tenantId)
        .maybeSingle();
      if (erreurCycle) throw new ServiceError('Échec de la restauration', 'INTERNAL', erreurCycle);
      const limite = new Date(
        Date.now() - RETENTION.closedTenantAnonymizeDays * 24 * 60 * 60 * 1000,
      ).toISOString();
      const refus = () =>
        new ServiceError(
          'Ce restaurant a été supprimé depuis trop longtemps: ses données sont anonymisées, il ne peut plus être restauré',
          'CONFLICT',
        );
      if (
        cycle?.anonymized_at ||
        (cycle?.deleted_at && new Date(cycle.deleted_at) < new Date(limite))
      )
        throw refus();

      // L'ecriture rejoue la garde (course avec le cron entre la lecture et ici):
      // zero ligne touchee = le cron est passe entre-temps.
      const { error, count } = await admin
        .from('tenants')
        .update(
          {
            deleted_at: null,
            deleted_by: null,
            is_active: open,
          },
          { count: 'exact' },
        )
        .eq('id', tenantId)
        .is('anonymized_at', null)
        .or(`deleted_at.is.null,deleted_at.gte.${limite}`);
      if (error) throw new ServiceError('Échec de la restauration', 'INTERNAL', error);
      if (count === 0) throw refus();
      await audit(actor, {
        action: 'restore_tenant',
        targetType: 'tenant',
        targetId: tenantId,
        targetLabel: `${label.name} (${label.slug})`,
        tenantId,
        metadata: { open },
      });
      return { open };
    },

    async banAdminUser(adminUserId, actor, reason) {
      const target = await getAdminUserLabel(adminUserId);
      const { error, count } = await admin
        .from('admin_users')
        .update(
          {
            is_active: false,
            banned_at: new Date().toISOString(),
            banned_by: actor.userId,
            ban_reason: reason ?? null,
          },
          { count: 'exact' },
        )
        .eq('id', adminUserId)
        .is('deleted_at', null);
      if (error) throw new ServiceError('Échec du bannissement', 'INTERNAL', error);
      assertLigneTouchee(count, 'Ce compte est supprimé: il ne peut pas être bloqué.');
      await revokeSessions(target);
      await audit(actor, {
        action: 'ban_user',
        targetType: 'admin_user',
        targetId: adminUserId,
        targetLabel: target.email,
        tenantId: target.tenant_id,
        reason,
      });
    },

    async unbanAdminUser(adminUserId, actor) {
      const target = await getAdminUserLabel(adminUserId);
      // B77: seul un blocage PLATEFORME (banned_at) se leve ici. Un membre que
      // son restaurant a desactive (is_active = false, sans banned_at) reste
      // desactive: c'est au restaurant de le reactiver. `count` dit si une
      // ligne a ete touchee (PostgREST ne leve rien sur zero ligne).
      const { error, count } = await admin
        .from('admin_users')
        .update(
          {
            is_active: true,
            banned_at: null,
            banned_by: null,
            ban_reason: null,
          },
          { count: 'exact' },
        )
        .eq('id', adminUserId)
        .is('deleted_at', null)
        .not('banned_at', 'is', null);
      // B75: la place a pu etre reprise pendant le blocage.
      if (isSeatLimitError(error)) {
        throw new ServiceError(SEAT_LIMIT_PLATFORM_MESSAGE, 'CONFLICT', error);
      }
      if (error) throw new ServiceError('Échec du debannissement', 'INTERNAL', error);
      assertLigneTouchee(
        count,
        "Ce compte n'est pas bloqué par la plateforme. S'il est désactivé, c'est son restaurant qui peut le réactiver.",
      );
      await audit(actor, {
        action: 'unban_user',
        targetType: 'admin_user',
        targetId: adminUserId,
        targetLabel: target.email,
        tenantId: target.tenant_id,
      });
    },

    async softDeleteAdminUser(adminUserId, actor, reason) {
      const target = await getAdminUserLabel(adminUserId);
      const { error, count } = await admin
        .from('admin_users')
        .update(
          {
            deleted_at: new Date().toISOString(),
            deleted_by: actor.userId,
            is_active: false,
          },
          { count: 'exact' },
        )
        .eq('id', adminUserId)
        .is('deleted_at', null);
      if (error) throw new ServiceError('Échec de la suppression du compte', 'INTERNAL', error);
      assertLigneTouchee(count, 'Ce compte est déjà supprimé.');
      await revokeSessions(target);
      await audit(actor, {
        action: 'soft_delete_user',
        targetType: 'admin_user',
        targetId: adminUserId,
        targetLabel: target.email,
        tenantId: target.tenant_id,
        reason,
      });
    },

    async restoreAdminUser(adminUserId, actor) {
      const target = await getAdminUserLabel(adminUserId);
      // Restore must return the account to a fully clean state: clearing
      // deleted_* alone but leaving banned_* would resurrect a member who is
      // active (dashboard access granted) yet still labelled "banned" in the
      // console - a contradictory state. Clear the ban metadata too.
      const { error, count } = await admin
        .from('admin_users')
        .update(
          {
            deleted_at: null,
            deleted_by: null,
            banned_at: null,
            banned_by: null,
            ban_reason: null,
            is_active: true,
          },
          { count: 'exact' },
        )
        .eq('id', adminUserId);
      if (isSeatLimitError(error)) {
        throw new ServiceError(SEAT_LIMIT_PLATFORM_MESSAGE, 'CONFLICT', error);
      }
      if (error) throw new ServiceError('Échec de la restauration du compte', 'INTERNAL', error);
      assertLigneTouchee(count, 'Ce compte est introuvable.');
      await audit(actor, {
        action: 'restore_user',
        targetType: 'admin_user',
        targetId: adminUserId,
        targetLabel: target.email,
        tenantId: target.tenant_id,
      });
    },

    async recordImpersonation(tenantId, actor) {
      const label = await getTenantLabel(tenantId);
      await audit(actor, {
        action: 'impersonate_tenant',
        targetType: 'tenant',
        targetId: tenantId,
        targetLabel: `${label.name} (${label.slug})`,
        tenantId,
      });
    },
  };
}
