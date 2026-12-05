'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { actionUpdateBetaFeedback } from '@/app/actions/beta-feedback';
import { STATUTS_RETOUR, type StatutRetour } from '@/lib/validations/beta-feedback.schema';
import type { BetaFeedbackRow } from '@/services/beta-feedback.service';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { KindBadge, SeverityBadge } from './BetaFeedbackBadges';

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs font-medium text-app-text-muted">{label}</dt>
      <dd className="text-sm text-app-text">{children}</dd>
    </div>
  );
}

function DetailBody({ row }: { row: BetaFeedbackRow }) {
  const t = useTranslations('admin.platform.betaFeedback');
  const locale = useLocale();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [statut, setStatut] = useState<StatutRetour>(row.statut);
  const [note, setNote] = useState(row.note_interne ?? '');

  function save() {
    startTransition(async () => {
      const res = await actionUpdateBetaFeedback({
        id: row.id,
        statut,
        noteInterne: note,
      });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(t('saved'));
      router.refresh();
    });
  }

  const digits = row.whatsapp?.replace(/\D/g, '') ?? '';
  const when = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short' }).format(
    new Date(row.created_at),
  );

  return (
    <div className="flex flex-col gap-5 px-4 pb-6">
      <div className="flex flex-wrap gap-2">
        <KindBadge value={row.type_retour} />
        <SeverityBadge value={row.gravite} />
      </div>
      <dl className="grid grid-cols-2 gap-4">
        <Info label={t('colDate')}>{when}</Info>
        <Info label={t('business')}>{t(`businessTypes.${row.type_commerce}`)}</Info>
        <Info label={t('colDevice')}>{t(`devices.${row.appareil}`)}</Info>
        <Info label={t('colScreen')}>{row.ecran ?? t('noScreen')}</Info>
        <Info label={t('contact')}>
          {!row.recontact ? (
            t('noContact')
          ) : digits ? (
            <a
              href={`https://wa.me/${digits}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-accent underline underline-offset-2"
            >
              {row.whatsapp}
            </a>
          ) : row.traite_le ? (
            t('contactNumberErased')
          ) : (
            t('contactNoNumber')
          )}
        </Info>
      </dl>
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-app-text-muted">{t('message')}</span>
        <p className="whitespace-pre-wrap break-words rounded-xl border border-app-border bg-app-elevated p-3 text-sm text-app-text">
          {row.description}
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="beta-statut">{t('status')}</Label>
        <Select value={statut} onValueChange={(v) => setStatut(v as StatutRetour)}>
          <SelectTrigger id="beta-statut" className="min-h-[44px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUTS_RETOUR.map((s) => (
              <SelectItem key={s} value={s} className="min-h-[44px]">
                {t(`statuses.${s}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="beta-note">{t('note')}</Label>
        <Textarea
          id="beta-note"
          rows={4}
          maxLength={4000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t('notePlaceholder')}
        />
      </div>
      <Button type="button" onClick={save} disabled={pending} className="min-h-[44px]">
        {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {pending ? t('saving') : t('save')}
      </Button>
    </div>
  );
}

export function BetaFeedbackDetail({
  row,
  onClose,
}: {
  row: BetaFeedbackRow | null;
  onClose: () => void;
}) {
  const t = useTranslations('admin.platform.betaFeedback');
  return (
    <Sheet open={row !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{t('detailTitle', { name: row?.prenom ?? '' })}</SheetTitle>
          <SheetDescription>{t('detailDescription')}</SheetDescription>
        </SheetHeader>
        {row && <DetailBody key={row.id} row={row} />}
      </SheetContent>
    </Sheet>
  );
}
