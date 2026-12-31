'use client';

import {
  Calendar03Icon,
  DashboardSquare01Icon,
  Invoice01Icon,
  Search01Icon,
  Settings01Icon,
  Store01Icon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';
import { aSuivre, doitPayer, type Client, type Nombres } from './client';
import { CompteMenu, type Compte } from './CompteMenu';
import { useEspace, type VueId } from './contexte';
import { BLEU, CREUX, FILET, Initiales } from './morceaux';
import { useMots } from './use-mots';

const PILOTAGE: { id: VueId; icone: IconSvgElement }[] = [
  { id: 'vue', icone: DashboardSquare01Icon },
  { id: 'clients', icone: Store01Icon },
  { id: 'echeances', icone: Calendar03Icon },
  { id: 'paiements', icone: Invoice01Icon },
];

const LIGNE =
  'relative h-9 gap-2.5 rounded-lg px-2.5 text-[13px] text-app-text-secondary hover:bg-foreground/[0.05] hover:text-app-text max-md:h-11';
const ACTIVE =
  'border border-foreground/[0.08] !bg-transparent bg-linear-to-r from-foreground/[0.03] to-(--bleu)/15 font-medium !text-app-text shadow-[0_1px_2px_0_rgb(16_24_40/0.05)] dark:border-foreground/[0.07] dark:from-foreground/[0.06] dark:to-(--bleu)/30 dark:shadow-[inset_0_1px_0_0_rgb(255_255_255/0.05)]';
const ETIQUETTE =
  'text-xs font-medium uppercase tracking-wider text-app-text-muted max-md:text-[13px]';

export function MenuLateral({
  vue,
  surListe,
  clients,
  comptes,
  compte,
  onRecherche,
}: {
  vue: VueId;
  /** La liste des clients porte deja sa recherche. */
  surListe: boolean;
  clients: Client[];
  comptes: Nombres;
  compte: Compte;
  onRecherche: () => void;
}) {
  const { t, delai } = useMots();
  const { aller, ouvrirFiche } = useEspace();
  const { setOpenMobile } = useSidebar();
  const suivis = aSuivre(clients);
  /** Au telephone, le menu se referme derriere chaque choix. */
  const puis = (geste: () => void) => () => {
    setOpenMobile(false);
    geste();
  };

  const suivi = (c: Client): { ton: string; mot: string } => {
    if (doitPayer(c.due)) return { ton: 'bg-status-error', mot: t('suivi.retard') };
    if (c.due.closed) return { ton: 'bg-app-text-muted', mot: t(`etats.${c.etat}`) };
    if (c.etat === 'paye') return { ton: 'bg-status-success', mot: t('etats.paye') };
    return { ton: 'bg-status-warning', mot: delai(c, true) ?? t(`etats.${c.etat}`) };
  };

  const ligne = (id: VueId, icone: IconSvgElement) => {
    const active = id === vue;
    const nombre = comptes[id];
    return (
      <SidebarMenuItem key={id}>
        <SidebarMenuButton
          isActive={active}
          aria-current={active ? 'page' : undefined}
          onClick={puis(() => aller(id))}
          className={cn(LIGNE, active && ACTIVE)}
        >
          <HugeiconsIcon icon={icone} strokeWidth={1.8} />
          <span>{t(`menu.${id}`)}</span>
          {active && (
            <span
              aria-hidden
              className="absolute inset-y-1.5 right-0 w-[3px] rounded-l-full bg-(--bleu) dark:shadow-[0_0_10px_2px_var(--bleu)]"
            />
          )}
        </SidebarMenuButton>
        {nombre !== undefined && nombre !== 0 && !active && (
          <SidebarMenuBadge className="right-2.5 text-xs tabular-nums text-app-text-muted max-md:top-3! max-md:text-[13px]">
            {nombre ?? (
              <>
                <span aria-hidden>?</span>
                <span className="sr-only">{t('etats.inconnu')}</span>
              </>
            )}
          </SidebarMenuBadge>
        )}
      </SidebarMenuItem>
    );
  };

  return (
    <Sidebar
      className={cn('border-r', FILET)}
      mobileTitle={t('menu.titre')}
      mobileDescription={t('menu.aide')}
      mobileContentClassName={BLEU}
    >
      <SidebarHeader className="gap-3 p-3">
        <div className="flex h-9 items-center gap-2.5 px-1">
          <span className="flex size-7 items-center justify-center rounded-lg border border-foreground/15 bg-(--bleu) text-[13px] font-bold text-white shadow-[inset_0_1px_0_0_rgb(255_255_255/0.3)]">
            A
          </span>
          <span className="text-[15px] font-semibold tracking-tight">ATTABL</span>
          <span className="ml-auto rounded-md border border-foreground/[0.12] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-app-text-muted dark:border-foreground/[0.08] max-md:text-[13px]">
            {t('menu.console')}
          </span>
        </div>
        <Button
          variant="ghost"
          onClick={puis(onRecherche)}
          className={cn(
            surListe && 'md:hidden',
            CREUX,
            'h-9 justify-start gap-2 rounded-lg px-2.5 text-[13px] font-normal text-app-text-muted hover:bg-foreground/[0.05] dark:hover:bg-black/15 max-md:h-11',
          )}
        >
          <HugeiconsIcon icon={Search01Icon} strokeWidth={1.8} />
          {t('recherche.titre')}
          <Kbd className="ml-auto border border-foreground/10 bg-foreground/[0.06] text-[10px] text-app-text-secondary max-md:hidden">
            ⌘K
          </Kbd>
        </Button>
      </SidebarHeader>
      <SidebarContent className="px-1">
        <SidebarGroup>
          <SidebarGroupLabel className={ETIQUETTE}>{t('menu.pilotage')}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu className="gap-0.5">
              {PILOTAGE.map((m) => ligne(m.id, m.icone))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        {suivis.length > 0 && (
          <SidebarGroup>
            <SidebarGroupLabel className={ETIQUETTE}>{t('suivi.titre')}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu className="gap-0.5">
                {suivis.map((c) => {
                  const { ton, mot } = suivi(c);
                  return (
                    <SidebarMenuItem key={c.id}>
                      <SidebarMenuButton onClick={puis(() => ouvrirFiche(c.id))} className={LIGNE}>
                        <Initiales
                          nom={c.nom}
                          className="size-6 rounded-md [&_span]:rounded-md [&_span]:text-[10px] max-md:[&_span]:text-[13px]"
                        />
                        <span className="truncate" title={c.nom} data-troncature-voulue="">
                          {c.nom}
                        </span>
                        <span className="ml-auto flex shrink-0 items-center gap-1.5 text-xs text-app-text-muted max-md:text-[13px]">
                          <span className={cn('size-1.5 rounded-full', ton)} aria-hidden />
                          {mot}
                        </span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
        <SidebarGroup className="mt-auto">
          <SidebarGroupContent>
            <SidebarMenu>{ligne('reglages', Settings01Icon)}</SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="p-3">
        <CompteMenu compte={compte} />
      </SidebarFooter>
    </Sidebar>
  );
}
