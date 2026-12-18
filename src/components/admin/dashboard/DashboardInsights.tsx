'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { PieChart01Icon, Restaurant01Icon } from '@hugeicons/core-free-icons';
import { useLocale, useTranslations } from 'next-intl';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { SectionCard } from '@/components/admin/shared/SectionCard';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useDashboardInsights } from '@/hooks/queries/useDashboardInsights';
import type { DashboardRange } from '@/lib/dashboard/range';
import type { MoneyReadLevel } from '@/lib/auth/money-read-level';
import { getSegmentFamily } from '@/lib/segment-terms';
import { useHydrated } from '@/hooks/useHydrated';

// L'anneau tire Recharts: charge a la demande, la carte reserve sa hauteur.
const CategoryDonut = dynamic(() => import('./CategoryDonut').then((m) => m.CategoryDonut), {
  ssr: false,
  loading: () => <Skeleton className="mx-auto size-[200px] rounded-full" />,
});

export interface DashboardInsightProps {
  tenantId: string;
  timeZone?: string;
  range: DashboardRange;
  level: MoneyReadLevel;
  adminBase: string;
  establishmentType?: string;
  /** `reports.money` (repartition par categorie). */
  canViewRevenue: boolean;
  /** `reports.menu` (plats les plus commandes, en plus de `reports.money`). */
  canViewMenu: boolean;
  /**
   * Le plan ouvre les rapports (`canAccessFeature('canAccessReports', ...)`, lu par
   * la page serveur). Le verrou vient de la, jamais d'une erreur de la base.
   */
  reportsAvailable: boolean;
  /** Le membre peut ouvrir /reports (lien "Tout voir") et /subscription (lien du plan). */
  canOpenReports: boolean;
  canOpenSubscription: boolean;
  /** Montant en unites mineures -> texte complet / compact. */
  formatValue: (minor: number) => string;
  compactValue: (minor: number) => string;
}

const RANGE_LABEL_KEY = {
  today: 'periodToday',
  yesterday: 'periodYesterday',
  '7d': 'period7d',
  '30d': 'period30d',
} as const;

/** Les deux cartes lisent la MEME requete (meme cle): un seul appel reseau. */
function useInsights(p: DashboardInsightProps) {
  const t = useTranslations('admin');
  const locale = useLocale();
  const locked = !p.reportsAvailable;
  const query = useDashboardInsights({
    tenantId: p.tenantId,
    timeZone: p.timeZone,
    range: p.range,
    level: p.level,
    canViewRevenue: p.canViewRevenue,
    wantCategories: !locked && p.canViewRevenue,
    wantTopDishes: !locked && p.canViewRevenue && p.canViewMenu,
    establishmentType: p.establishmentType,
    locale,
    othersLabel: t('categoryOthers'),
  });
  // Meme garde que les cartes: pas de cache d'appareil pendant l'hydratation.
  const hydrated = useHydrated();
  return { locked, query, pending: !hydrated || query.isPending };
}

function SeeAllLink({ p }: { p: DashboardInsightProps }) {
  const t = useTranslations('admin');
  if (!p.canOpenReports) return null;
  return (
    <Button asChild variant="outline" size="sm">
      <Link href={`${p.adminBase}/reports`} prefetch={false}>
        {t('seeAll')}
      </Link>
    </Button>
  );
}

function LockedBody({ p }: { p: DashboardInsightProps }) {
  const t = useTranslations('admin');
  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">{t('insightsLocked')}</p>
      {p.canOpenSubscription && (
        <Button asChild variant="outline" size="sm" className="w-fit">
          <Link href={`${p.adminBase}/subscription`} prefetch={false}>
            {t('insightsLockedCta')}
          </Link>
        </Button>
      )}
    </div>
  );
}

function ErrorBody() {
  const t = useTranslations('admin');
  return <p className="text-sm text-muted-foreground">{t('insightsError')}</p>;
}

