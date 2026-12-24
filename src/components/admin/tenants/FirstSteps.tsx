'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { ArrowRight, Eye, QrCode, UtensilsCrossed } from '@/lib/icons';
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from '@/components/ui/item';
import type { Tenant } from '@/types/command-center.types';

/**
 * Compte sans vente: des actions concretes au lieu de graphiques vides. Avec
 * plusieurs etablissements, le titre dit lequel les raccourcis ouvrent.
 */
export function FirstSteps({ tenant, multiTenant }: { tenant: Tenant; multiTenant: boolean }) {
  const t = useTranslations('admin.tenants.commandCenter.firstSteps');
  const steps = [
    { key: 'menu', Icon: Eye, href: `/sites/${tenant.slug}` },
    { key: 'qr', Icon: QrCode, href: `/sites/${tenant.slug}/admin/qr-codes` },
    { key: 'dishes', Icon: UtensilsCrossed, href: `/sites/${tenant.slug}/admin/items` },
  ];
  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold">
        {multiTenant ? `${t('title')} - ${tenant.name}` : t('title')}
      </h2>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {steps.map(({ key, Icon, href }) => (
          <Item key={key} variant="outline" asChild>
            <Link href={href}>
              <ItemMedia>
                <Icon className="size-4" />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>{t(`${key}Title`)}</ItemTitle>
                <ItemDescription>{t(`${key}Hint`)}</ItemDescription>
              </ItemContent>
              <ArrowRight className="size-4 text-muted-foreground" />
            </Link>
          </Item>
        ))}
      </div>
    </section>
  );
}
