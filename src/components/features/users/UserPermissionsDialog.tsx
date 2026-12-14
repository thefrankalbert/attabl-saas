'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { Loading03Icon, RotateLeft01Icon, Tick02Icon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import AdminModal from '@/components/admin/AdminModal';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { DialogFooter } from '@/components/ui/dialog';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from '@/components/ui/field';
import { useToast } from '@/components/ui/use-toast';
import { actionUpdateAdminUser } from '@/app/actions/admin';
import {
  LIMITED_HINT_KEYS,
  PERMISSION_CATEGORIES,
  PERMISSIONS_WITH_NOTE,
  nextOverride,
  permissionLabelKey,
} from '@/lib/permission-catalogue-ui';
import { permissionLevel, type PosteOverrides } from '@/lib/permissions';
import {
  PERMISSION_CODES,
  type PermissionCode,
  type PermissionLevel,
  type PermissionMap,
} from '@/types/permission.types';
import type { AdminUser } from '@/types/admin.types';

interface UserPermissionsDialogProps {
  user: AdminUser;
  tenantId: string;
  /** Reglages du restaurant par poste: la base avant le reglage par personne. */
  posteOverrides: PosteOverrides;
  onClose: () => void;
  onSaved: () => void;
}

/**
 * Per-user permission override editor. Mount it with a `key={user.id}` so it
 * remounts (and re-reads permission_overrides) per user - no prop-syncing effect.
 */
