'use client';

import { useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Building03Icon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  GlobalIcon,
  Link01Icon,
  Loading03Icon,
  Mail01Icon,
} from '@hugeicons/core-free-icons';
import { SettingRow, SettingsGroup } from '@/components/admin/shared/SettingRow';
import ImageUpload from '@/components/shared/ImageUpload';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { FieldError } from '@/components/ui/field';
import { Item, ItemContent, ItemDescription, ItemTitle } from '@/components/ui/item';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { TeamSizePicker } from '@/components/shared/TeamSizePicker';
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
import { settingsEstablishmentTypes, TEAM_SIZE_LABEL_KEY } from '@/lib/establishment-types';
import SettingsEstablishmentDetails from './SettingsEstablishmentDetails';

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
    formState: { errors, defaultValues },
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
      <div className="space-y-4">
        <SettingsGroup icon={Building03Icon} title={t('identityGroupTitle')}>
          <SettingRow
            wide
            label={seg.identityLabel}
            htmlFor="name"
            hint={errors.name ? <FieldError>{errors.name.message}</FieldError> : undefined}
          >
            <Input id="name" {...register('name')} className="w-full" />
          </SettingRow>
          <SettingRow wide label={t('shortDescription')} htmlFor="description">
            <Textarea
              id="description"
              {...register('description')}
              placeholder={seg.descPlaceholder}
              className="field-sizing-content min-h-20 w-full resize-none"
            />
          </SettingRow>
          <SettingRow wide label={t('establishmentType')} htmlFor="settings-establishment-type">
            <Select
              value={watchedEstablishmentType || 'restaurant'}
              onValueChange={(val) => setValue('establishmentType', val, { shouldDirty: true })}
            >
              <SelectTrigger id="settings-establishment-type" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {settingsEstablishmentTypes(
                  defaultValues?.establishmentType,
                  watchedEstablishmentType,
                ).map((type) => (
                  <SelectItem key={type.value} value={type.value}>
                    {t(type.labelKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </SettingRow>
          <SettingRow
            wide
            label={<span id="settings-team-size-label">{t('teamSizeLabel')}</span>}
            description={t('teamSizeHint')}
          >
            <div className="w-full">
              <TeamSizePicker
                value={watchedTeamSize}
                onChange={(size) => setValue('teamSize', size, { shouldDirty: true })}
                labelledBy="settings-team-size-label"
                label={(size) => t(TEAM_SIZE_LABEL_KEY[size])}
              />
            </div>
          </SettingRow>
          <SettingRow
            wide
            label={t('logo')}
            description={`${t('recommendedFormat')} - ${t('maxSize')}`}
          >
            <div className="w-full">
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
          </SettingRow>
          <div className="pt-3 last:pb-1">
            <SettingsEstablishmentDetails form={form} />
          </div>
        </SettingsGroup>

        <SettingsGroup icon={Link01Icon} title={t('webAddressTitle')}>
          {/* Slug (read-only display) */}
          <SettingRow
            wide
            label={t('slug')}
            htmlFor="slug"
            description={
              <>
                {t('slugDescription')}{' '}
                <a
                  href="mailto:support@attabl.com"
                  className="inline-flex items-center gap-1 text-accent hover:underline"
                >
                  <HugeiconsIcon icon={Mail01Icon} strokeWidth={1.5} size={12} />
                  support@attabl.com
                </a>
              </>
            }
          >
            <InputGroup>
              <InputGroupAddon>https://</InputGroupAddon>
              <InputGroupInput id="slug" value={tenant.slug} disabled className="font-mono" />
              <InputGroupAddon align="inline-end">.attabl.com</InputGroupAddon>
            </InputGroup>
          </SettingRow>

          {/* Domaine personnalise (ancien onglet a part) */}
          <SettingRow
            wide
            label={t('customDomain')}
            htmlFor="settings-custom-domain"
            description={t('customDomainDesc')}
            hint={
              domain.trim() ? (
                <div className="mt-1 flex items-center gap-1.5 text-xs">
                  {verified ? (
                    <>
                      <HugeiconsIcon
                        icon={CheckmarkCircle02Icon}
                        strokeWidth={1.5}
                        size={16}
                        className="text-status-success"
                      />
                      <span className="text-status-success">{t('domainVerified')}</span>
                    </>
                  ) : (
                    <>
                      <HugeiconsIcon
                        icon={Clock01Icon}
                        strokeWidth={1.5}
                        size={16}
                        className="text-status-warning"
                      />
                      <span className="text-status-warning">{t('domainPending')}</span>
                    </>
                  )}
                </div>
              ) : undefined
            }
          >
            <Input
              id="settings-custom-domain"
              value={domain}
              onChange={(e) => {
                setDomain(e.target.value);
                setVerified(false);
              }}
              placeholder={seg.domainPlaceholder}
              className="min-w-0 flex-1"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleVerifyDomain}
              disabled={verifying || !domain.trim()}
            >
              {verifying ? (
                <HugeiconsIcon
                  icon={Loading03Icon}
                  strokeWidth={1.5}
                  size={16}
                  className="animate-spin motion-reduce:animate-none"
                />
              ) : (
                t('verifyDomain')
              )}
            </Button>
          </SettingRow>

          <div className="space-y-3 pt-3 last:pb-1">
            <Item variant="outline" size="sm">
              <ItemContent>
                <ItemTitle>{t('dnsConfig')}</ItemTitle>
                <ItemDescription className="line-clamp-none">
                  {t('domainInstructions')}
                </ItemDescription>
                <code className="mt-1 block rounded bg-app-elevated p-2 font-mono text-xs">
                  CNAME &rarr; cname.vercel-dns.com
                </code>
              </ItemContent>
            </Item>

            {domain.trim() && domain.trim() !== tenant.custom_domain && (
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-xs text-app-text-secondary">{t('domainRequestHint')}</p>
                <Button asChild size="sm">
                  <a href={domainRequestHref}>
                    <HugeiconsIcon icon={Mail01Icon} strokeWidth={1.5} size={16} />
                    {t('domainRequest')}
                  </a>
                </Button>
              </div>
            )}

            <p className="text-xs text-app-text-muted">
              {t('currentUrl')}{' '}
              <code className="rounded bg-app-elevated px-1">{tenant.slug}.attabl.com</code>
            </p>
          </div>
        </SettingsGroup>

        <SettingsGroup icon={GlobalIcon} title={t('languageSection')}>
          <SettingRow wide label={t('languageDescription')} htmlFor="settings-language">
            <Select value={locale} onValueChange={handleLocaleChange}>
              <SelectTrigger id="settings-language" className="w-full">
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
          </SettingRow>
        </SettingsGroup>
      </div>
    </TabsContent>
  );
}
