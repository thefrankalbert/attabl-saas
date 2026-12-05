'use client';

import { Fragment } from 'react';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { MinusSignIcon, Tick02Icon } from '@hugeicons/core-free-icons';
import { PAGE_CONTAINER, SectionHeading } from '@/components/marketing/page/MarketingPage';
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { featureCategories, type ComparisonValue } from '../pricing-data';

function FeatureCell({
  value,
  unlimitedLabel,
  includedLabel,
  notIncludedLabel,
  supportLabels,
}: {
  value: ComparisonValue;
  unlimitedLabel: string;
  includedLabel: string;
  notIncludedLabel: string;
  supportLabels: { whatsappPro: string; whatsappBusiness: string; whatsappEnterprise: string };
}) {
  if (value === true)
    return (
      <>
        <HugeiconsIcon
          icon={Tick02Icon}
          size={18}
          strokeWidth={1.5}
          aria-hidden="true"
          className="mx-auto text-service"
        />
        <span className="sr-only">{includedLabel}</span>
      </>
    );
  if (value === false)
    return (
      <>
        <HugeiconsIcon
          icon={MinusSignIcon}
          size={18}
          strokeWidth={1.5}
          aria-hidden="true"
          className="mx-auto text-encre/60 dark:text-white/60"
        />
        <span className="sr-only">{notIncludedLabel}</span>
      </>
    );
  if ('kind' in value) {
    if (value.kind === 'unlimited') {
      return (
        <span className="text-[13px] font-medium text-encre dark:text-white">{unlimitedLabel}</span>
      );
    }
    const v = value.value;
    const resolved =
      v === 'whatsappPro'
        ? supportLabels.whatsappPro
        : v === 'whatsappBusiness'
          ? supportLabels.whatsappBusiness
          : v === 'whatsappEnterprise'
            ? supportLabels.whatsappEnterprise
            : v;
    return <span className="text-[13px] font-medium text-encre dark:text-white">{resolved}</span>;
  }
  return null;
}

const PLAN_NAMES = ['Starter', 'Pro', 'Business', 'Enterprise'];
const PRO_HL = 'bg-gris';

export function FeatureComparison() {
  const t = useTranslations('marketing.pricing');

  const supportLabels = {
    whatsappPro: t('comparison.categories.support.features.whatsappPro'),
    whatsappBusiness: t('comparison.categories.support.features.whatsappBusiness'),
    whatsappEnterprise: t('comparison.categories.support.features.whatsappEnterprise'),
  };
  const unlimitedLabel = t('comparison.unlimited');
  const includedLabel = t('comparison.included');
  const notIncludedLabel = t('comparison.notIncluded');
  const values = (f: (typeof featureCategories)[number]['features'][number]) => [
    f.starter,
    f.pro,
    f.business,
    f.enterprise,
  ];

  return (
    <section className="mt-16 text-encre lg:mt-24 dark:text-white">
      <div className={PAGE_CONTAINER}>
        <SectionHeading title={t('compareTitle')} lead={t('compareSubtitle')} />

        <div
          tabIndex={0}
          role="region"
          aria-label={t('comparison.regionLabel')}
          className="mt-10 overflow-x-auto border-y border-trait"
        >
          {/* min-w-[640px]: largeur plancher du tableau. C'est ce conteneur,
              focalisable, qui defile, et non l'enveloppe interne du composant
              Table (qu'on ne peut pas rendre focalisable). */}
          <div className="min-w-[640px]">
            <Table>
              <TableHeader>
                <TableRow className="border-b border-trait hover:bg-transparent">
                  <TableHead className="w-[40%] px-4 py-4 text-left text-[13px] font-medium text-encre dark:text-white">
                    {t('comparison.featureColumn')}
                  </TableHead>
                  {PLAN_NAMES.map((name) => (
                    <TableHead
                      key={name}
                      className={cn(
                        'w-[15%] px-2 py-4 text-center font-titre text-[18px] font-normal text-encre dark:text-white',
                        name === 'Pro' && PRO_HL,
                      )}
                    >
                      {name}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {featureCategories.map((cat) => (
                  <Fragment key={cat.key}>
                    <TableRow className="border-0 hover:bg-transparent">
                      <TableCell
                        colSpan={5}
                        className="surtitre px-4 pb-3 pt-8 text-encre/60 dark:text-white/60"
                      >
                        {t(`comparison.categories.${cat.key}.title`)}
                      </TableCell>
                    </TableRow>
                    {cat.features.map((f) => (
                      <TableRow
                        key={f.labelKey}
                        className="border-b border-trait hover:bg-transparent"
                      >
                        <TableCell className="px-4 py-3 text-[15px] text-encre/80 dark:text-white/80">
                          {t(`comparison.categories.${cat.key}.features.${f.labelKey}`)}
                        </TableCell>
                        {values(f).map((v, i) => (
                          <TableCell
                            key={i}
                            className={cn('px-2 py-3 text-center', i === 1 && PRO_HL)}
                          >
                            <FeatureCell
                              value={v}
                              unlimitedLabel={unlimitedLabel}
                              includedLabel={includedLabel}
                              notIncludedLabel={notIncludedLabel}
                              supportLabels={supportLabels}
                            />
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </Fragment>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      </div>
    </section>
  );
}
