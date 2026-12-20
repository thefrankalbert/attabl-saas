'use client';

import { Store01Icon } from '@hugeicons/core-free-icons';

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from '@/components/ui/item';

import { Ico } from './onboarding-ui';
import { StorefrontPhone } from './preview/StorefrontPhone';
import type { OnboardingData } from './types';

interface OnboardingPreviewPaneProps {
  data: OnboardingData;
  t: (key: string) => string;
}

/** Live customer view (the real storefront), decorative: hidden from assistive tech and inert. */
export function OnboardingPreviewPane({ data, t }: OnboardingPreviewPaneProps) {
  const named = data.menuItems.filter((m) => m.name.trim());
  // La vitrine n'affiche que le nom et la carte: le reste de la saisie est repris ici.
  const address = [data.address, data.city, data.country].filter(Boolean).join(', ');
  const details = [data.description, address, data.phone].filter(Boolean);
  return (
    <aside
      aria-hidden="true"
      inert
      className="hidden h-full min-h-0 flex-col items-center justify-center gap-4 p-6 lg:flex"
    >
      <p className="text-xs font-medium uppercase tracking-wider text-app-text-secondary">
        {t('previewLabel')}
      </p>
      <div className="w-[min(320px,calc((100dvh-15rem)*433/882))] min-w-44">
        <StorefrontPhone data={{ ...data, menuItems: named }} />
      </div>
      <Item variant="outline" size="sm" className="w-full max-w-80 bg-app-card">
        <ItemMedia>
          <Avatar className="size-10">
            <AvatarImage src={data.logoUrl || undefined} alt="" />
            <AvatarFallback>
              <Ico icon={Store01Icon} />
            </AvatarFallback>
          </Avatar>
        </ItemMedia>
        <ItemContent className="min-w-0">
          <ItemTitle className="max-w-full truncate">
            {data.tenantName || t('previewInfoTitle')}
          </ItemTitle>
          {details.map((line) => (
            <ItemDescription key={line} className="line-clamp-1">
              {line}
            </ItemDescription>
          ))}
        </ItemContent>
      </Item>
    </aside>
  );
}
