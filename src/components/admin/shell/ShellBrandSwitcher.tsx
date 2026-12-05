'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { PlusSignIcon, Tick02Icon, UnfoldMoreIcon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import type { TenantSwitchOption } from '@/types/tenant-switch.types';

interface ShellBrandSwitcherProps {
  tenantName: string;
  tenantSlug: string;
  /** Logo du restaurant; sans lui, les initiales du nom. */
  logoUrl?: string;
  /** Ligne sous le nom: la ville si on la connait, sinon le type d'etablissement. */
  subtitle?: string;
  userTenants: TenantSwitchOption[];
  collapsed: boolean;
}

const initialsOf = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('') || 'A';

export function ShellBrandSwitcher({
  tenantName,
  tenantSlug,
  logoUrl,
  subtitle,
  userTenants,
  collapsed,
}: ShellBrandSwitcherProps) {
  const router = useRouter();
  const t = useTranslations('sidebar');

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size="lg"
              title={collapsed ? tenantName : undefined}
              className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
            >
              <Avatar className="size-8 rounded-lg">
                {logoUrl ? <AvatarImage src={logoUrl} alt="" className="object-cover" /> : null}
                <AvatarFallback className="rounded-lg bg-primary text-xs font-semibold text-primary-foreground">
                  {initialsOf(tenantName)}
                </AvatarFallback>
              </Avatar>
              {/* Nom long tronque expres (parcours 09); en mode icone il reste lisible aux lecteurs d ecran. */}
              <span className="grid min-w-0 flex-1 text-left leading-tight group-data-[collapsible=icon]:sr-only">
                <span
                  data-troncature-voulue=""
                  title={tenantName}
                  className="truncate text-[13px] font-semibold"
                >
                  {tenantName}
                </span>
                {subtitle ? (
                  <span
                    data-troncature-voulue=""
                    title={subtitle}
                    className="truncate text-xs text-muted-foreground"
                  >
                    {subtitle}
                  </span>
                ) : null}
              </span>
              <HugeiconsIcon
                icon={UnfoldMoreIcon}
                size={14}
                strokeWidth={1.5}
                className="shrink-0 text-muted-foreground group-data-[collapsible=icon]:hidden"
              />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="bottom" className="w-56">
            <DropdownMenuLabel className="text-[var(--muted-foreground)]">
              {t('switchSpace')}
            </DropdownMenuLabel>
            {userTenants.length > 0 ? (
              userTenants.map((opt) => {
                const isCurrent = opt.slug === tenantSlug;
                return (
                  <DropdownMenuItem
                    key={opt.id}
                    onClick={() => {
                      if (!isCurrent) router.push(`/sites/${opt.slug}/admin`);
                    }}
                  >
                    <Avatar className="size-6 rounded-md">
                      <AvatarFallback className="rounded-md bg-secondary text-[10px] font-bold text-secondary-foreground">
                        {opt.name.charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <span className="flex-1 truncate">{opt.name}</span>
                    {isCurrent && (
                      <HugeiconsIcon
                        icon={Tick02Icon}
                        size={16}
                        strokeWidth={1.5}
                        className="shrink-0"
                      />
                    )}
                  </DropdownMenuItem>
                );
              })
            ) : (
              <DropdownMenuItem disabled>{tenantName}</DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="min-h-[44px]"
              onClick={() => router.push('/admin/tenants')}
            >
              <HugeiconsIcon icon={PlusSignIcon} size={16} strokeWidth={1.5} className="shrink-0" />
              <span className="flex-1 truncate">{t('addRestaurant')}</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
