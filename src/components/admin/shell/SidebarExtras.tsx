'use client';

import Link from 'next/link';
import { Moon02Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import { useTranslations } from 'next-intl';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import type { SettingsTab } from './SettingsDialog';

interface LabelProps {
  /** Props posees sur le libelle (marqueur de troncature voulue en mode icone). */
  labelProps: Record<string, string>;
}

const Ico = ({ icon }: { icon: IconSvgElement }) => (
  <HugeiconsIcon icon={icon} size={16} strokeWidth={1.5} />
);

/** "Reglages": meme porte que le menu du compte (fenetre des reglages, onglet etablissement). */
export function SettingsEntry({
  label,
  icon,
  basePath,
  onOpenSettings,
  labelProps,
}: LabelProps & {
  label: string;
  icon: IconSvgElement;
  basePath: string;
  onOpenSettings?: (tab: SettingsTab) => void;
}) {
  return (
    <SidebarMenuItem>
      {onOpenSettings ? (
        <SidebarMenuButton tooltip={label} onClick={() => onOpenSettings('etablissement')}>
          <Ico icon={icon} />
          <span {...labelProps}>{label}</span>
        </SidebarMenuButton>
      ) : (
        <SidebarMenuButton asChild tooltip={label}>
          <Link href={`${basePath}/settings`} prefetch={false}>
            <Ico icon={icon} />
            <span {...labelProps}>{label}</span>
          </Link>
        </SidebarMenuButton>
      )}
    </SidebarMenuItem>
  );
}

/** "Support": meme libelle et meme icone que le menu du compte. */
export function HelpEntry({
  label,
  icon,
  href,
  isActive,
  labelProps,
}: LabelProps & { label: string; icon: IconSvgElement; href: string; isActive: boolean }) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={isActive} tooltip={label}>
        <Link href={href} prefetch={false}>
          <Ico icon={icon} />
          <span {...labelProps}>{label}</span>
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

/**
 * Mode sombre. Deploye: une ligne avec son interrupteur. Mode icone: un vrai
 * bouton (aria-pressed), l'interrupteur n'a pas la place d'y tenir.
 */
export function ThemeToggle({
  isDark,
  collapsed,
  onToggleTheme,
  labelProps,
}: LabelProps & { isDark: boolean; collapsed: boolean; onToggleTheme: () => void }) {
  const t = useTranslations('sidebar');
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        {collapsed ? (
          <SidebarMenuButton tooltip={t('darkMode')} aria-pressed={isDark} onClick={onToggleTheme}>
            <Ico icon={Moon02Icon} />
            <span {...labelProps}>{t('darkMode')}</span>
          </SidebarMenuButton>
        ) : (
          <SidebarMenuButton asChild tooltip={t('darkMode')}>
            <Label className="cursor-pointer font-normal">
              <Ico icon={Moon02Icon} />
              <span>{t('darkMode')}</span>
              <Switch
                checked={isDark}
                onCheckedChange={onToggleTheme}
                className="ml-auto"
                aria-label={t('darkMode')}
              />
            </Label>
          </SidebarMenuButton>
        )}
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
