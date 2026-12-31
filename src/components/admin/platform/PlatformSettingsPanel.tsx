'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { actionUpdateSupportContact } from '@/app/actions/platform-admin';
import { useReverification } from '@/components/shared/mfa/ReverificationDialog';
import { cn } from '@/lib/utils';
import { ACCENT, Carte } from './espace/morceaux';

/** Le numero du support, commun a tous les restaurants. */
export function PlatformSettingsPanel({ supportPhone }: { supportPhone: string }) {
  const t = useTranslations('admin.platform.settings');
  const router = useRouter();
  const [phone, setPhone] = useState(supportPhone);
  const [isPending, startTransition] = useTransition();
  const { reverifiable, dialog } = useReverification();

  const save = () =>
    startTransition(async () => {
      const res = await reverifiable(() => actionUpdateSupportContact(phone));
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(t('saved'));
      router.refresh();
    });

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold text-app-text">{t('supportTitle')}</h2>
      <p className="text-sm text-app-text-muted">{t('supportIntro')}</p>
      <Carte className="flex flex-col gap-3 p-4 sm:flex-row sm:items-end">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Label htmlFor="support-phone">{t('supportLabel')}</Label>
          <Input
            id="support-phone"
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+226 70 00 00 00"
            className="max-lg:h-11"
          />
        </div>
        <Button
          className={cn(ACCENT, 'max-lg:h-11')}
          onClick={save}
          disabled={isPending || phone.trim() === supportPhone}
        >
          {isPending ? t('saving') : t('save')}
        </Button>
      </Carte>
      {dialog}
    </section>
  );
}
