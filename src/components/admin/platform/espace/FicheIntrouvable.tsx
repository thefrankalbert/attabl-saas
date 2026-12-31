'use client';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Carte, DISCRET } from './morceaux';
import { useMots } from './use-mots';

/** Adresse gardee d'un restaurant supprime depuis, ou mal recopiee. */
export function FicheIntrouvable({ onRetour }: { onRetour: () => void }) {
  const { t } = useMots();
  return (
    <div className="p-4 md:p-5">
      <Carte className="flex flex-col items-center gap-3 px-6 py-14 text-center">
        <p className="text-sm font-medium">{t('fiche.introuvable')}</p>
        <Button
          variant="ghost"
          onClick={onRetour}
          className={cn(DISCRET, 'text-[13px] max-lg:h-11')}
        >
          {t('fiche.retour')}
        </Button>
      </Carte>
    </div>
  );
}
