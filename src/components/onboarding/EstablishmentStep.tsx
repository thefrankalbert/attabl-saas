'use client';

import { useTranslations } from 'next-intl';
import type { OnboardingData } from '@/app/onboarding/page';
import { IdentitySection } from './establishment/IdentitySection';
import { DetailsSection } from './establishment/DetailsSection';
import { StepTitle, placeTypeOf } from './onboarding-ui';

interface EstablishmentStepProps {
  data: OnboardingData;
  updateData: (data: Partial<OnboardingData>) => void;
  variant?: 'identity' | 'details';
}

export function EstablishmentStep({
  data,
  updateData,
  variant = 'identity',
}: EstablishmentStepProps) {
  const t = useTranslations('onboarding');

  const showIdentity = variant === 'identity';
  const showDetails = variant === 'details';

  return (
    <>
      <StepTitle
        title={
          showDetails
            ? t('detailsTitle')
            : t('establishmentTitleByType', { type: placeTypeOf(data.establishmentType) })
        }
        subtitle={showDetails ? t('detailsSubtitle') : t('establishmentSubtitle')}
      />

      {showIdentity && <IdentitySection data={data} updateData={updateData} />}

      {showDetails && <DetailsSection data={data} updateData={updateData} />}
    </>
  );
}
