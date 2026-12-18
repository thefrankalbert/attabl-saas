'use client';

import { usePermissions } from '@/hooks/usePermissions';
import { HugeiconsIcon } from '@hugeicons/react';
import { SecurityBlockIcon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import type { PermissionRequirement } from '@/lib/permissions';

// --- Types ----------------------------------------------

interface RoleGuardProps {
  /** Droit EFFECTIF requis (meme resolution que le serveur). */
  permission?: PermissionRequirement;
  /** Acte reserve au proprietaire du restaurant. */
  ownerOnly?: boolean;
  /** Custom fallback UI (defaults to AccessDenied) */
  fallback?: React.ReactNode;
  children: React.ReactNode;
}

// --- Access Denied UI -----------------------------------

function AccessDenied() {
  const t = useTranslations('permissions');

  return (
    <div className="flex flex-col items-center justify-center py-20 px-4 text-center">
      <div className="p-4 bg-app-elevated rounded-xl mb-4">
        <HugeiconsIcon
          icon={SecurityBlockIcon}
          size={20}
          strokeWidth={1.5}
          className="text-app-text-muted"
        />
      </div>
      <h2 className="text-lg font-semibold text-app-text mb-1">{t('accessDenied')}</h2>
      <p className="text-sm text-app-text-secondary max-w-sm">{t('noAccessHint')}</p>
    </div>
  );
}

// --- Component ------------------------------------------

export default function RoleGuard({ permission, ownerOnly, fallback, children }: RoleGuardProps) {
  const { isOwner, can } = usePermissions();

  if (ownerOnly && !isOwner) {
    return <>{fallback ?? <AccessDenied />}</>;
  }

  // Check effective permission
  if (permission && !can(permission)) {
    return <>{fallback ?? <AccessDenied />}</>;
  }

  return <>{children}</>;
}
