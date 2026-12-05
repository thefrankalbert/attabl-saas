'use client';

import Link from 'next/link';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import { cn } from '@/lib/utils';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';

interface FlyoutChild {
  path: string;
  icon: IconSvgElement;
  label: string;
}

interface CollapsedFolderFlyoutProps {
  icon: IconSvgElement;
  label: string;
  isActive: boolean;
  basePath: string;
  items: FlyoutChild[];
  isDark: boolean;
  /** Props posees sur le libelle (marqueur de troncature voulue en mode icone). */
  labelProps: Record<string, string>;
}

/**
 * Dossier en mode icone: un menu qui s'ouvre a droite (modele nav-main de shadcn).
 * Un clic ne deplie rien et ne memorise rien.
 */
export function CollapsedFolderFlyout({
  icon,
  label,
  isActive,
  basePath,
  items,
  isDark,
  labelProps,
}: CollapsedFolderFlyoutProps) {
  return (
    <SidebarMenuItem>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <SidebarMenuButton tooltip={label} isActive={isActive}>
            <HugeiconsIcon icon={icon} size={16} strokeWidth={1.5} />
            <span {...labelProps}>{label}</span>
          </SidebarMenuButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="right"
          align="start"
          className={cn('admin-shell min-w-48', isDark && 'dark')}
        >
          <DropdownMenuLabel>{label}</DropdownMenuLabel>
          {items.map((child) => (
            <DropdownMenuItem key={child.path} asChild>
              <Link href={`${basePath}${child.path}`} prefetch={false}>
                <HugeiconsIcon icon={child.icon} size={16} strokeWidth={1.5} />
                {child.label}
              </Link>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  );
}
