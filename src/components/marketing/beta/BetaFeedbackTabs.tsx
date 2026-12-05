'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Idea01Icon, Message02Icon } from '@hugeicons/core-free-icons';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { BlurFade } from '@/components/ui/blur-fade';
import { BetaExperienceForm } from './BetaExperienceForm';
import { BetaIdeaForm } from './BetaIdeaForm';
import { BetaFeedbackThanks } from './BetaFeedbackThanks';
import type { BetaRecap } from './beta-config';

type Tab = 'experience' | 'fonctionnalite';

const TRIGGER =
  'h-auto min-h-[44px] min-w-0 gap-2 whitespace-normal rounded-lg py-2 text-center text-sm leading-tight font-semibold sm:text-[15px] text-zinc-600 data-[state=active]:bg-white data-[state=active]:text-zinc-950 data-[state=active]:shadow-xs dark:text-zinc-400 dark:data-[state=active]:bg-zinc-950 dark:data-[state=active]:text-zinc-50 [&_svg]:size-4';

/** Page des retours : en-tete, deux onglets (experience, idee) puis remerciement. */
export function BetaFeedbackTabs() {
  const t = useTranslations('betaFeedback');
  const [tab, setTab] = useState<Tab>('experience');
  const [recap, setRecap] = useState<BetaRecap | null>(null);

  // Le remerciement remplace les onglets : au retour, les formulaires repartent vides.
  function back(next: Tab) {
    setTab(next);
    setRecap(null);
  }

  return (
    <BlurFade offset={14} blur="0px" duration={0.6}>
      <div className="text-center">
        <span className="text-[13px] font-semibold uppercase tracking-[0.02em] text-zinc-500 dark:text-zinc-400">
          {t('eyebrow')}
        </span>
        <h1 className="mt-3 text-[32px] font-semibold leading-[1.08] tracking-[-0.03em] text-zinc-950 sm:text-[40px] dark:text-zinc-50">
          {t('title')} <span className="whitespace-nowrap">{t('titleCta')}</span>
        </h1>
        <p className="mx-auto mt-4 max-w-[480px] text-[17px] leading-[1.5] text-zinc-600 dark:text-zinc-400">
          {t('subtitle')}
        </p>
      </div>

      <div className="mt-9 rounded-xl border border-zinc-200 bg-white p-5 shadow-[0_30px_60px_-40px_rgba(9,9,11,0.18)] sm:p-8 dark:border-zinc-800 dark:bg-zinc-950">
        {/* Zone vive stable (toujours montee) : son texte change a l'envoi, les lecteurs d'ecran l'annoncent. */}
        <p role="status" className="sr-only">
          {recap ? t('thanks.title', { name: recap.prenom }) : ''}
        </p>
        {recap ? (
          <BetaFeedbackThanks
            recap={recap}
            onOther={() => back(recap.kind === 'experience' ? 'fonctionnalite' : 'experience')}
            onAnother={() => back(recap.kind)}
          />
        ) : (
          <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="flex flex-col gap-6">
            <TabsList className="grid h-auto w-full grid-cols-2 gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-900">
              <TabsTrigger value="experience" className={TRIGGER}>
                <HugeiconsIcon icon={Message02Icon} strokeWidth={1.5} />
                {t('tabs.experience')}
              </TabsTrigger>
              <TabsTrigger value="fonctionnalite" className={TRIGGER}>
                <HugeiconsIcon icon={Idea01Icon} strokeWidth={1.5} />
                {t('tabs.idea')}
              </TabsTrigger>
            </TabsList>
            {/* forceMount : changer d'onglet ne vide pas un retour deja commence (Radix ne masque plus un panneau force : data-[state=inactive]:hidden le cache). */}
            <TabsContent
              value="experience"
              forceMount
              className="mt-0 data-[state=inactive]:hidden"
            >
              <BetaExperienceForm onSent={setRecap} />
            </TabsContent>
            <TabsContent
              value="fonctionnalite"
              forceMount
              className="mt-0 data-[state=inactive]:hidden"
            >
              <BetaIdeaForm onSent={setRecap} />
            </TabsContent>
          </Tabs>
        )}
      </div>
      <p className="mt-5 text-center text-[13px] text-zinc-500 dark:text-zinc-400">{t('note')}</p>
    </BlurFade>
  );
}
