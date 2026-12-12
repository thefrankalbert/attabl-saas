'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { getMainAppPath } from '@/lib/app-url';
import {
  CreditCardIcon,
  HelpCircleIcon,
  Idea01Icon,
  Logout01Icon,
  SlidersHorizontalIcon,
  UnfoldMoreIcon,
  UserCircleIcon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { cn } from '@/lib/utils';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useToast } from '@/components/ui/use-toast';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { prepareLogoutInBrowser } from '@/lib/offline/browser-logout-cleanup';
import type { SettingsTab } from './SettingsDialog';
import { usePermissions } from '@/hooks/usePermissions';
import { canOpenAdminSubPath } from '@/lib/auth/admin-route-permissions';

interface ShellAccountMenuProps {
  basePath: string;
  tenantSlug: string;
  userName?: string;
  userEmail?: string;
  initials: string;
  planName: string;
  planRaw: string;
  collapsed: boolean;
  /** Opens the settings hub dialog on the given tab (Parametres + account menu) */
  onOpenSettings?: (tab: SettingsTab) => void;
}

export function ShellAccountMenu({
  basePath,
  tenantSlug,
  userName,
  userEmail,
  initials,
  planName,
  planRaw,
  collapsed,
  onOpenSettings,
}: ShellAccountMenuProps) {
  // N'offrir que les pages que ce membre peut ouvrir (meme regle que le
  // middleware): reglages et abonnement sont fermes au personnel par defaut.
  const { levels: permissions } = usePermissions();
  const canOpen = (subPath: string) => canOpenAdminSubPath(subPath, permissions);
  const t = useTranslations('sidebar');
  const { toast } = useToast();

  const [loggingOut, setLoggingOut] = useState(false);
  // Non nul = la file n'a pas pu se vider et on demande une confirmation.
  const [blockedBy, setBlockedBy] = useState<{ pending: number; lost: number } | null>(null);

  // OFF-03. On ne se deconnecte pas tant que des commandes encaissees n'ont pas
  // ete envoyees: la file survivrait a la session et serait rejouee plus tard
  // sous l'identité du serveur suivant. On draine d'abord si le reseau est la,
  // et on ne bloque que si la file reste pleine.
  //
  // On N'UTILISE PAS form.submit() après l'attente: le formulaire vit dans le
  // portail Radix du menu, que le clic sur l'item DEMONTE. Apres l'await le
  // noeud n'est plus rattache au document, et la specification HTML interdit a
  // un form detache de naviguer - submit() ne fait alors rien du tout et
  // l'utilisateur reste connecte en croyant s'etre deconnecte. On envoie donc la
  // requete nous-memes et on navigue a la main, sans dependre d'un noeud DOM.
  const handleLogout = async (force = false) => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      const { blocked, pending, lost } = await prepareLogoutInBrowser({ force });

      if (blocked) {
        // On NE deconnecte PAS tout de suite, mais on ne piege pas non plus:
        // l'operateur voit ce qui reste en attente et peut assumer la sortie.
        setBlockedBy({ pending, lost });
        return;
      }

      if (lost > 0) {
        // Des entrees ont ete definitivement refusees ou ont expire pendant le
        // drain. C'est la SEULE occasion de le dire: elles n'existent plus.
        toast({
          title: t('logoutBlocked'),
          description: t('logoutLostDesc', { count: lost }),
          variant: 'destructive',
        });
      }

      await fetch('/api/auth/signout', { method: 'POST' });
    } catch {
      // Le nettoyage local a echoue (IndexedDB indisponible, quota). On ne piege
      // PAS l'utilisateur sur une tablette partagee: la deconnexion prime.
      await fetch('/api/auth/signout', { method: 'POST' }).catch(() => {});
    } finally {
      setLoggingOut(false);
    }
    // Rechargement complet VOULU: sur une tablette partagee, la deconnexion
    // doit vider tout l'etat client (caches de requetes, file hors ligne). Une
    // navigation `router.push` le garderait en memoire.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- rechargement complet voulu a la deconnexion (2026-11-13)
    window.location.assign('/login');
  };

  return (
    <>
      <AlertDialog open={blockedBy !== null} onOpenChange={(open) => !open && setBlockedBy(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('logoutBlocked')}</AlertDialogTitle>
            {/* Le texte dit ce qui se passe vraiment: les commandes ne sont pas
                perdues, elles attendent le retour de CETTE personne sur CETTE
                tablette. Sans cette phrase, "se déconnecter quand même" serait
                un choix a l'aveugle sur de l'argent deja encaisse. */}
            <AlertDialogDescription>
              {blockedBy && blockedBy.lost > 0
                ? t('logoutLostDesc', { count: blockedBy.lost })
                : t('logoutBlockedDesc', { count: blockedBy?.pending ?? 0 })}
              {!(blockedBy && blockedBy.lost > 0) && (
                <span className="mt-2 block">{t('logoutForceExplain')}</span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={loggingOut}>{t('logoutStay')}</AlertDialogCancel>
            <AlertDialogAction
              disabled={loggingOut}
              onClick={() => {
                setBlockedBy(null);
                void handleLogout(true);
              }}
            >
              {t('logoutForce')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            // Toujours: un nom long est coupe en ellipsis dans la barre laterale,
            // l'infobulle le donne en entier.
            title={userName || t('accountMenu')}
            className={cn(
              'flex h-12 w-full items-center gap-2 rounded-[0.625rem] text-[var(--sidebar-foreground)] hover:bg-[var(--sidebar-accent)]',
              collapsed ? 'justify-center px-0' : 'justify-start px-2',
            )}
          >
            <Avatar className="size-8 rounded-[0.625rem]">
              <AvatarFallback className="rounded-[0.625rem] bg-secondary text-xs font-semibold text-secondary-foreground">
                {initials}
              </AvatarFallback>
            </Avatar>
            {!collapsed && (
              <>
                {/* Troncature voulue (infobulle sur le bouton): reconnue par le
                    garde-fou tests/journeys/09 via data-troncature-voulue. */}
                <span
                  className="flex min-w-0 flex-1 flex-col text-left leading-tight"
                  data-troncature-voulue=""
                >
                  <span className="truncate text-[13px] font-semibold">
                    {userName || t('accountMenu')}
                  </span>
                  <span className="truncate text-xs text-[var(--muted-foreground)]">
                    {t('planLabel', { plan: planName })}
                  </span>
                </span>
                <HugeiconsIcon
                  icon={UnfoldMoreIcon}
                  size={14}
                  strokeWidth={1.5}
                  className="shrink-0 text-[var(--muted-foreground)]"
                />
              </>
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side={collapsed ? 'right' : 'top'}
          align={collapsed ? 'end' : 'start'}
          className="w-56"
        >
          <DropdownMenuLabel>
            <span className="flex flex-col">
              <span className="truncate text-[13px] font-semibold">
                {userName || t('accountMenu')}
              </span>
              <span className="truncate text-xs font-normal text-[var(--muted-foreground)]">
                {userEmail || `${tenantSlug}.attabl.com`}
              </span>
            </span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {onOpenSettings ? (
            <>
              <DropdownMenuItem onClick={() => onOpenSettings('compte')}>
                <HugeiconsIcon icon={UserCircleIcon} size={16} strokeWidth={1.5} />
                {t('accountMenu')}
              </DropdownMenuItem>
              {canOpen('/settings') && (
                <DropdownMenuItem onClick={() => onOpenSettings('etablissement')}>
                  <HugeiconsIcon icon={SlidersHorizontalIcon} size={16} strokeWidth={1.5} />
                  {t('navSettingsShort')}
                </DropdownMenuItem>
              )}
            </>
          ) : (
            canOpen('/settings') && (
              <>
                <DropdownMenuItem asChild>
                  <Link href={`${basePath}/settings`} prefetch={false}>
                    <HugeiconsIcon icon={UserCircleIcon} size={16} strokeWidth={1.5} />
                    {t('accountMenu')}
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href={`${basePath}/settings`} prefetch={false}>
                    <HugeiconsIcon icon={SlidersHorizontalIcon} size={16} strokeWidth={1.5} />
                    {t('navSettingsShort')}
                  </Link>
                </DropdownMenuItem>
              </>
            )
          )}
          {canOpen('/subscription') && (
            <DropdownMenuItem asChild>
              <Link href={`${basePath}/subscription`} prefetch={false}>
                <HugeiconsIcon icon={CreditCardIcon} size={16} strokeWidth={1.5} />
                <span className="flex-1">{t('navSubscription')}</span>
                <Badge
                  variant="secondary"
                  className="font-mono text-[10px] uppercase tracking-wider"
                >
                  {planRaw}
                </Badge>
              </Link>
            </DropdownMenuItem>
          )}
          <DropdownMenuItem asChild>
            <Link href={`${basePath}/support`} prefetch={false}>
              <HugeiconsIcon icon={HelpCircleIcon} size={16} strokeWidth={1.5} />
              {t('navSupport')}
            </Link>
          </DropdownMenuItem>
          {/* Beta : formulaire de retours des testeurs, sur le site principal (le tableau
              de bord vit sur le sous-domaine du restaurant). A retirer apres la beta. */}
          <DropdownMenuItem asChild>
            <Link href={getMainAppPath('/beta/retours')} target="_blank" rel="noopener">
              <HugeiconsIcon icon={Idea01Icon} size={16} strokeWidth={1.5} />
              {t('navBetaFeedback')}
            </Link>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {/* onSelect preventDefault: garde le menu monte pendant l'attente du
            nettoyage, sinon Radix le demonte au clic et l'item disparait sous le
            doigt avant meme que le message de blocage puisse s'afficher. */}
          <DropdownMenuItem
            asChild
            className="text-[var(--destructive)]"
            onSelect={(e) => e.preventDefault()}
          >
            {/* La fleche est obligatoire: passer handleLogout directement lui
              donnerait l'evenement de clic comme argument `force` - un objet,
              donc toujours vrai - et chaque deconnexion serait forcee en
              silence, sans la moindre confirmation. */}
            <Button
              type="button"
              onClick={() => handleLogout()}
              disabled={loggingOut}
              variant="ghost"
              className="h-auto w-full justify-start gap-2 px-2.5 py-2 font-normal text-[var(--destructive)] hover:bg-[var(--accent)] hover:text-[var(--destructive)]"
            >
              <HugeiconsIcon icon={Logout01Icon} size={16} strokeWidth={1.5} />
              {t('logout')}
            </Button>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
