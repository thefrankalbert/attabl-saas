'use client';

import Link from 'next/link';
import {
  ArrowLeft01Icon,
  Message01Icon,
  Moon02Icon,
  Sun03Icon,
  UnfoldMoreIcon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { initiales } from './client';
import { useMots } from './use-mots';

export interface Compte {
  /** Nom ou e-mail de la personne connectee. */
  nom: string;
  isDark: boolean;
  onTheme: () => void;
}

const LIGNE = 'min-h-11 cursor-pointer gap-3 md:min-h-9';

/** En bas du menu : qui est connecte, le theme et les sorties de la console. */
export function CompteMenu({ compte }: { compte: Compte }) {
  const { t } = useMots();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          aria-label={t('compte.ouvrir', { nom: compte.nom })}
          className="h-auto justify-start gap-2.5 rounded-xl border border-foreground/[0.09] bg-app-card p-2 text-left shadow-[0_1px_2px_0_rgb(16_24_40/0.05)] hover:bg-foreground/[0.03] dark:border-foreground/[0.07] dark:bg-foreground/[0.03] dark:shadow-[inset_0_1px_0_0_rgb(255_255_255/0.05)] dark:hover:bg-foreground/[0.06]"
        >
          <Avatar className="size-8">
            <AvatarFallback className="bg-gradient-to-br from-foreground/[0.14] to-foreground/5 text-xs font-semibold text-app-text dark:from-foreground/25 max-md:text-[13px]">
              {initiales(compte.nom)}
            </AvatarFallback>
          </Avatar>
          <span className="flex min-w-0 flex-col">
            <span
              className="truncate text-[13px] font-medium text-app-text"
              title={compte.nom}
              data-troncature-voulue=""
            >
              {compte.nom}
            </span>
            <span className="truncate text-xs font-normal text-app-text-muted max-md:text-[13px]">
              {t('compte.titre')}
            </span>
          </span>
          <HugeiconsIcon icon={UnfoldMoreIcon} className="ml-auto text-app-text-muted" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-60">
        <DropdownMenuItem className={LIGNE} onSelect={compte.onTheme}>
          <HugeiconsIcon icon={compte.isDark ? Sun03Icon : Moon02Icon} className="size-4" />
          {t(compte.isDark ? 'compte.clair' : 'compte.sombre')}
        </DropdownMenuItem>
        <DropdownMenuItem asChild className={LIGNE}>
          <Link href="/admin/platform/retours-beta">
            <HugeiconsIcon icon={Message01Icon} className="size-4" />
            {t('compte.retours')}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className={LIGNE}>
          <Link href="/admin/tenants">
            <HugeiconsIcon icon={ArrowLeft01Icon} className="size-4" />
            {t('compte.sortir')}
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
