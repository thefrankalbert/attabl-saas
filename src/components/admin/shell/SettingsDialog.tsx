'use client';

import Link from 'next/link';
import { useId } from 'react';
import { useTranslations } from 'next-intl';
import { QRCodeSVG } from 'qrcode.react';
import {
  LinkSquare02Icon,
  PercentIcon,
  PrinterIcon,
  Store01Icon,
  UserCircleIcon,
  UserMultiple02Icon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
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
          'admin-shell gap-0 overflow-hidden bg-[var(--popover)] p-0 text-[var(--popover-foreground)] sm:max-w-3xl',
          isDark && 'dark',
        )}
      >
        <DialogHeader className="border-b border-[var(--border)] px-5 py-4">
          <DialogTitle>{t('settingsHub')}</DialogTitle>
          <DialogDescription className="sr-only">{t('setAccountSub')}</DialogDescription>
        </DialogHeader>

        <Tabs
          value={activeTab}
          onValueChange={(value) => onTabChange(value as SettingsTab)}
          orientation="vertical"
          className="flex min-h-[400px] min-w-0 flex-col sm:h-[460px] sm:flex-row"
        >
          <TabsList className="h-auto w-full min-w-0 shrink-0 justify-start gap-0.5 overflow-x-auto rounded-none border-b border-[var(--border)] bg-transparent p-2 sm:w-[180px] sm:flex-col sm:items-stretch sm:overflow-visible sm:border-b-0 sm:border-r">
            {tabs.map(({ key, label, icon: Icon }) => (
              <TabsTrigger
                key={key}
                value={key}
                className="justify-start gap-2 py-2 data-[state=active]:bg-[var(--accent)]"
              >
                <HugeiconsIcon icon={Icon} size={16} strokeWidth={1.5} className="shrink-0" />
                {label}
              </TabsTrigger>
            ))}
          </TabsList>

          {/* Panes. Hauteur fixe du dialogue (sm:h-[460px]): le volet defile a
              l'interieur (liste explicite, regle viewport) au lieu de pousser le
              dialogue hors de l'ecran sur une tablette en paysage. */}
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto p-[22px]">
            <TabsContent value="compte" className="mt-0">
              <Pane title={t('setAccount')} sub={t('setAccountSub')}>
                <ReadOnlyRow label={t('setFieldName')} value={userName || '-'} />
                <ReadOnlyRow label={t('setFieldEmail')} value={userEmail || '-'} />
                <ReadOnlyRow label={t('setFieldPlan')} value={planLabel} />
                {canOpen('/subscription') && (
                  <div>{linkBtn(`${basePath}/subscription`, t('setManageSub'))}</div>
                )}
                <MfaSettingsSection />
                {/* Suppression du compte, rendue ICI et pas seulement dans
                    Parametres: un restaurant gele est renvoye sur /subscription
                    par le proxy, et ce volet y reste ouvert. */}
                {isOwner ? (
                  <DeleteAccountSection variant="owner" restaurantName={tenant.name} />
                ) : (
                  <DeleteAccountSection variant="staff" />
                )}
              </Pane>
            </TabsContent>

            <TabsContent value="etablissement" className="mt-0">
              <Pane title={t('setEstablishment')} sub={t('setEstablishmentSub')}>
                <ReadOnlyRow label={t('setFieldVenue')} value={tenant.name} />
                <Field orientation="responsive">
                  <FieldContent className="flex-1">
                    <FieldLabel>{t('setFieldQr')}</FieldLabel>
                  </FieldContent>
                  <div className="flex items-center gap-4 @md/field-group:w-64! @md/field-group:shrink-0">
                    <div className="grid size-[104px] shrink-0 place-items-center rounded-[10px] border border-[var(--border)] bg-white p-2">
                      <QRCodeSVG value={clientUrl} size={80} bgColor="#ffffff" fgColor="#000000" />
                    </div>
                    {linkBtn(`${basePath}/qr-codes`, t('setManageQr'))}
                  </div>
                </Field>
              </Pane>
            </TabsContent>

            {canOpen('/settings') && (
              <>
                <TabsContent value="imprimantes" className="mt-0">
                  <Pane title={t('setPrinters')} sub={t('setPrintersSub')}>
                    <div>{linkBtn(`${basePath}/settings`, t('setManageSettings'))}</div>
                  </Pane>
                </TabsContent>
                <TabsContent value="tva" className="mt-0">
                  <Pane title={t('setTax')} sub={t('setTaxSub')}>
                    <div>{linkBtn(`${basePath}/settings`, t('setManageSettings'))}</div>
                  </Pane>
                </TabsContent>
              </>
            )}

            {canOpen('/users') && (
              <TabsContent value="personnel" className="mt-0">
                <Pane title={t('setStaff')} sub={t('setStaffSub')}>
                  <div>{linkBtn(`${basePath}/users`, t('setManageStaff'))}</div>
                </Pane>
              </TabsContent>
            )}
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

function Pane({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <FieldSet>
      <FieldLegend>{title}</FieldLegend>
      <FieldDescription>{sub}</FieldDescription>
      <FieldGroup className="gap-5">{children}</FieldGroup>
    </FieldSet>
  );
}

function ReadOnlyRow({ label, value }: { label: string; value: string }) {
  const id = useId();
  return (
    <Field orientation="responsive">
      <FieldContent className="flex-1">
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
      </FieldContent>
      <div className="flex @md/field-group:w-64! @md/field-group:shrink-0">
        <Input id={id} value={value} readOnly />
      </div>
    </Field>
  );
}
