'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { QRCodeSVG } from 'qrcode.react';
import {
  Cancel01Icon,
  LinkSquare02Icon,
  PercentIcon,
  PrinterIcon,
  Settings02Icon,
  Store01Icon,
  UserCircleIcon,
  UserMultiple02Icon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { getTenantUrl } from '@/lib/constants';
import { usePermissions } from '@/hooks/usePermissions';
import { canOpenAdminSubPath } from '@/lib/auth/admin-route-permissions';
import DeleteAccountSection from '@/components/features/settings/DeleteAccountSection';
import { MfaSettingsSection } from '@/components/shared/mfa/MfaSettingsSection';
import { InstallAppSetting } from '@/components/shared/InstallPrompt';

export type SettingsTab = 'compte' | 'etablissement' | 'imprimantes' | 'tva' | 'personnel';

interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeTab: SettingsTab;
  onTabChange: (tab: SettingsTab) => void;
  basePath: string;
  userName?: string;
  userEmail?: string;
  tenant: { name: string; slug: string; subscription_plan?: string };
  /** Mirrors the admin shell theme - the dialog portals outside .admin-shell */
  isDark?: boolean;
}

export function SettingsDialog({
  open,
  onOpenChange,
  activeTab,
  onTabChange,
  basePath,
  userName,
  userEmail,
  tenant,
  isDark = false,
}: SettingsDialogProps) {
  const t = useTranslations('admin');
  const tSidebar = useTranslations('sidebar');
  const tc = useTranslations('common');
  const clientUrl = getTenantUrl(tenant.slug);
  // Aucun plan gratuit: sans plan enregistre, c'est Starter (repli de getEffectivePlan).
  // Essai actif: le layout transmet 'trial'.
  const planLabel =
    tenant.subscription_plan === 'trial'
      ? tSidebar('planTrial').toUpperCase()
      : (tenant.subscription_plan || 'starter').toUpperCase();

  // Chaque onglet ne fait que renvoyer vers une page: on ne montre que ceux dont
  // la page s'ouvre pour ce membre (meme regle que le middleware), au lieu
  // d'un bouton qui finit sur /unauthorized.
  const { levels: permissions, isOwner } = usePermissions();
  const canOpen = (subPath: string) => canOpenAdminSubPath(subPath, permissions);

  const tabs: { key: SettingsTab; label: string; icon: IconSvgElement }[] = [
    { key: 'compte', label: t('setAccount'), icon: UserCircleIcon },
    { key: 'etablissement', label: t('setEstablishment'), icon: Store01Icon },
    ...(canOpen('/settings')
      ? [
          { key: 'imprimantes' as const, label: t('setPrinters'), icon: PrinterIcon },
          { key: 'tva' as const, label: t('setTax'), icon: PercentIcon },
        ]
      : []),
    ...(canOpen('/users')
      ? [{ key: 'personnel' as const, label: t('setStaff'), icon: UserMultiple02Icon }]
      : []),
  ];

  const linkBtn = (href: string, label: string) => (
    <Button asChild variant="outline" size="sm" className="gap-1.5">
      <Link href={href} onClick={() => onOpenChange(false)}>
        <HugeiconsIcon icon={LinkSquare02Icon} size={14} strokeWidth={1.5} />
        {label}
      </Link>
    </Button>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          'admin-shell max-h-[90dvh] gap-0 overflow-y-auto rounded-xl border-[var(--border)] bg-[var(--popover)] p-0 text-[var(--popover-foreground)] shadow-[0_24px_60px_rgb(0_0_0/0.4)] sm:max-w-[660px] [&>button]:hidden',
          isDark && 'dark',
        )}
      >
        <DialogHeader className="flex-row items-center gap-2 space-y-0 border-b border-[var(--border)] px-5 py-4">
          <HugeiconsIcon
            icon={Settings02Icon}
            size={16}
            strokeWidth={1.5}
            className="text-[var(--foreground)]"
          />
          <DialogTitle className="text-[15px] font-semibold">{t('settingsHub')}</DialogTitle>
          <DialogDescription className="sr-only">{t('setAccountSub')}</DialogDescription>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => onOpenChange(false)}
            aria-label={tc('aria.close')}
            className="ml-auto size-[30px] rounded-lg text-[var(--muted-foreground)] hover:bg-[var(--accent)] hover:text-[var(--foreground)]"
          >
            <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={1.5} />
          </Button>
        </DialogHeader>

        <div className="flex min-h-[400px] min-w-0 flex-col sm:h-[460px] sm:flex-row">
          {/* Vertical tabs */}
          <nav className="flex min-w-0 shrink-0 gap-0.5 overflow-x-auto border-b border-[var(--border)] p-2 sm:w-[180px] sm:flex-col sm:overflow-visible sm:border-b-0 sm:border-r">
            {tabs.map(({ key, label, icon: Icon }) => (
              <Button
                key={key}
                type="button"
                variant="ghost"
                onClick={() => onTabChange(key)}
                className={cn(
                  'h-auto justify-start gap-[9px] px-2.5 py-2 text-[13px] font-normal',
                  activeTab === key
                    ? 'bg-[var(--accent)] font-medium text-[var(--foreground)]'
                    : 'text-[var(--muted-foreground)] hover:bg-[var(--accent)] hover:text-[var(--foreground)]',
                )}
              >
                <HugeiconsIcon icon={Icon} size={15} strokeWidth={1.5} className="shrink-0" />
                {label}
              </Button>
            ))}
          </nav>

          {/* Panes. Hauteur fixe du dialogue (sm:h-[460px]): le volet defile a
              l'interieur (liste explicite, regle viewport) au lieu de pousser le
              dialogue hors de l'ecran sur une tablette en paysage. */}
          <div className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto p-[22px]">
            {activeTab === 'compte' && (
              <Pane title={t('setAccount')} sub={t('setAccountSub')}>
                <Field label={t('setFieldName')} value={userName || '-'} />
                <Field label={t('setFieldEmail')} value={userEmail || '-'} />
                <Field label={t('setFieldPlan')} value={planLabel} />
                {canOpen('/subscription') && (
                  <div>{linkBtn(`${basePath}/subscription`, t('setManageSub'))}</div>
                )}
                <MfaSettingsSection />
                <InstallAppSetting />
                {/* Suppression du compte, rendue ICI et pas seulement dans
                    Parametres: un restaurant gele est renvoye sur /subscription
                    par le proxy, et ce volet y reste ouvert. */}
                {isOwner ? (
                  <DeleteAccountSection variant="owner" restaurantName={tenant.name} />
                ) : (
                  <DeleteAccountSection variant="staff" />
                )}
              </Pane>
            )}

            {activeTab === 'etablissement' && (
              <Pane title={t('setEstablishment')} sub={t('setEstablishmentSub')}>
                <Field label={t('setFieldVenue')} value={tenant.name} />
                <div className="space-y-2">
                  <Label className="text-[13px] text-[var(--muted-foreground)]">
                    {t('setFieldQr')}
                  </Label>
                  <div className="flex items-center gap-4">
                    <div className="grid size-[104px] place-items-center rounded-[10px] border border-[var(--border)] bg-white p-2">
                      <QRCodeSVG value={clientUrl} size={80} bgColor="#ffffff" fgColor="#000000" />
                    </div>
                    {linkBtn(`${basePath}/qr-codes`, t('setManageQr'))}
                  </div>
                </div>
              </Pane>
            )}

            {activeTab === 'imprimantes' && canOpen('/settings') && (
              <Pane title={t('setPrinters')} sub={t('setPrintersSub')}>
                <div>{linkBtn(`${basePath}/settings`, t('setManageSettings'))}</div>
              </Pane>
            )}

            {activeTab === 'tva' && canOpen('/settings') && (
              <Pane title={t('setTax')} sub={t('setTaxSub')}>
                <div>{linkBtn(`${basePath}/settings`, t('setManageSettings'))}</div>
              </Pane>
            )}

            {activeTab === 'personnel' && canOpen('/users') && (
              <Pane title={t('setStaff')} sub={t('setStaffSub')}>
                <div>{linkBtn(`${basePath}/users`, t('setManageStaff'))}</div>
              </Pane>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Pane({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold text-[var(--foreground)]">{title}</h3>
        <p className="text-[13px] text-[var(--muted-foreground)]">{sub}</p>
      </div>
      {children}
    </div>
  );
}

function Field({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium text-[var(--muted-foreground)]">{label}</Label>
      <Input
        value={value}
        readOnly
        className={cn('h-[34px] text-[16px] md:text-[13px]', mono && 'font-mono')}
      />
    </div>
  );
}
