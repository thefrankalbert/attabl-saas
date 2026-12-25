'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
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
import { createClient } from '@/lib/supabase/client';
import { prepareLogoutInBrowser } from '@/lib/offline/browser-logout-cleanup';
import { logger } from '@/lib/logger';
import { SettingRow, SettingsGroup } from '@/components/admin/shared/SettingRow';
import { SecurityCheckIcon } from '@hugeicons/core-free-icons';

/**
 * "Connexion": changer son mot de passe (lien par e-mail, la meme route que
 * "mot de passe oublie") et fermer sa session sur tous les appareils.
 */
export default function SecurityAccountSection() {
  const t = useTranslations('settings');
  const { toast } = useToast();
  const [sendingLink, setSendingLink] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  // Operations a verifier deja annoncees : le prochain essai passe, sauf s'il y en a de nouvelles.
  const [lostSeen, setLostSeen] = useState(0);

  const sendPasswordLink = async () => {
    setSendingLink(true);
    try {
      const { data } = await createClient().auth.getUser();
      const email = data.user?.email;
      if (!email) throw new Error('no email on session');
      const res = await fetch('/api/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      if (res.status === 429) {
        toast({ title: t('passwordLinkTooMany'), variant: 'destructive' });
        return;
      }
      if (!res.ok) throw new Error(`forgot-password ${res.status}`);
      toast({ title: t('passwordLinkSent', { email }) });
    } catch (err) {
      logger.error('Password change link failed', err);
      toast({ title: t('passwordLinkError'), variant: 'destructive' });
    } finally {
      setSendingLink(false);
    }
  };

  // Meme chemin que "Se deconnecter" du menu du compte: on vide d'abord la file
  // des commandes en attente. Si elle ne se vide pas, on ne deconnecte PAS (ces
  // commandes seraient perdues) et on dit pourquoi.
  const signOutEverywhere = async () => {
    setSigningOut(true);
    try {
      const { blocked, pending, lost } = await prepareLogoutInBrowser({ force: false });
      if (blocked && pending === 0 && lost <= lostSeen) {
        await prepareLogoutInBrowser({ force: true });
      } else if (blocked) {
        setLostSeen(pending === 0 ? lost : 0);
        setConfirmOpen(false);
        toast({
          title: pending > 0 ? t('signOutBlocked') : t('signOutListLeft', { count: lost }),
          variant: 'destructive',
        });
        return;
      }
      // scope=global: toutes les sessions du compte sont revoquees (la
      // deconnexion du menu du compte, elle, ne ferme que cet appareil).
      const res = await fetch('/api/auth/signout?scope=global', { method: 'POST' });
      // Succes = la route a revoque les sessions et redirige vers /login (fetch
      // suit la redirection). Un 429 ou un echec de revocation n'est PAS une
      // deconnexion: on le dit et on reste ici, plutot que de faire croire que
      // les autres appareils sont fermes.
      if (!res.ok) {
        toast({
          title: res.status === 429 ? t('signOutTooMany') : t('signOutError'),
          variant: 'destructive',
        });
        return;
      }
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- rechargement complet voulu a la deconnexion, comme le menu du compte (2026-11-24)
      window.location.assign('/login');
    } catch (err) {
      logger.error('Sign out everywhere failed', err);
      toast({ title: t('signOutError'), variant: 'destructive' });
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <SettingsGroup
      icon={SecurityCheckIcon}
      title={t('securityAccessTitle')}
      description={t('securityAccessDesc')}
    >
      <SettingRow label={t('passwordRowTitle')} description={t('passwordRowDesc')}>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={sendPasswordLink}
          disabled={sendingLink}
        >
          {t('passwordSendLink')}
        </Button>
      </SettingRow>
      <SettingRow label={t('devicesRowTitle')} description={t('devicesRowDesc')}>
        <Button type="button" variant="outline" size="sm" onClick={() => setConfirmOpen(true)}>
          {t('signOutEverywhere')}
        </Button>
      </SettingRow>

      <AlertDialog open={confirmOpen} onOpenChange={(open) => !signingOut && setConfirmOpen(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('signOutConfirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('signOutConfirmDesc')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={signingOut}>{t('signOutCancel')}</AlertDialogCancel>
            <AlertDialogAction
              disabled={signingOut}
              onClick={(e) => {
                e.preventDefault();
                void signOutEverywhere();
              }}
            >
              {t('signOutEverywhere')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsGroup>
  );
}