function LoadingBody({ rows }: { rows: number }) {
  return (
    <div className="grid gap-3" aria-hidden="true">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-8 w-full" />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------

/** Ventes par categorie (anneau). Cachee si la base refuse la lecture a ce membre. */
export function CategoryInsightCard(p: DashboardInsightProps) {
  const t = useTranslations('admin');
  const tReports = useTranslations('reports');
  const locale = useLocale();
  const { locked, query, pending } = useInsights(p);
  const title = t('categoryTitle');

  if (locked) {
    return (
      <SectionCard icon={PieChart01Icon} title={title}>
        <LockedBody p={p} />
      </SectionCard>
    );
  }
  if (pending) {
    return (
      <SectionCard icon={PieChart01Icon} title={title}>
        <LoadingBody rows={5} />
      </SectionCard>
    );
  }
  const section = query.data?.categories;
  if (query.isError || section?.status === 'unavailable') {
    return (
      <SectionCard icon={PieChart01Icon} title={title}>
        <ErrorBody />
      </SectionCard>
    );
  }
  // Droit refuse par la base (42501), ou section non demandee: pas de carte.
  if (!section || section.status !== 'ok') return null;

  const slices = section.data;
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 });

  return (
    <SectionCard icon={PieChart01Icon} title={title} action={<SeeAllLink p={p} />}>
      {slices.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">{t('insightsEmpty')}</p>
      ) : (
        <>
          <CategoryDonut
            slices={slices}
            othersLabel={t('categoryOthers')}
            centerLabel={t(RANGE_LABEL_KEY[p.range])}
            centerValue={p.compactValue(total)}
            formatValue={p.formatValue}
          />
          <ul className="mt-4 grid gap-3 text-sm">
            {slices.map((s) => (
              <li
                key={s.key}
                className="grid grid-cols-[8px_minmax(0,1fr)_auto_44px] items-center gap-2"
              >
                <span
                  className="size-2 rounded-[2px]"
                  style={{ background: s.fill }}
                  aria-hidden="true"
                />
                <span className="min-w-0 break-words leading-snug">
                  {s.isOthers ? t('categoryOthers') : s.name}
                </span>
                <span className="tabular-nums text-muted-foreground">{p.formatValue(s.value)}</span>
                <span className="text-right font-medium tabular-nums">
                  {percent.format(s.percent / 100)}
                </span>
              </li>
            ))}
          </ul>
          {/* Le chiffre d'affaires compte les paiements recus, cette repartition les
              commandes passees: on le dit plutot que de laisser croire a une erreur. */}
          <p className="mt-4 text-xs text-muted-foreground">{tReports('categoryBreakdownBasis')}</p>
        </>
      )}
    </SectionCard>
  );
}

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('');

/** Plats les plus commandes (quantites vendues sur la periode, hors boissons). */
export function TopDishesInsightCard(p: DashboardInsightProps) {
  const t = useTranslations('admin');
  const tSeg = useTranslations('segment');
  const { locked, query, pending } = useInsights(p);
  const family = getSegmentFamily(p.establishmentType);
  // Un bar ne vend que des boissons: ni "plats", ni "article" au sens du segment.
  const isBar = p.establishmentType === 'bar';
  const title = isBar ? t('topItemsTitleBar') : tSeg(`${family}.topItemsTitle`);

  if (locked) {
    return (
      <SectionCard icon={Restaurant01Icon} title={title}>
        <LockedBody p={p} />
      </SectionCard>
    );
  }
  if (pending) {
    return (
      <SectionCard icon={Restaurant01Icon} title={title}>
        <LoadingBody rows={5} />
      </SectionCard>
    );
  }
  const section = query.data?.topDishes;
  if (query.isError || section?.status === 'unavailable') {
    return (
      <SectionCard icon={Restaurant01Icon} title={title}>
        <ErrorBody />
      </SectionCard>
    );
  }
  if (!section || section.status !== 'ok') return null;

  const dishes = section.data;
  return (
    <SectionCard icon={Restaurant01Icon} title={title} action={<SeeAllLink p={p} />}>
      {dishes.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">{t('insightsEmpty')}</p>
      ) : (
        <div className="overflow-hidden rounded-lg border border-app-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="px-2">
                  {isBar ? t('colItemBar') : tSeg(`${family}.item`)}
                </TableHead>
                <TableHead className="px-2 text-right">{t('colQty')}</TableHead>
                <TableHead className="px-2 text-right">{t('colAmount')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {dishes.map((d) => (
                <TableRow key={d.id}>
                  {/* Le nom prend la place que les chiffres laissent et passe a la ligne. */}
                  <TableCell className="w-full px-2">
                    <div className="flex items-center gap-2">
                      <Avatar className="size-7 shrink-0 rounded-md">
                        {d.imageUrl ? (
                          <AvatarImage src={d.imageUrl} alt="" className="object-cover" />
                        ) : null}
                        <AvatarFallback className="rounded-md bg-app-elevated text-[10px] text-app-text-muted">
                          {initials(d.name)}
                        </AvatarFallback>
                      </Avatar>
                      <span className="min-w-0 break-words leading-snug">{d.name}</span>
                    </div>
                  </TableCell>
                  <TableCell className="px-2 text-right tabular-nums">{d.quantity}</TableCell>
                  <TableCell className="whitespace-nowrap px-2 text-right tabular-nums">
                    {d.revenue === null ? (
                      <>
                        <span className="text-muted-foreground" aria-hidden="true">
                          -
                        </span>
                        <span className="sr-only">{t('kpiMasked')}</span>
                      </>
                    ) : (
                      p.formatValue(d.revenue)
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </SectionCard>
  );
}
