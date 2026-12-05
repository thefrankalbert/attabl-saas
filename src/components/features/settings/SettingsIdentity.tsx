'use client';

import { useState } from 'react';
import { Loader2, CheckCircle2, Clock, Globe, Mail } from 'lucide-react';
import ImageUpload from '@/components/shared/ImageUpload';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { TabsContent } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/use-toast';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useLocale } from 'next-intl';
import { useRouter } from 'next/navigation';
import { locales, LOCALE_LABELS } from '@/i18n/config';
import { useSegmentTerms } from '@/hooks/useSegmentTerms';
import type { UseFormReturn } from 'react-hook-form';
import type { SettingsFormValues } from '@/hooks/useSettingsData';
import { TEAM_SIZES, TEAM_SIZE_LABEL_KEY, type TeamSize } from '@/lib/establishment-types';
import SettingsEstablishmentDetails from './SettingsEstablishmentDetails';

const ESTABLISHMENT_TYPES = [
  { value: 'restaurant', labelKey: 'typeRestaurant' },
  { value: 'hotel', labelKey: 'typeHotel' },
  { value: 'bar', labelKey: 'typeBar' },
  { value: 'cafe', labelKey: 'typeCafe' },
  { value: 'fastfood', labelKey: 'typeFastfood' },
  { value: 'street', labelKey: 'typeStreet' },
  { value: 'bakery', labelKey: 'typeBakery' },
  { value: 'dark_kitchen', labelKey: 'typeDarkKitchen' },
  { value: 'retail', labelKey: 'typeRetail' },
  { value: 'boutique', labelKey: 'typeBoutique' },
  { value: 'pharmacy', labelKey: 'typePharmacy' },
  { value: 'salon', labelKey: 'typeSalon' },
  { value: 'other', labelKey: 'typeOther' },
] as const;

// --- Types -------------------------------------------------

interface SettingsIdentityProps {
  form: UseFormReturn<SettingsFormValues>;
  tenant: { slug: string; custom_domain?: string | null };
  logoPreview: string | null;
  saving: boolean;
  onLogoChange?: (url: string) => void;
  onLogoRemove?: () => void;
  t: (key: string) => string;
}

// --- Component ---------------------------------------------

