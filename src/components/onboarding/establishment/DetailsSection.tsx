'use client';

import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { MapPin, Phone } from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useTranslations } from 'next-intl';
import { LOCALE_LABELS } from '@/i18n/config';
import type { OnboardingData } from '@/app/onboarding/page';
import { LabeledSwitch, NumberStepper } from './controls';
import { isTypeSansDetails } from '@/lib/establishment-types';
import { DEFAULT_CAPACITY } from '@/services/table-config.types';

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
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      {/* Left: Address */}
      <div>
        <p className="text-xs font-bold uppercase tracking-widest text-app-text-muted mb-5">
          {t('addressLabel')}
        </p>

        <div className="space-y-4">
          <div>
            <Label
              htmlFor="address"
              className="mb-2 flex items-center gap-2 text-xs font-medium text-app-text-secondary"
            >
              <MapPin className="h-3.5 w-3.5 text-app-text-muted" />
              {t('addressLabel')}
            </Label>
            <Input
              id="address"
              type="text"
              autoComplete="street-address"
              placeholder={t('addressPlaceholder')}
              value={data.address}
              onChange={(e) => updateData({ address: e.target.value })}
              className="h-10 rounded-lg border-app-border bg-app-elevated px-3.5 text-base md:text-sm shadow-sm focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/15"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label
                htmlFor="city"
                className="mb-2 block text-xs font-medium text-app-text-secondary"
              >
                {t('cityLabel')}
              </Label>
              <Input
                id="city"
                type="text"
                autoComplete="address-level2"
                placeholder={t('cityPlaceholder')}
                value={data.city}
                onChange={(e) => updateData({ city: e.target.value })}
                className="h-10 rounded-lg border-app-border bg-app-elevated px-3.5 text-base md:text-sm shadow-sm focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/15"
              />
            </div>
            <div>
              <Label
                htmlFor="country"
                className="mb-2 block text-xs font-medium text-app-text-secondary"
              >
                {t('countryLabel')}
              </Label>
              <Input
                id="country"
                type="text"
                autoComplete="country-name"
                placeholder={t('countryLabel')}
                value={data.country}
                onChange={(e) => updateData({ country: e.target.value })}
                className="h-10 rounded-lg border-app-border bg-app-elevated px-3.5 text-base md:text-sm shadow-sm focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/15"
              />
            </div>
          </div>

          <div>
            <Label
              htmlFor="phone"
              className="mb-2 flex items-center gap-2 text-xs font-medium text-app-text-secondary"
            >
              <Phone className="h-3.5 w-3.5 text-app-text-muted" />
              {t('phoneLabel')}
            </Label>
            <Input
              id="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={20}
              placeholder={t('phonePlaceholder')}
              value={data.phone}
              onChange={(e) => updateData({ phone: e.target.value.replace(/[^0-9+()\-.\s]/g, '') })}
              className="h-10 rounded-lg border-app-border bg-app-elevated px-3.5 text-base md:text-sm shadow-sm focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/15"
            />
          </div>
        </div>
      </div>

      {/* Right: Configuration */}
      <div>
        <p className="text-xs font-bold uppercase tracking-widest text-app-text-muted mb-5">
          {t('configurationLabel')}
        </p>

        <div className="space-y-4">
          {/* Language */}
          <div>
            <Label
              htmlFor="details-language"
              className="text-sm font-medium text-app-text-secondary mb-1.5 block"
            >
              {t('languageLabel')}
            </Label>
            <Select
              value={data.language}
              onValueChange={(val) => {
                updateData({ language: val });
                document.cookie = `NEXT_LOCALE=${val};path=/;max-age=${60 * 60 * 24 * 365};SameSite=Strict;Secure`;
                router.refresh();
              }}
            >
              <SelectTrigger
                id="details-language"
                className="h-10 rounded-lg border-app-border bg-app-elevated px-3.5 text-sm shadow-sm focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/15"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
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
          </div>

          {/* Currency */}
          <div>
            <Label
              htmlFor="details-currency"
              className="text-sm font-medium text-app-text-secondary mb-1.5 block"
            >
              {t('currencyLabel')}
            </Label>
            <Select value={data.currency} onValueChange={(val) => updateData({ currency: val })}>
              <SelectTrigger
                id="details-currency"
                className="h-10 rounded-lg border-app-border bg-app-elevated px-3.5 text-sm shadow-sm focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/15"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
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
                <SelectItem value="EUR">EUR ({'\u20ac'})</SelectItem>
                <SelectItem value="USD">USD ($)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Type-specific fields */}
          {data.establishmentType && !isTypeSansDetails(data.establishmentType) && (
            <div className="pt-2 border-t border-app-border">
              <p className="text-xs font-bold uppercase tracking-widest text-app-text-muted mb-3">
                {t('typeSpecificLabel')}
              </p>

              {data.establishmentType === 'restaurant' && (
                <div className="space-y-3">
                  <NumberStepper
                    label={t('tableCountLabel')}
                    value={data.tableCount}
                    min={1}
                    max={500}
                    onChange={(val) => updateData({ tableCount: val })}
                  />
                  <NumberStepper
                    label={t('totalCapacity')}
                    // C-079: sans saisie, "1" s'affichait pour 10 tables. On
                    // affiche l'estimation des tables (2 places chacune).
                    value={data.totalCapacity ?? Math.max(1, data.tableCount * DEFAULT_CAPACITY)}
                    min={1}
                    max={9999}
                    onChange={(val) => updateData({ totalCapacity: val })}
                  />
                </div>
              )}

              {data.establishmentType === 'hotel' && (
                <div className="space-y-3">
                  <NumberStepper
                    label={t('roomCountLabel')}
                    value={data.tableCount}
                    min={1}
                    max={500}
                    onChange={(val) => updateData({ tableCount: val })}
                  />
                  <div>
                    <Label className="mb-2 block text-xs font-medium text-app-text-secondary">
                      {t('starRating')}
                    </Label>
                    <div className="flex gap-1.5">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <Button
                          key={star}
                          type="button"
                          variant="outline"
                          onClick={() => updateData({ starRating: star })}
                          className={`flex h-10 w-10 items-center justify-center rounded-lg border p-0 text-lg transition-all ${
                            (data.starRating || 0) >= star
                              ? 'border-transparent bg-app-hover text-app-text shadow-sm ring-1 ring-accent'
                              : 'border-app-border bg-app-elevated text-app-text-muted hover:border-app-border-hover hover:bg-app-hover'
                          }`}
                        >
                          ★
                        </Button>
                      ))}
                    </div>
                  </div>
                  <LabeledSwitch
                    label={t('hasRestaurant')}
                    checked={!!data.hasRestaurant}
                    onCheckedChange={() => updateData({ hasRestaurant: !data.hasRestaurant })}
                  />
                </div>
              )}

              {data.establishmentType === 'bar' && (
                <div className="space-y-3">
                  <NumberStepper
                    label={t('tableCountLabel')}
                    value={data.tableCount}
                    min={1}
                    max={500}
                    onChange={(val) => updateData({ tableCount: val })}
                  />
                  <LabeledSwitch
                    label={t('hasTerrace')}
                    checked={!!data.hasTerrace}
                    onCheckedChange={() => updateData({ hasTerrace: !data.hasTerrace })}
                  />
                </div>
              )}

              {data.establishmentType === 'cafe' && (
                <div className="space-y-3">
                  <NumberStepper
                    label={t('seatCount')}
                    value={data.tableCount}
                    min={1}
                    max={500}
                    onChange={(val) => updateData({ tableCount: val })}
                  />
                  <LabeledSwitch
                    label={t('hasWifi')}
                    checked={!!data.hasWifi}
                    onCheckedChange={() => updateData({ hasWifi: !data.hasWifi })}
                  />
                </div>
              )}

              {data.establishmentType === 'fastfood' && (
                <div className="space-y-3">
                  <NumberStepper
                    label={t('registerCount')}
                    value={data.registerCount ?? 1}
                    min={1}
                    max={100}
                    onChange={(val) => updateData({ registerCount: val })}
                  />
                  <LabeledSwitch
                    label={t('hasDelivery')}
                    checked={!!data.hasDelivery}
                    onCheckedChange={() => updateData({ hasDelivery: !data.hasDelivery })}
                  />
                </div>
              )}

              {data.establishmentType === 'other' && (
                <NumberStepper
                  label={t('tableCountLabel')}
                  value={data.tableCount}
                  min={1}
                  max={500}
                  onChange={(val) => updateData({ tableCount: val })}
                />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
