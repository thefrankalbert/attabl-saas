'use client';

import Link from 'next/link';
import { PlusSignIcon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { useTranslations } from 'next-intl';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';

interface SidebarCtaProps {
  basePath: string;
  /** Props posees sur le libelle (marqueur de troncature voulue en mode icone). */
  labelProps: Record<string, string>;
}

/** "Nouvelle commande": le bouton principal de la barre, vers la caisse. */
export function SidebarCta({ basePath, labelProps }: SidebarCtaProps) {
  const t = useTranslations('sidebar');
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          asChild
          tooltip={t('newOrder')}
          className="bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground active:bg-primary/90 active:text-primary-foreground"
        >
          <Link href={`${basePath}/pos`} prefetch={false}>
            <HugeiconsIcon icon={PlusSignIcon} size={16} strokeWidth={1.5} />
            <span {...labelProps}>{t('newOrder')}</span>
            <KbdGroup
              className="ml-auto hidden md:inline-flex group-data-[collapsible=icon]:hidden"
              aria-hidden
            >
              <Kbd>G</Kbd>
              <Kbd>P</Kbd>
            </KbdGroup>
            <span className="sr-only max-md:hidden">{t('newOrderShortcut')}</span>
          </Link>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
