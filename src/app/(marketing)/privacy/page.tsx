import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import {
  LEGAL_LINK,
  LegalBody,
  LegalBullets,
  LegalDocument,
  LegalSection,
} from '@/components/marketing/page/LegalDocument';
import { COMPANY, PRIVACY_EMAIL, filledCompanyFields } from '@/lib/legal/company';
import { RETENTION, daysToMonths } from '@/lib/legal/retention';

const PROCESSOR_IDS = [
  'supabase',
  'vercel',
  'resend',
  'sentry',
  'upstash',
  'cloudflare',
  'stripe',
  'google',
  'github',
  'push',
  'anthropic',
  'exchangerate',
] as const;

const PURPOSE_KEYS = [
  'purposeContract',
  'purposeSecurity',
  'purposeSupport',
  'purposeLegal',
  'purposeConsent',
  'purposeRestaurant',
] as const;

const COOKIE_KEYS = [
  'cookieAuth',
  'cookieLocale',
  'cookieRecovery',
  'cookieCc',
  'cookieStorage',
  'cookieTable',
  'cookieSentry',
] as const;

const COMPANY_LABEL_KEYS = {
  legalName: 'companyLegalName',
  legalForm: 'companyLegalForm',
  rccm: 'companyRccm',
  niu: 'companyNiu',
  headOffice: 'companyHeadOffice',
  burkinaAddress: 'companyBurkinaAddress',
} as const;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('marketing.privacy');
  return {
    alternates: { canonical: '/privacy' },
    title: t('metaTitle'),
    description: t('metaDescription'),
  };
}

const Body = LegalBody;
const Bullets = LegalBullets;
const Section = LegalSection;

const SECTION_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

export default async function PrivacyPage() {
  const t = await getTranslations('marketing.privacy');
  // Les mots de ces deux valeurs changent avec la langue; les numeros, non.
  const traductions: Partial<Record<keyof typeof COMPANY_LABEL_KEYS, string>> = {
    legalForm: t('companyLegalFormValue'),
    headOffice: t('companyHeadOfficeValue'),
  };
  const companyFields = filledCompanyFields(COMPANY).map((field) => ({
    ...field,
    value: traductions[field.key] ?? field.value,
  }));

  const retention = [
    t('retentionAccount'),
    t('retentionGuests', { days: RETENTION.guestDataDays }),
    t('retentionSessions', { days: RETENTION.sessionsDays }),
    t('retentionInvitations', { days: RETENTION.invitationsAfterExpiryDays }),
    t('retentionPush', { days: RETENTION.pushInactiveDays }),
    t('retentionAudit', { months: daysToMonths(RETENTION.auditLogDays) }),
    t('retentionClosed', { days: RETENTION.closedTenantAnonymizeDays }),
    t('retentionAccounting'),
    t('retentionBackups', { days: RETENTION.backupDays }),
    t('retentionContact', { months: daysToMonths(RETENTION.contactMailDays) }),
    t('retentionBeta'),
  ];

  return (
    <LegalDocument
      heading={t('heading')}
      lastUpdate={t('lastUpdate')}
      sections={SECTION_NUMBERS.map((n) => ({ id: `section-${n}`, title: t(`section${n}Title`) }))}
    >
      <Section id="section-1" title={t('section1Title')}>
        <Body>{t('section1Body')}</Body>
        {companyFields.length > 0 && (
          <dl className="mt-4 space-y-1 text-[17px] leading-[1.7] text-encre/70 dark:text-white/70">
            {companyFields.map(({ key, value }) => (
              <div key={key} className="flex flex-wrap gap-x-2">
                <dt className="font-medium text-encre dark:text-white">
                  {t(COMPANY_LABEL_KEYS[key])}
                </dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </Section>

      <Section id="section-2" title={t('section2Title')}>
        <Body>{t('section2Body')}</Body>
      </Section>

      <Section id="section-3" title={t('section3Title')}>
        <Body>{t('section3Intro')}</Body>
        <Bullets items={PURPOSE_KEYS.map((key) => t(key))} />
      </Section>

      <Section id="section-4" title={t('section4Title')}>
        <Body>{t('section4Intro')}</Body>
        <ul className="mt-4 divide-y divide-trait border-y border-trait">
          {PROCESSOR_IDS.map((id) => (
            <li key={id} className="py-4 text-[16px] leading-[1.5]">
              <p className="font-medium text-encre dark:text-white">{t(`processors.${id}.name`)}</p>
              <p className="mt-1 text-encre/70 dark:text-white/70">
                {t.rich(`processors.${id}.role`, {
                  days: RETENTION.backupDays,
                  link: (chunks) => (
                    <a
                      href="https://www.cloudflare.com/turnstile-privacy-policy/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className={LEGAL_LINK}
                    >
                      {chunks}
                    </a>
                  ),
                })}
              </p>
              <p className="mt-1 text-[14px] text-encre/60 dark:text-white/60">
                {t(`processors.${id}.country`)}
              </p>
            </li>
          ))}
        </ul>
        <Body>{t('section4Transfers')}</Body>
      </Section>

      <Section id="section-5" title={t('section5Title')}>
        <Body>{t('section5Body')}</Body>
      </Section>

      <Section id="section-6" title={t('section6Title')}>
        <Body>{t('section6Consent')}</Body>
        <Body>
          {t('section6Body')}{' '}
          <a href={`mailto:${PRIVACY_EMAIL}`} className={LEGAL_LINK}>
            {PRIVACY_EMAIL}
          </a>
          .
        </Body>
      </Section>

      <Section id="section-7" title={t('section7Title')}>
        <Body>{t('section7Intro')}</Body>
        <Bullets items={COOKIE_KEYS.map((key) => t(key))} />
      </Section>

      <Section id="section-8" title={t('section8Title')}>
        <Body>{t('section8Intro')}</Body>
        <Bullets items={retention} />
      </Section>

      <Section id="section-9" title={t('section9Title')}>
        <Body>{t('section9Body')}</Body>
      </Section>
    </LegalDocument>
  );
}
