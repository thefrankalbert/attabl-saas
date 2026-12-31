'use client';

import { useId } from 'react';
import { useLocale } from 'next-intl';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceDot,
  ReferenceLine,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartContainer, ChartTooltip } from '@/components/ui/chart';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import type { CollectedMonth } from '@/services/platform-dashboard.service';
import { GrandeSomme } from './Chiffre';
import { deviseCourbe, graduations, moisVedette } from './montants';
import { useMots } from './use-mots';

const TRAIT = 'var(--bleu)';
const HAUT = '[stop-opacity:0.2] dark:[stop-opacity:0.38]';

function Bulle({ m }: { m: CollectedMonth }) {
  const { mois } = useMots();
  return (
    <div className="w-max rounded-lg border border-foreground/10 bg-app-card px-3 py-1.5 text-center shadow-[0_8px_24px_-6px_rgb(16_24_40/0.18)] dark:bg-app-elevated dark:shadow-xl dark:shadow-black/50">
      <p className="text-xs text-app-text-secondary max-md:text-[13px]">
        {mois(m.month, 'complet')}
      </p>
      <p className="text-sm font-semibold tabular-nums text-app-text">
        <GrandeSomme amounts={m} unite="" />
      </p>
    </div>
  );
}

function BulleSurvol({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload: { source: CollectedMonth } }[];
}) {
  const m = active ? payload?.[0]?.payload.source : undefined;
  return m ? <Bulle m={m} /> : null;
}

const LARGEUR = 180;

/** La bulle du mois mis en avant, collee a son point et jamais hors du cadre. */
function BulleVedette({
  viewBox,
  mois,
  cote,
}: {
  viewBox?: { x?: number; y?: number };
  mois: CollectedMonth;
  cote: 'gauche' | 'centre' | 'droite';
}) {
  const recul = { gauche: LARGEUR + 8, centre: LARGEUR / 2, droite: -8 }[cote];
  return (
    <foreignObject
      x={(viewBox?.x ?? 0) - recul}
      y={Math.max(0, (viewBox?.y ?? 0) - 62)}
      width={LARGEUR}
      height={56}
      className="pointer-events-none overflow-visible"
    >
      <div
        className={cn(
          'flex',
          cote === 'gauche' && 'justify-end',
          cote === 'centre' && 'justify-center',
        )}
      >
        <Bulle m={mois} />
      </div>
    </foreignObject>
  );
}

/** Les mois d'argent encaisse, un mois mis en avant avec sa bulle. */
export function GraphiqueEncaisse({
  mois,
  className,
}: {
  mois: CollectedMonth[];
  className?: string;
}) {
  const telephone = useIsMobile();
  const locale = useLocale();
  const { t, mois: nomDuMois } = useMots();
  const fond = useId();
  const devise = deviseCourbe(mois);
  const points = mois.map((m) => ({
    cle: m.month,
    valeur: devise === 'fcfa' ? m.fcfa : m[devise] / 100,
    source: m,
  }));
  const pas = graduations(Math.max(...points.map((p) => p.valeur)));
  const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 });
  const rang = moisVedette(points.map((p) => p.valeur));
  const vedette = points[rang];
  const place = rang / (points.length - 1);
  let cote: 'gauche' | 'centre' | 'droite' = 'centre';
  // Au telephone la courbe monte a droite du point : le cote libre est a gauche.
  if (place > (telephone ? 0.5 : 0.8)) cote = 'gauche';
  else if (place < 0.25) cote = 'droite';
  return (
    <ChartContainer
      config={{ valeur: { label: t('encaisse.serie'), color: TRAIT } }}
      className={cn('aspect-auto w-full text-xs text-app-text-muted max-md:text-[13px]', className)}
    >
      <AreaChart
        data={points}
        margin={{ top: 14, right: 22, bottom: 0, left: 0 }}
        accessibilityLayer
      >
        <defs>
          <linearGradient id={fond} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={TRAIT} className={HAUT} />
            <stop offset="100%" stopColor={TRAIT} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="currentColor" strokeOpacity={0.14} strokeDasharray="2 5" />
        <XAxis
          dataKey="cle"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          height={26}
          ticks={
            telephone && points.length === 12
              ? [0, 3, 6, 9, 11].map((i) => points[i].cle)
              : undefined
          }
          interval={0}
          tick={{ fill: 'currentColor' }}
          tickFormatter={(cle: string) => nomDuMois(cle, 'court')}
        />
        <YAxis
          width={46}
          tickLine={false}
          axisLine={false}
          ticks={pas}
          domain={[0, pas.at(-1) || 1]}
          tick={{ fill: 'currentColor' }}
          tickFormatter={(n: number) => compact.format(n)}
        />
        <ChartTooltip cursor={{ stroke: TRAIT, strokeOpacity: 0.4 }} content={<BulleSurvol />} />
        <Area
          dataKey="valeur"
          type="monotone"
          stroke={TRAIT}
          strokeWidth={2.5}
          fill={`url(#${fond})`}
          isAnimationActive={false}
          activeDot={{ r: 4, fill: TRAIT, stroke: 'var(--app-card)', strokeWidth: 2 }}
        />
        {vedette && <ReferenceLine x={vedette.cle} stroke={TRAIT} strokeOpacity={0.45} />}
        {vedette && (
          <ReferenceDot
            x={vedette.cle}
            y={vedette.valeur}
            r={12}
            fill={TRAIT}
            fillOpacity={0.22}
            stroke="none"
          />
        )}
        {vedette && (
          <ReferenceDot
            x={vedette.cle}
            y={vedette.valeur}
            r={5}
            fill={TRAIT}
            stroke="white"
            strokeWidth={2}
            label={<BulleVedette mois={vedette.source} cote={cote} />}
          />
        )}
      </AreaChart>
    </ChartContainer>
  );
}

/** Mini courbe d'une carte de chiffre. */
export function MiniCourbe({ mois, className }: { mois: CollectedMonth[]; className?: string }) {
  const fond = useId();
  const devise = deviseCourbe(mois);
  return (
    <ChartContainer
      config={{ valeur: { color: TRAIT } }}
      className={cn('aspect-auto', className)}
      aria-hidden
    >
      <AreaChart
        data={mois.map((m) => ({ valeur: m[devise] }))}
        margin={{ top: 3, right: 0, bottom: 0, left: 0 }}
        accessibilityLayer={false}
      >
        <defs>
          <linearGradient id={fond} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={TRAIT} className={HAUT} />
            <stop offset="100%" stopColor={TRAIT} stopOpacity={0} />
          </linearGradient>
        </defs>
        <Area
          dataKey="valeur"
          type="monotone"
          stroke={TRAIT}
          strokeWidth={1.5}
          fill={`url(#${fond})`}
          isAnimationActive={false}
        />
      </AreaChart>
    </ChartContainer>
  );
}