export default function SettingsIdentity({
  form,
  tenant,
  logoPreview,
  saving,
  onLogoChange,
  onLogoRemove,
  t,
}: SettingsIdentityProps) {
  const {
    register,
    watch,
    setValue,
    formState: { errors },
  } = form;

  const watchedEstablishmentType = watch('establishmentType');
  const watchedTeamSize = watch('teamSize');
  const { toast } = useToast();
  const locale = useLocale();
  const router = useRouter();
  const seg = useSegmentTerms();

  // Domain state
  const [domain, setDomain] = useState(tenant.custom_domain || '');
  const [verifying, setVerifying] = useState(false);
  const [verified, setVerified] = useState(!!tenant.custom_domain);

  const handleVerifyDomain = async () => {
    if (!domain.trim()) return;
    setVerifying(true);
    try {
      const res = await fetch('/api/domain-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-tenant-slug': tenant.slug },
        body: JSON.stringify({ domain: domain.trim() }),
      });
      const data = await res.json();
      setVerified(data.verified);
      if (!data.verified) {
        toast({ title: t('domainPending'), variant: 'destructive' });
      }
    } catch {
      toast({ title: t('domainPending'), variant: 'destructive' });
    } finally {
      setVerifying(false);
    }
  };

  // C-083 (owner decision 2026-11-12): only the platform sets a custom domain,
  // so the restaurant sends a REQUEST. The e-mail carries what support needs.
  const domainRequestHref = `mailto:support@attabl.com?subject=${encodeURIComponent(
    t('domainRequestSubject'),
  )}&body=${encodeURIComponent(
    `${t('domainRequestBody')}\n\n${tenant.slug}.attabl.com -> ${domain.trim()}`,
  )}`;

  const handleLocaleChange = (newLocale: string) => {
    document.cookie = `NEXT_LOCALE=${newLocale};path=/;max-age=31536000;SameSite=Lax`;
    router.refresh();
  };

  return (
    <TabsContent value="identity" className="mt-0">
      <div className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name">{seg.identityLabel}</Label>
              <Input id="name" {...register('name')} className="min-h-[44px]" />
              {errors.name && <p className="text-xs text-status-error">{errors.name.message}</p>}
            </div>

            <div className="space-y-2">
              <Label htmlFor="description">{t('shortDescription')}</Label>
              <Textarea
                id="description"
                {...register('description')}
                placeholder={seg.descPlaceholder}
                className="resize-none h-24 min-h-[44px]"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="settings-establishment-type">
                {t('establishmentType') ?? "Type d'établissement"}
              </Label>
              <Select
                value={watchedEstablishmentType || 'restaurant'}
                onValueChange={(val) => setValue('establishmentType', val, { shouldDirty: true })}
              >
                <SelectTrigger id="settings-establishment-type" className="min-h-[44px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ESTABLISHMENT_TYPES.map((type) => (
                    <SelectItem key={type.value} value={type.value}>
                      {t(type.labelKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label id="settings-team-size-label">{t('teamSizeLabel')}</Label>
              <ToggleGroup
                type="single"
                variant="outline"
                value={watchedTeamSize ?? ''}
                onValueChange={(val) => {
                  if (val) setValue('teamSize', val as TeamSize, { shouldDirty: true });
                }}
                aria-labelledby="settings-team-size-label"
                className="w-full gap-2"
              >
                {TEAM_SIZES.map((size) => (
                  <ToggleGroupItem key={size} value={size} className="min-h-[44px] flex-1">
                    {t(TEAM_SIZE_LABEL_KEY[size])}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <p className="text-xs text-app-text-muted">{t('teamSizeHint')}</p>
            </div>

            <SettingsEstablishmentDetails form={form} />
          </div>

          <div className="space-y-4">
            <Label>{t('logo')}</Label>
            <div className="max-w-sm">
              <ImageUpload
                value={logoPreview || ''}
                onChange={(url) => onLogoChange?.(url)}
                onRemove={() => onLogoRemove?.()}
                disabled={saving}
                bucket="menu-items"
                aspect={1}
                maxWidth={512}
              />
            </div>
            <p className="text-xs text-app-text-muted">
              {t('recommendedFormat')} - {t('maxSize')}
            </p>
          </div>
        </div>

        <hr className="border-app-border" />

        {/* Slug (read-only display) */}
        <div className="space-y-2">
          <Label htmlFor="slug">{t('slug') ?? 'Slug'}</Label>
          <div className="flex flex-col md:flex-row md:items-center gap-2">
            <span className="text-sm text-app-text-muted">https://</span>
            <Input
              id="slug"
              value={tenant.slug}
              disabled
              className="max-w-xs font-mono text-app-text-secondary min-h-[44px]"
            />
            <span className="text-sm text-app-text-muted">.attabl.com</span>
          </div>
          <p className="text-xs text-app-text-secondary">
            {t('slugDescription') ?? 'Your unique subdomain. Contact support to change it.'}{' '}
            <a
              href="mailto:support@attabl.com"
              className="text-accent hover:underline inline-flex items-center gap-1"
            >
              <Mail className="w-3 h-3" />
              support@attabl.com
            </a>
          </p>
        </div>

        <hr className="border-app-border" />

        {/* Domain section (moved from separate tab) */}
        <div className="space-y-4">
          <div>
            <Label htmlFor="settings-custom-domain" className="text-sm font-semibold text-app-text">
              {t('customDomain')}
            </Label>
            <p className="text-xs text-app-text-secondary mt-0.5">{t('customDomainDesc')}</p>
          </div>

          <div className="flex gap-2">
            <Input
              id="settings-custom-domain"
              value={domain}
              onChange={(e) => {
                setDomain(e.target.value);
                setVerified(false);
              }}
              placeholder={seg.domainPlaceholder}
              className="flex-1 min-h-[44px]"
            />
            <Button
              type="button"
              variant="outline"
              onClick={handleVerifyDomain}
              disabled={verifying || !domain.trim()}
              className="min-h-[44px]"
            >
              {verifying ? <Loader2 className="w-4 h-4 animate-spin" /> : t('verifyDomain')}
            </Button>
          </div>

          {domain.trim() && (
            <div className="flex items-center gap-2 text-xs">
              {verified ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-[var(--success)]" />
                  <span className="text-[var(--success)]">{t('domainVerified')}</span>
                </>
              ) : (
                <>
                  <Clock className="w-4 h-4 text-[var(--warning)]" />
                  <span className="text-[var(--warning)]">{t('domainPending')}</span>
                </>
              )}
            </div>
          )}

          <div className="rounded-lg border border-app-border p-3 text-xs text-app-text-secondary">
            <p className="font-medium text-app-text mb-1">{t('dnsConfig')}</p>
            <p>{t('domainInstructions')}</p>
            <code className="block mt-2 bg-app-elevated p-2 rounded text-xs font-mono">
              CNAME &rarr; cname.vercel-dns.com
            </code>
          </div>

          {domain.trim() && domain.trim() !== tenant.custom_domain && (
            <div className="space-y-2">
              <p className="text-xs text-app-text-secondary">{t('domainRequestHint')}</p>
              <Button asChild variant="default" className="min-h-[44px]">
                <a href={domainRequestHref}>
                  <Mail className="w-4 h-4 mr-2" />
                  {t('domainRequest')}
                </a>
              </Button>
            </div>
          )}

          <p className="text-xs text-app-text-muted">
            {t('currentUrl')}{' '}
            <code className="bg-app-elevated px-1 rounded">{tenant.slug}.attabl.com</code>
          </p>
        </div>

        <hr className="border-app-border" />

        {/* Language section (moved from separate tab) */}
        <div className="space-y-2">
          <Label htmlFor="settings-language" className="text-sm font-semibold text-app-text">
            {t('languageSection')}
          </Label>
          <p className="text-xs text-app-text-secondary">{t('languageDescription')}</p>
          <div className="relative flex items-center max-w-xs">
            <Globe className="absolute left-2.5 h-3.5 w-3.5 text-app-text-muted pointer-events-none z-10" />
            <Select value={locale} onValueChange={handleLocaleChange}>
              <SelectTrigger
                id="settings-language"
                className="w-full h-10 min-h-[44px] pl-8 pr-3 text-sm"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {locales.map((loc) => {
                  const info = LOCALE_LABELS[loc];
                  return (
                    <SelectItem key={loc} value={loc}>
                      {info.label}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>
    </TabsContent>
  );
}
