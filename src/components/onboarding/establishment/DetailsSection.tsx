'use client';

import type { ReactNode } from 'react';
import { StarIcon } from '@hugeicons/core-free-icons';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';

import { Badge } from '@/components/ui/badge';
import { FieldGroup, FieldLegend, FieldSeparator, FieldSet } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from '@/components/ui/input-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { LOCALE_LABELS } from '@/i18n/config';
import type { OnboardingData } from '@/app/onboarding/page';
import { DEFAULT_CAPACITY } from '@/services/table-config.types';

import { CountPicker, Ico, InlineSwitch, Row, type PickerUnit } from '../onboarding-ui';

const TYPE_TITLE_KEYS: Record<string, string> = {
  restaurant: 'typeRestaurant',
  hotel: 'typeHotel',
  bar: 'typeBar',
  cafe: 'typeCafe',
  fastfood: 'typeFastfood',
  other: 'typeOther',
};

export function DetailsSection({
  data,
  updateData,
}: {
  data: OnboardingData;
  updateData: (data: Partial<OnboardingData>) => void;
}) {
  const t = useTranslations('onboarding');
  const router = useRouter();

  return (
    <FieldGroup>
      <Row label={t('addressLabel')} htmlFor="address">
        <Input
          id="address"
          type="text"
          autoComplete="street-address"
          placeholder={t('addressPlaceholder')}
          value={data.address}
          onChange={(e) => updateData({ address: e.target.value })}
        />
      </Row>

      <Row label={t('cityLabel')} htmlFor="city">
        <Input
          id="city"
          type="text"
          autoComplete="address-level2"
          placeholder={t('cityPlaceholder')}
          value={data.city}
          onChange={(e) => updateData({ city: e.target.value })}
        />
      </Row>

      <Row label={t('phoneLabel')} hint={t('phoneHint')} htmlFor="phone">
        <Input
          id="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          maxLength={20}
          placeholder={t('phonePlaceholder')}
          value={data.phone}
          onChange={(e) => updateData({ phone: e.target.value.replace(/[^0-9+()\-.\s]/g, '') })}
        />
      </Row>
      <FieldSeparator />

      <Row label={t('countryLabel')} htmlFor="country">
        <Input
          id="country"
          type="text"
          autoComplete="country-name"
          placeholder={t('countryLabel')}
          value={data.country}
          onChange={(e) => updateData({ country: e.target.value })}
        />
      </Row>

      {/* Language */}
      <Row label={t('languageLabel')} htmlFor="details-language">
        <Select
          value={data.language}
          onValueChange={(val) => {
            updateData({ language: val });
            document.cookie = `NEXT_LOCALE=${val};path=/;max-age=${60 * 60 * 24 * 365};SameSite=Strict;Secure`;
            router.refresh();
          }}
        >
          <SelectTrigger id="details-language" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {Object.entries(LOCALE_LABELS).map(([code, { label, flag }]) => (
              <SelectItem key={code} value={code}>
                <span className="inline-flex items-center gap-2">
                  <span>{flag}</span>
                  <span>{label}</span>
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Row>

      {/* Currency */}
      <Row label={t('currencyLabel')} hint={t('currencyHint')} htmlFor="details-currency">
        <Select value={data.currency} onValueChange={(val) => updateData({ currency: val })}>
          <SelectTrigger id="details-currency" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {/*
              UNIQUEMENT les devises que la couche monetaire sait traiter
              (CURRENCIES dans lib/constants, DINERO_CURRENCIES dans money.ts).
              GBP, MAD, TND, CAD et CHF etaient proposees ici sans etre
              supportees: money.ts retombe en SILENCE sur la devise par defaut
              quand il ne connait pas un code, donc une devise a 2 decimales -
              ou 3 pour le TND - aurait ete calculee comme une devise sans
              decimale. Proposer un choix qu'on ne sait pas honorer est pire
              que ne pas le proposer.

              Les deux francs CFA sont des devises DISTINCTES: XOF a l'Ouest
              (Burkina, Senegal, Cote d'Ivoire), XAF en Afrique centrale
              (Cameroun, Tchad).
            */}
            <SelectItem value="XOF">{t('currencyXofOption')}</SelectItem>
            <SelectItem value="XAF">{t('currencyXafOption')}</SelectItem>
            <SelectItem value="EUR">EUR ({'€'})</SelectItem>
            <SelectItem value="USD">USD ($)</SelectItem>
          </SelectContent>
        </Select>
      </Row>

      <TypeSpecificFields data={data} updateData={updateData} />
    </FieldGroup>
  );
}

/** Same fields, bindings and limits as before, per establishment type. */
function TypeSpecificFields({
  data,
  updateData,
}: {
  data: OnboardingData;
  updateData: (data: Partial<OnboardingData>) => void;
}) {
  const t = useTranslations('onboarding');
  const type = data.establishmentType;

  const count = (label: string, unitKey: PickerUnit) => (
    <Row label={label} htmlFor="tableCount">
      <CountPicker
        id="tableCount"
        value={data.tableCount}
        min={1}
        max={500}
        unitKey={unitKey}
        onChange={(val) => updateData({ tableCount: val })}
      />
    </Row>
  );

  let body: ReactNode = null;
  if (type === 'restaurant') {
    body = (
      <>
        {count(t('tableCountLabel'), 'table')}
        <Row label={t('totalCapacity')} htmlFor="totalCapacity">
          <InputGroup>
            <InputGroupInput
              id="totalCapacity"
              type="number"
              inputMode="numeric"
              min={1}
              max={9999}
              // C-079: sans saisie, "1" s'affichait pour 10 tables. On
              // affiche l'estimation des tables (2 places chacune).
              value={data.totalCapacity ?? Math.max(1, data.tableCount * DEFAULT_CAPACITY)}
              onChange={(e) =>
                updateData({
                  totalCapacity: Math.min(9999, Math.max(1, Number(e.target.value) || 1)),
                })
              }
            />
            <InputGroupAddon align="inline-end">
              <InputGroupText>{t('placesSuffix')}</InputGroupText>
            </InputGroupAddon>
          </InputGroup>
        </Row>
      </>
    );
  } else if (type === 'hotel') {
    body = (
      <>
        {count(t('roomCountLabel'), 'room')}
        <Row label={t('starRating')} htmlFor="stars">
          <Select
            value={data.starRating ? String(data.starRating) : undefined}
            onValueChange={(v) => updateData({ starRating: Number(v) })}
          >
            <SelectTrigger id="stars" className="w-full">
              <SelectValue placeholder={t('starPlaceholder')} />
            </SelectTrigger>
            <SelectContent align="end">
              {[1, 2, 3, 4, 5].map((n) => (
                <SelectItem key={n} value={String(n)}>
                  <span className="flex items-center gap-1.5">
                    {n}
                    <Ico icon={StarIcon} size={14} className="text-status-warning" />
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>
        <InlineSwitch
          id="hasRestaurant"
          label={t('hasRestaurant')}
          checked={!!data.hasRestaurant}
          onChange={(v) => updateData({ hasRestaurant: v })}
        />
      </>
    );
  } else if (type === 'bar') {
    body = (
      <>
        {count(t('tableCountLabel'), 'table')}
        <InlineSwitch
          id="hasTerrace"
          label={t('hasTerrace')}
          checked={!!data.hasTerrace}
          onChange={(v) => updateData({ hasTerrace: v })}
        />
      </>
    );
  } else if (type === 'cafe') {
    body = (
      <>
        {count(t('seatCount'), 'seat')}
        <InlineSwitch
          id="hasWifi"
          label={t('hasWifi')}
          checked={!!data.hasWifi}
          onChange={(v) => updateData({ hasWifi: v })}
        />
      </>
    );
  } else if (type === 'fastfood') {
    body = (
      <>
        <Row label={t('registerCount')} htmlFor="registerCount">
          <CountPicker
            id="registerCount"
            value={data.registerCount ?? 1}
            min={1}
            max={100}
            unitKey="register"
            onChange={(val) => updateData({ registerCount: val })}
          />
        </Row>
        <InlineSwitch
          id="hasDelivery"
          label={t('hasDelivery')}
          checked={!!data.hasDelivery}
          onChange={(v) => updateData({ hasDelivery: v })}
        />
      </>
    );
  } else if (type === 'other') {
    body = count(t('tableCountLabel'), 'table');
  }
  if (!body) return null;

  return (
    <>
      <FieldSeparator />
      <FieldSet className="gap-5">
        <FieldLegend variant="label" className="flex items-center gap-2">
          {t('typeSpecificLabel')}
          <Badge variant="secondary">{t(TYPE_TITLE_KEYS[type] ?? 'typeOther')}</Badge>
        </FieldLegend>
        {body}
      </FieldSet>
    </>
  );
}
