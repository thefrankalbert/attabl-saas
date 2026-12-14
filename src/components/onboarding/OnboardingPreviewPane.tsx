'use client';

import { StorefrontPhone } from './preview/StorefrontPhone';
import type { OnboardingData } from './types';

interface OnboardingPreviewPaneProps {
  data: OnboardingData;
  t: (key: string) => string;
}

/** Live customer view (the real storefront), decorative: hidden from assistive tech and inert. */
export function OnboardingPreviewPane({ data, t }: OnboardingPreviewPaneProps) {
  const named = data.menuItems.filter((m) => m.name.trim());
  return (
    <aside
      aria-hidden="true"
      inert
      className="hidden h-full min-h-0 flex-col items-center justify-center gap-4 p-6 lg:flex"
    >
      <p className="text-xs font-medium uppercase tracking-wider text-app-text-secondary">
        {t('previewLabel')}
      </p>
      <div className="w-[min(320px,calc((100dvh-7rem)*433/882))] drop-shadow-xl">
        <StorefrontPhone data={{ ...data, menuItems: named }} />
      </div>
    </aside>
  );
}
