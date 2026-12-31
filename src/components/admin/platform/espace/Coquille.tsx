'use client';

import { Notification03Icon, Search01Icon, PanelLeftIcon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { UpdateAvailableBanner } from '@/components/admin/UpdateAvailableBanner';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { SidebarInset, SidebarProvider, useSidebar } from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';
import { alertesDe, type Client, type Nombres } from './client';
import type { Compte } from './CompteMenu';
import { useEspace, type VueId } from './contexte';
import { MenuLateral } from './MenuLateral';
import { BLEU, FILET } from './morceaux';
import { Recherche, useRaccourciRecherche } from './Recherche';
import { useMots } from './use-mots';

/** L'ossature de la console : menu, bandeau, et la seule zone qui defile. */
export function Coquille({
  vue,
  surListe,
  clients,
  comptes,
  compte,
  appVersion,
  children,
}: {
  vue: VueId;
  surListe: boolean;
  clients: Client[];
  /** Les nombres du menu : clients, echeances a traiter, paiements a regarder. */
  comptes: Nombres;
  compte: Compte;
  appVersion?: string;
  children: React.ReactNode;
}) {
  const [recherche, setRecherche] = useRaccourciRecherche();

  return (
    <SidebarProvider
      className={cn(
        'admin-shell h-dvh min-h-0 overflow-hidden bg-app-bg text-app-text',
        BLEU,
        compte.isDark && 'dark',
      )}
      style={{ '--sidebar-width': '15.5rem' } as React.CSSProperties}
    >
      <MenuLateral
        vue={vue}
        surListe={surListe}
        clients={clients}
        comptes={comptes}
        compte={compte}
        onRecherche={() => setRecherche(true)}
      />
      <SidebarInset className="min-w-0 overflow-x-clip bg-app-elevated/70 dark:bg-app-bg">
        <Bandeau
          vue={vue}
          comptes={comptes}
          appVersion={appVersion}
          onRecherche={() => setRecherche(true)}
        />
        <main
          id="main-content"
          tabIndex={-1}
          className="min-h-0 flex-1 overflow-y-auto outline-none"
        >
          {children}
        </main>
      </SidebarInset>
      <Recherche clients={clients} open={recherche} onOpenChange={setRecherche} />
    </SidebarProvider>
  );
}

function Bandeau({
  vue,
  comptes,
  appVersion,
  onRecherche,
}: {
  vue: VueId;
  comptes: Nombres;
  appVersion?: string;
  onRecherche: () => void;
}) {
  const { t, aujourdhui } = useMots();
  const { toggleSidebar } = useSidebar();
  return (
    <header
      className={cn(
        'flex h-14 shrink-0 items-center gap-3 border-b bg-app-card px-4 dark:bg-transparent md:px-6',
        FILET,
      )}
    >
      <Button
        variant="ghost"
        size="icon"
        onClick={toggleSidebar}
        aria-label={t('menu.ouvrir')}
        className="-ml-2 text-app-text-secondary md:hidden"
      >
        <HugeiconsIcon icon={PanelLeftIcon} strokeWidth={1.8} />
      </Button>
      <h1 className="text-[15px] font-semibold tracking-tight">{t(`menu.${vue}`)}</h1>
      <span className="hidden font-mono text-xs text-app-text-muted md:inline">{aujourdhui}</span>
      <div className="ml-auto flex items-center gap-2">
        {appVersion && <UpdateAvailableBanner currentVersion={appVersion} collapsed />}
        <Button
          variant="ghost"
          size="icon"
          onClick={onRecherche}
          aria-label={t('recherche.titre')}
          className="text-app-text-secondary md:hidden"
        >
          <HugeiconsIcon icon={Search01Icon} strokeWidth={1.8} />
        </Button>
        <Cloche comptes={comptes} />
      </div>
    </header>
  );
}

/** Ce qui attend. Au telephone, comme sur la maquette, les memes nombres sont dans le menu. */
export function Cloche({ comptes }: { comptes: Nombres }) {
  const { t } = useMots();
  const { aller } = useEspace();
  const alertes = alertesDe(comptes);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('alertes.ouvrir')}
          className="text-app-text-secondary max-md:hidden"
        >
          <HugeiconsIcon icon={Notification03Icon} strokeWidth={1.8} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        {alertes.length === 0 && (
          <DropdownMenuItem disabled>{t('alertes.aucune')}</DropdownMenuItem>
        )}
        {alertes.map((v) => {
          const nombre = comptes[v] ?? null;
          return (
            <DropdownMenuItem key={v} className="min-h-9 cursor-pointer" onSelect={() => aller(v)}>
              {nombre === null ? (
                <span className="text-status-error">{t(`illisible.${v}`)}</span>
              ) : (
                t(`alertes.${v}`, { nombre })
              )}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