export default function UserPermissionsDialog({
  user,
  tenantId,
  posteOverrides,
  onClose,
  onSaved,
}: UserPermissionsDialogProps) {
  const t = useTranslations('permissions');
  const tc = useTranslations('common');
  const { toast } = useToast();

  // Per-user diffs only (keys constrained to known codes).
  const [overrides, setOverrides] = useState<PermissionMap>(() => {
    const initial: PermissionMap = {};
    const current = user.permission_overrides ?? {};
    for (const code of PERMISSION_CODES) {
      if (typeof current[code] === 'boolean') {
        initial[code] = current[code];
      }
    }
    return initial;
  });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const savedOnceRef = useRef(false);
  const overridesRef = useRef<PermissionMap>(overrides);
  const pendingRef = useRef<PermissionMap | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Persist the whole permission_overrides map (replaced wholesale; null =
  // follow the postes). Toast on success AND on error, plus the inline status: the
  // inline "Enregistre" alone went unnoticed (verification test 2026-11-24).
  const persist = useCallback(
    async (next: PermissionMap): Promise<boolean> => {
      setSaving(true);
      try {
        const res = await actionUpdateAdminUser(tenantId, user.id, {
          permission_overrides: Object.keys(next).length > 0 ? next : null,
        });
        if (res.error) {
          toast({ title: res.error, variant: 'destructive' });
          return false;
        }
        savedOnceRef.current = true;
        setSaved(true);
        toast({ title: t('saved') });
        return true;
      } catch {
        toast({ title: tc('error'), variant: 'destructive' });
        return false;
      } finally {
        setSaving(false);
      }
    },
    [tenantId, user.id, toast, tc, t],
  );

  // Auto-save: debounce rapid toggles into a single write (matches the per-role
  // matrix in PermissionsClient - no easy-to-miss Save button).
  const scheduleSave = useCallback(
    (next: PermissionMap) => {
      pendingRef.current = next;
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        const toSave = pendingRef.current;
        pendingRef.current = null;
        timerRef.current = null;
        if (toSave) void persist(toSave);
      }, 500);
    },
    [persist],
  );

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  // Ce que les POSTES du membre donnent dans ce restaurant, sans son reglage
  // par personne (cumul: le niveau le plus haut entre ses postes).
  const baselineLevel = useCallback(
    (perm: PermissionCode): PermissionLevel | null =>
      permissionLevel({ postes: user.postes ?? [] }, perm, posteOverrides),
    [posteOverrides, user.postes],
  );
  // Le reglage par personne est booleen: seul le droit entier compte comme "oui".
  const baseline = useCallback(
    (perm: PermissionCode): boolean => baselineLevel(perm) === 'full',
    [baselineLevel],
  );

  const effective = useCallback(
    (perm: PermissionCode): boolean => {
      const own = overrides[perm];
      return own !== undefined ? own : baseline(perm);
    },
    [overrides, baseline],
  );

  const handleToggle = useCallback(
    (perm: PermissionCode) => {
      const next = { ...overridesRef.current };
      // Retour au niveau des postes: le reglage est retire. Un droit borne par
      // les postes ne se retire pas en "revenant au defaut": on ecrit `false`.
      const value = nextOverride(baselineLevel(perm), next[perm]);
      if (value === undefined) delete next[perm];
      else next[perm] = value;
      overridesRef.current = next;
      setOverrides(next);
      scheduleSave(next);
    },
    [baselineLevel, scheduleSave],
  );

  const resetPerm = useCallback(
    (perm: PermissionCode) => {
      const next = { ...overridesRef.current };
      delete next[perm];
      overridesRef.current = next;
      setOverrides(next);
      scheduleSave(next);
    },
    [scheduleSave],
  );

  // Flush a pending debounced save, then close. onSaved reloads the parent list,
  // so only fire it when something was actually persisted this session.
  const handleClose = useCallback(async () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (pendingRef.current) {
      const toSave = pendingRef.current;
      pendingRef.current = null;
      const ok = await persist(toSave);
      // Flush failed: keep the dialog open so the error toast stays visible and
      // the user can retry (do not reload the parent and wipe the toast).
      if (!ok) return;
    }
    if (savedOnceRef.current) onSaved();
    else onClose();
  }, [persist, onSaved, onClose]);

  const permissionLabel = (perm: PermissionCode): string => t(`perm.${permissionLabelKey(perm)}`);
  const categoryLabel = (key: string): string => t(`category.${key}`);

  const isOwner = (user.postes ?? []).includes('owner');

  return (
    <AdminModal
      isOpen
      onClose={isOwner ? onClose : handleClose}
      title={t('userTitle')}
      description={t('userSubtitle', { name: user.full_name || user.email })}
    >
      {isOwner ? (
        <FieldDescription>{t('ownerAllAccess')}</FieldDescription>
      ) : (
        <FieldGroup className="max-h-[55vh] overflow-y-auto px-1">
          {PERMISSION_CATEGORIES.map((category) => (
            <FieldSet key={category.key} className="gap-3">
              <FieldLegend variant="label">{categoryLabel(category.key)}</FieldLegend>
              {category.permissions.map((perm) => {
                const isOverridden = overrides[perm] !== undefined;
                const enabled = effective(perm);
                // Droit borne par defaut ("avec code", "QR marchand",
                // "factures"): dit en texte, tant qu'aucun reglage ne tranche.
                const hintKey = LIMITED_HINT_KEYS[perm];
                const limitedHint =
                  !isOverridden && hintKey && baselineLevel(perm) === 'limited'
                    ? t(`limited.${hintKey}`)
                    : null;
                return (
                  <Field key={perm} orientation="horizontal">
                    <FieldContent className="min-w-0">
                      <FieldTitle className="flex-wrap">
                        {permissionLabel(perm)}
                        {isOverridden && (
                          <Badge variant="warning">
                            {/* Borne par les postes puis retire: l'interrupteur
                                reste eteint, le mot dit ce qui a change. */}
                            {baselineLevel(perm) === 'limited' && !enabled
                              ? t('limited.removed')
                              : t('modified')}
                          </Badge>
                        )}
                        {limitedHint && <Badge variant="outline">{limitedHint}</Badge>}
                      </FieldTitle>
                      {PERMISSIONS_WITH_NOTE.includes(perm) && (
                        <FieldDescription>{t(`note.${permissionLabelKey(perm)}`)}</FieldDescription>
                      )}
                    </FieldContent>
                    {isOverridden && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => resetPerm(perm)}
                        aria-label={t('useRoleDefault')}
                      >
                        <HugeiconsIcon icon={RotateLeft01Icon} strokeWidth={1.5} size={12} />
                        {t('useRoleDefault')}
                      </Button>
                    )}
                    <Switch
                      checked={enabled}
                      onCheckedChange={() => handleToggle(perm)}
                      aria-label={permissionLabel(perm)}
                    />
                  </Field>
                );
              })}
            </FieldSet>
          ))}
        </FieldGroup>
      )}

      <DialogFooter className="mt-6 items-center gap-3 sm:justify-between sm:gap-0">
        {isOwner ? (
          <span />
        ) : (
          <span className="inline-flex items-center gap-1.5 text-xs text-app-text-secondary">
            {saving ? (
              <>
                <HugeiconsIcon
                  icon={Loading03Icon}
                  strokeWidth={1.5}
                  size={14}
                  className="animate-spin motion-reduce:animate-none"
                />
                {tc('saving')}
              </>
            ) : saved ? (
              <>
                <HugeiconsIcon
                  icon={Tick02Icon}
                  strokeWidth={1.5}
                  size={14}
                  className="text-status-success"
                />
                {t('saved')}
              </>
            ) : (
              t('autoSaveHint')
            )}
          </span>
        )}
        <Button variant="default" onClick={isOwner ? onClose : handleClose}>
          {tc('close')}
        </Button>
      </DialogFooter>
    </AdminModal>
  );
}
