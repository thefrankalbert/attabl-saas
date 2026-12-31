'use client';

import { useState } from 'react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import type { CollectedMonth } from '@/services/platform-dashboard.service';
import { GrandeSomme } from './Chiffre';
import { GraphiqueEncaisse } from './GraphiqueEncaisse';
import { estVide, totalDe } from './montants';
import { Carte, DISCRET, Illisible, PETIT } from './morceaux';
import { useMots } from './use-mots';

const PERIODES = ['12', '6', '3'];

/** L'argent encaisse, sur les mois choisis. `null` : la lecture des paiements a rate. */
export function Courbe({ mois }: { mois: CollectedMonth[] | null }) {
  const { t } = useMots();
  const [periode, setPeriode] = useState(PERIODES[0]);
  const choisis = mois?.slice(-Number(periode));
  const total = choisis && totalDe(choisis);
  const vide = !!total && estVide(total);
  return (
    <Carte className="flex flex-col max-xl:order-3 xl:col-span-7">
      <div className="flex items-start justify-between gap-3 px-4 pt-4">
        <div>
          <h2 className="text-[13px] text-app-text-secondary">
            {t('courbe.titre', { nombre: Number(periode) })}
          </h2>
          {total ? (
            <p className="mt-1 text-[28px] font-semibold leading-9 tracking-tight tabular-nums">
              <GrandeSomme amounts={total} unite="ml-1.5 text-sm font-normal text-app-text-muted" />
            </p>
          ) : (
            <Illisible quoi={t('illisible.paiements')} className="mt-3 pb-4" />
          )}
          {vide && <p className={cn('text-app-text-muted', PETIT)}>{t('courbe.vide')}</p>}
        </div>
        {total && (
          <Select value={periode} onValueChange={setPeriode}>
            <SelectTrigger
              aria-label={t('courbe.choisir')}
              className={cn(
                DISCRET,
                'h-9 w-auto [&>svg]:text-app-text-muted [&>svg]:opacity-100 shrink-0 gap-1.5 rounded-lg px-3 text-[13px] font-normal max-md:h-11',
              )}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {PERIODES.map((p) => (
                <SelectItem key={p} value={p} className="max-md:min-h-11">
                  {t('courbe.mois', { nombre: Number(p) })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      {choisis && (
        <GraphiqueEncaisse
          mois={choisis}
          className="mt-2 h-56 min-h-0 px-2 pb-3 max-xl:flex-none xl:h-auto xl:flex-1"
        />
      )}
    </Carte>
  );
}
