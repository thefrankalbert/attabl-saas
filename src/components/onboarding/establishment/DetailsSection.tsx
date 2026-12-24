'use client';

import { useState, type ReactNode } from 'react';
import { StarIcon } from '@hugeicons/core-free-icons';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { cn } from '@/lib/utils';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldContent, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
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
import { establishmentTypeLabelKey } from '@/lib/establishment-types';
import { normalizeCountry } from '@/lib/timezones';
import { CLIENT_COUNTRIES, findClientCountry } from '@/lib/validations/platform-client.schema';
import { DEFAULT_CAPACITY } from '@/services/table-config.types';

import { CountPicker, Row, type PickerUnit } from '../onboarding-ui';

/** Valeur de la liste qui ouvre la saisie libre ; jamais enregistree. */
const OTHER_COUNTRY = 'other';

export function DetailsSection({
  data,
  updateData,
}: {
  data: OnboardingData;
  updateData: (data: Partial<OnboardingData>) => void;
}) {
  const t = useTranslations('onboarding');
  const router = useRouter();
  const countryNames = new Intl.DisplayNames([useLocale()], { type: 'region' });
  const [otherCountry, setOtherCountry] = useState(
    () => data.country !== '' && !findClientCountry(data.country),
  );

  const chooseCountry = (value: string) => {
    const isOther = value === OTHER_COUNTRY;
    setOtherCountry(isOther);
    // La devise suit le pays, sauf l'euro ou le dollar : personne ne les preremplit.
    const follows = data.currency !== 'EUR' && data.currency !== 'USD';
    updateData({
      country: isOther ? '' : value,
      countryConfirmed: true,
      ...(follows && { currency: isOther ? '' : (findClientCountry(value)?.currency ?? '') }),
    });
  };

  return (
    <FieldGroup className="grid gap-4 @md/field-group:grid-cols-2">
      <Row stacked label={t('addressLabel')} htmlFor="address">
        <Input
          id="address"
          type="text"
          autoComplete="street-address"
          placeholder={t('addressPlaceholder')}
          value={data.address}
          onChange={(e) => updateData({ address: e.target.value })}
        />
      </Row>

      <Row stacked label={t('cityLabel')} htmlFor="city">
        <Input
          id="city"
          type="text"
          autoComplete="address-level2"
          placeholder={t('cityPlaceholder')}
          value={data.city}
          onChange={(e) => updateData({ city: e.target.value })}
        />
      </Row>

      <Row stacked label={t('phoneLabel')} hint={t('phoneHint')} htmlFor="phone">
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

      <Row stacked label={t('countryLabel')} htmlFor="country">
        <div className="flex w-full flex-col gap-2">
          <Select
            value={otherCountry ? OTHER_COUNTRY : (findClientCountry(data.country)?.name ?? '')}
            onValueChange={chooseCountry}
          >
            <SelectTrigger id="country" className="w-full" aria-required>
              <SelectValue placeholder={t('countryPlaceholder')} />
            </SelectTrigger>
            <SelectContent
              align="end"
              className="max-h-[var(--radix-select-content-available-height)]"
            >
              {CLIENT_COUNTRIES.map(({ name }) => (
                <SelectItem key={name} value={name}>
                  {countryNames.of(normalizeCountry(name))?.replace(/\u2019/g, "'")}
                </SelectItem>
              ))}
              <SelectItem value={OTHER_COUNTRY}>{t('countryOther')}</SelectItem>
            </SelectContent>
          </Select>
          {otherCountry && (
            <Input
              id="country-other"
              type="text"
              autoComplete="country-name"
              aria-required
              maxLength={100}
              aria-label={t('countryOtherLabel')}
              placeholder={t('countryOtherLabel')}
              value={data.country}
              onChange={(e) => updateData({ country: e.target.value })}
            />
          )}
        </div>
      </Row>

      {/* Language */}
      <Row stacked label={t('languageLabel')} htmlFor="details-language">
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
      <Row stacked label={t('currencyLabel')} hint={t('currencyHint')} htmlFor="details-currency">
        <Select
          value={data.currency}
          onValueChange={(val) =>
            updateData({ currency: val, ...(data.country.trim() && { countryConfirmed: true }) })
          }
        >
          <SelectTrigger id="details-currency" className="w-full" aria-required>
            <SelectValue placeholder={t('currencyPlaceholder')} />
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

      <div className="@md/field-group:col-span-2">
        <TypeSpecificFields data={data} updateData={updateData} />
      </div>
    </FieldGroup>
  );
}

/** Same fields, bindings and limits as before, per establishment type. Street, bakery and dark kitchen have no details of their own. */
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
    <CountRow
      id="tableCount"
      label={label}
      unitKey={unitKey}
      value={data.tableCount}
      max={500}
      onChange={(val) => updateData({ tableCount: val })}
    />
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
              // affiche l'estimation des tables (DEFAULT_CAPACITY places chacune).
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
        <Row label={t('starRating')} labelId="stars-label">
          {/* Etoiles: pleines jusqu'a la note choisie. */}
          <ToggleGroup
            type="single"
            value={data.starRating ? String(data.starRating) : ''}
            onValueChange={(v) => {
              if (v) updateData({ starRating: Number(v) });
            }}
            aria-labelledby="stars-label"
          >
            {[1, 2, 3, 4, 5].map((n) => {
              const filled = n <= (data.starRating ?? 0);
              return (
                <ToggleGroupItem
                  key={n}
                  value={String(n)}
                  aria-label={`${n}`}
                  className="min-h-11 min-w-11 data-[state=on]:bg-transparent"
                >
                  <HugeiconsIcon
                    icon={StarIcon}
                    className={cn('size-6', filled ? 'text-status-warning' : 'text-app-text-muted')}
                    fill={filled ? 'currentColor' : 'none'}
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                </ToggleGroupItem>
              );
            })}
          </ToggleGroup>
        </Row>
        <SwitchCard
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
        <SwitchCard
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
        {count(t('tableCountLabel'), 'table')}
        <SwitchCard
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
        <CountRow
          id="registerCount"
          label={t('registerCount')}
          unitKey="register"
          value={data.registerCount ?? 1}
          max={100}
          onChange={(val) => updateData({ registerCount: val })}
        />
        <SwitchCard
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
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-2 space-y-0 p-4">
        <CardTitle className="text-sm">{t('typeSpecificLabel')}</CardTitle>
        <Badge variant="secondary">{t(establishmentTypeLabelKey(type) ?? 'typeOther')}</Badge>
      </CardHeader>
      <CardContent className="p-4 pt-0">
        <FieldGroup className="gap-5">{body}</FieldGroup>
      </CardContent>
    </Card>
  );
}

/** Count with -/+ and keyboard entry. */
function CountRow({
  id,
  label,
  unitKey,
  value,
  max,
  onChange,
}: {
  id: string;
  label: string;
  unitKey: PickerUnit;
  value: number;
  max: number;
  onChange: (v: number) => void;
}) {
  return (
    <Row label={label} htmlFor={id}>
      <CountPicker id={id} value={value} min={1} max={max} unitKey={unitKey} onChange={onChange} />
    </Row>
  );
}

/** shadcn choice card: the whole card toggles the switch. */
function SwitchCard({
  id,
  label,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <Field orientation="horizontal">
      <FieldContent>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
      </FieldContent>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </Field>
  );
}
