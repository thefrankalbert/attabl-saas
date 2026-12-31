import type { useTranslations } from 'next-intl';
import {
  actionSetTenantCustomDomain,
  actionSoftDeleteTenant,
  actionSuspendTenant,
} from '@/app/actions/platform-admin';
import type { PlatformTenantRow } from '@/types/platform-admin.types';
import type { ConfirmActionState } from './ConfirmActionDialog';

export type ActionResult = {
  success?: boolean;
  error?: string;
  code?: string;
  stillClosed?: boolean;
};
export type RunAction = (fn: () => Promise<ActionResult>) => void;

/** Les confirmations d'un restaurant, les memes depuis la liste et depuis les echeances. */
export function tenantConfirms(
  t: ReturnType<typeof useTranslations<'admin.platform'>>,
  run: RunAction,
) {
  return {
    domain: (tn: PlatformTenantRow): ConfirmActionState => ({
      title: t('domainTitle', { name: tn.name }),
      description: t('domainDesc'),
      confirmLabel: t('domainSave'),
      withReason: true,
      reasonLabel: t('domainLabel'),
      reasonPlaceholder: tn.custom_domain ?? 'menu.monresto.com',
      onConfirm: (domain) => run(() => actionSetTenantCustomDomain(tn.id, domain ?? '')),
    }),
    suspend: (tn: PlatformTenantRow): ConfirmActionState => ({
      title: t('confirmSuspendTitle'),
      description: [
        t('confirmSuspendDesc', { name: tn.name }),
        tn.stripe_subscription_id && t('cardSuspendWarning'),
      ]
        .filter(Boolean)
        .join(' '),
      confirmLabel: t('actionSuspend'),
      destructive: true,
      withReason: true,
      onConfirm: (reason) => run(() => actionSuspendTenant(tn.id, reason)),
    }),
    remove: (tn: PlatformTenantRow): ConfirmActionState => ({
      title: t('confirmDeleteTitle'),
      description: [
        t('confirmDeleteDesc', { name: tn.name }),
        tn.stripe_subscription_id && t('cardDeleteWarning'),
      ]
        .filter(Boolean)
        .join(' '),
      confirmLabel: t('actionDelete'),
      destructive: true,
      withReason: true,
      requireText: tn.name,
      onConfirm: (reason) => run(() => actionSoftDeleteTenant(tn.id, reason)),
    }),
  };
}
