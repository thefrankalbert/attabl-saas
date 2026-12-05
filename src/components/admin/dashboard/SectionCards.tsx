'use client';

import { ArrowDownRight01Icon, ArrowUpRight01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { IconTile } from './IconTile';

export type SectionCardData = {
  /** KPI title (e.g. "Chiffre du jour") */
  desc: string;
  /** Formatted main value (e.g. "287 500") */
  value: string;
  /** Optional trailing unit shown smaller (e.g. " FCFA", " / 14") */
  unit?: string;
  /** Montant reserve aux responsables: la valeur est masquee, un texte lecteur d'ecran le dit. */
  masked?: boolean;
  /** Formatted trend badge text (e.g. "+12%"); omitted when not computable */
  deltaText?: string;
  /** Trend direction - drives the up/down icon */
  up?: boolean;
  /** `neutral`: pas une tendance (occupation des tables), pastille grise sans fleche. */
  tone?: 'neutral';
  /** Footer line 1 (emphasised) */
  line1: string;
  /** Footer line 2 (muted) */
  line2: string;
  icon?: IconSvgElement;
};

interface SectionCardsProps {
  cards: SectionCardData[];
}

export function SectionCards({ cards }: SectionCardsProps) {
  const t = useTranslations('admin');
  return (
    <div
      data-testid="dashboard-kpis"
      className={cn(
        // Breakpoints de VIEWPORT (regle admin): jamais de container query.
        'grid grid-cols-1 gap-4 md:grid-cols-2',
        cards.length >= 4 ? 'xl:grid-cols-4' : cards.length === 3 ? 'xl:grid-cols-3' : undefined,
      )}
    >
      {cards.map((c) => (
        <Card key={c.desc} className="flex min-w-0 flex-col">
          <CardHeader className="flex-row items-start gap-3 space-y-0 p-5 pb-3">
            {c.icon && <IconTile icon={c.icon} />}
            <div className="min-w-0 flex-1">
              <CardDescription>{c.desc}</CardDescription>
              <CardTitle className="mt-1 text-2xl font-semibold leading-tight tracking-tight tabular-nums 2xl:text-3xl">
                <span className="whitespace-nowrap" aria-hidden={c.masked || undefined}>
                  {c.value}
                </span>
                {c.masked && <span className="sr-only">{t('kpiMasked')}</span>}
                {c.unit && (
                  <span className="text-sm font-normal tracking-normal text-muted-foreground">
                    {c.unit}
                  </span>
                )}
              </CardTitle>
            </div>
          </CardHeader>
          <CardFooter className="mt-auto flex-col items-start gap-1 px-5 pb-5 pt-0 text-sm">
            {/* Une tendance n'a pas de sens sous une valeur masquee. */}
            {!c.masked && (
              <div className="flex flex-wrap items-center gap-2">
                {c.deltaText && (
                  <Badge
                    variant={c.tone === 'neutral' ? 'secondary' : c.up ? 'success' : 'destructive'}
                    className="gap-1"
                  >
                    {c.tone !== 'neutral' && (
                      <HugeiconsIcon
                        icon={c.up ? ArrowUpRight01Icon : ArrowDownRight01Icon}
                        size={12}
                        strokeWidth={1.5}
                      />
                    )}
                    {c.deltaText}
                  </Badge>
                )}
                <p className="font-medium">{c.line1}</p>
              </div>
            )}
            <p className="text-muted-foreground">{c.line2}</p>
          </CardFooter>
        </Card>
      ))}
    </div>
  );
}
