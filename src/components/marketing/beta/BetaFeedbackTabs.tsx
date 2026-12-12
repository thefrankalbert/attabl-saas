'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Idea01Icon, Message02Icon } from '@hugeicons/core-free-icons';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { BetaExperienceForm } from './BetaExperienceForm';
import { BetaIdeaForm } from './BetaIdeaForm';
import { BetaFeedbackThanks } from './BetaFeedbackThanks';
import type { BetaRecap } from './beta-config';

type Tab = 'experience' | 'fonctionnalite';

const TRIGGER =
  'h-auto min-h-[44px] min-w-0 gap-2 whitespace-normal rounded-lg py-2 text-center text-sm leading-tight font-semibold sm:text-[15px] text-zinc-600 data-[state=active]:bg-white data-[state=active]:text-zinc-950 data-[state=active]:shadow-xs dark:text-zinc-400 dark:data-[state=active]:bg-zinc-950 dark:data-[state=active]:text-zinc-50 [&_svg]:size-4';

/** Retours : deux onglets (experience, idee) puis remerciement. L'en-tete est dans la page. */
export function BetaFeedbackTabs() {
  const t = useTranslations('betaFeedback');
  const [tab, setTab] = useState<Tab>('experience');
  const [recap, setRecap] = useState<BetaRecap | null>(null);
  // Change a chaque retour du remerciement : les formulaires repartent vides.
  const [round, setRound] = useState(0);

  function back(next: Tab) {
    setTab(next);
    setRecap(null);
    setRound((r) => r + 1);
  }

  return (
    <Tabs
      key={round}
      value={tab}
      onValueChange={(v) => setTab(v as Tab)}
      className="flex flex-col gap-4"
    >
      {/* Zone vive stable : son texte change a l'envoi, les lecteurs d'ecran l'annoncent. */}
      <p role="status" className="sr-only">
        {recap ? t('thanks.title', { name: recap.prenom }) : ''}
      </p>
      <TabsList
        className={`grid h-auto w-full grid-cols-2 gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-900 ${recap ? 'invisible' : ''}`}
        aria-hidden={recap !== null}
        inert={recap !== null}
      >
        <TabsTrigger value="experience" className={TRIGGER}>
          <HugeiconsIcon icon={Message02Icon} strokeWidth={1.5} />
          {t('tabs.experience')}
        </TabsTrigger>
        <TabsTrigger value="fonctionnalite" className={TRIGGER}>
          <HugeiconsIcon icon={Idea01Icon} strokeWidth={1.5} />
          {t('tabs.idea')}
        </TabsTrigger>
      </TabsList>
      <p className="text-[13px] text-encre/60 dark:text-white/60">{t('note')}</p>
      {/*
        Les deux onglets (forceMount : un retour commence survit au changement d'onglet)
        et le remerciement sont des cartes empilees dans la meme case de grille, alignees
        en haut : la carte visible epouse son contenu, les autres reservent la hauteur
        dessous. Le pied de page ne bouge donc ni au changement d'onglet, ni a l'envoi.
      */}
      <div className="grid items-start">
        <TabsContent
          value="experience"
          forceMount
          aria-hidden={recap !== null || tab !== 'experience'}
          inert={recap !== null || tab !== 'experience'}
          className={`col-start-1 row-start-1 mt-0 data-[state=inactive]:invisible ${recap ? 'invisible' : ''}`}
        >
          <BetaExperienceForm onSent={setRecap} />
        </TabsContent>
        <TabsContent
          value="fonctionnalite"
          forceMount
          aria-hidden={recap !== null || tab !== 'fonctionnalite'}
          inert={recap !== null || tab !== 'fonctionnalite'}
          className={`col-start-1 row-start-1 mt-0 data-[state=inactive]:invisible ${recap ? 'invisible' : ''}`}
        >
          <BetaIdeaForm onSent={setRecap} />
        </TabsContent>
        {recap && (
          <div className="col-start-1 row-start-1">
            <BetaFeedbackThanks
              recap={recap}
              onOther={() => back(recap.kind === 'experience' ? 'fonctionnalite' : 'experience')}
              onAnother={() => back(recap.kind)}
            />
          </div>
        )}
      </div>
    </Tabs>
  );
}
