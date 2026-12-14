'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import { UserAdd01Icon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { buildRoleConfig } from '@/lib/role-config';
import type { StaffPoste } from '@/types/permission.types';

interface TeamStarterCardProps {
  /** Le proprietaire a dit gerer seul : carte d'information, aucun bouton. */
  solo: boolean;
  /** Postes de depart que l'acteur peut donner (type et taille de l'etablissement). */
  postes: readonly StaffPoste[];
  /** Ouvre l'invitation avec ce poste coche. */
  onInvite: (poste: StaffPoste) => void;
}

/**
 * Carte au-dessus de la liste tant que le proprietaire est seul : propose les
 * postes de depart de son type d'etablissement (un lien WhatsApp par personne),
 * ou dit qu'il gere seul. Ne cree aucun compte et ne donne aucun droit.
 */
export default function TeamStarterCard({ solo, postes, onInvite }: TeamStarterCardProps) {
  const t = useTranslations('users');
  const config = buildRoleConfig(t);

  if (solo) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('teamSoloTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-app-text-secondary">{t('teamSoloBody')}</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('teamStarterTitle')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-app-text-secondary">
          {t('teamStarterBody', { postes: postes.map((p) => config[p].label).join(', ') })}
        </p>
        <div className="flex flex-wrap gap-2">
          {postes.map((poste) => (
            <Button
              key={poste}
              type="button"
              variant="outline"
              onClick={() => onInvite(poste)}
              aria-label={t('teamStarterInviteAria', { poste: config[poste].label })}
              className="min-h-[44px] gap-2"
            >
              <HugeiconsIcon icon={UserAdd01Icon} size={16} strokeWidth={1.5} aria-hidden />
              {config[poste].label}
            </Button>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
