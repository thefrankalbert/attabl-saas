'use client';

import { useState, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loading03Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { actionUpdateBetaFeedback } from '@/app/actions/beta-feedback';
import { useReverification } from '@/components/shared/mfa/ReverificationDialog';
import { STATUTS_RETOUR, type StatutRetour } from '@/lib/validations/beta-feedback.schema';
import type { BetaFeedbackRow } from '@/services/beta-feedback.service';
import { Button } from '@/components/ui/button';
import { Field, FieldContent, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Item, ItemContent } from '@/components/ui/item';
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
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { FunctionBadges, ImportanceBadge, NoteBadge, SeverityBadge } from './BetaFeedbackBadges';

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs font-medium text-app-text-muted">{label}</dt>
      <dd className="text-sm text-app-text">{children}</dd>
    </div>
  );
}

/** Texte libre du testeur : rendu en texte brut, retours a la ligne conserves. */
function TextBlock({ label, text }: { label: string; text: string | null }) {
  const t = useTranslations('admin.platform.betaFeedback');
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-app-text-muted">{label}</span>
      {text ? (
        <Item variant="outline" size="sm">
          <ItemContent className="min-w-0">
            <p className="whitespace-pre-wrap break-words text-sm text-app-text">{text}</p>
          </ItemContent>
        </Item>
      ) : (
        <p className="text-sm text-app-text-muted">{t('noText')}</p>
      )}
    </div>
  );
}

function ContactInfo({ row }: { row: BetaFeedbackRow }) {
  const t = useTranslations('admin.platform.betaFeedback');
  const digits = row.whatsapp?.replace(/\D/g, '') ?? '';
  if (!row.recontact) return <>{t('noContact')}</>;
  if (digits) {
    return (
      <a
        href={`https://wa.me/${digits}`}
        target="_blank"
        rel="noopener noreferrer"
        className="text-accent underline underline-offset-2"
      >
        {row.whatsapp}
      </a>
    );
  }
  return <>{row.traite_le ? t('contactNumberErased') : t('contactNoNumber')}</>;
}

function ExperienceDetail({ row }: { row: BetaFeedbackRow }) {
  const t = useTranslations('admin.platform.betaFeedback');
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <NoteBadge value={row.note_globale} />
        <SeverityBadge value={row.gravite} />
      </div>
      <dl className="grid grid-cols-2 gap-4">
        <Info label={t('colDevice')}>{row.appareil ? t(`devices.${row.appareil}`) : ''}</Info>
        {row.gravite && <Info label={t('colScreen')}>{row.ecran ?? t('noScreen')}</Info>}
        {/* null : retour envoye avant ces questions. */}
        <Info label={t('colContinue')}>
          {row.continuer ? t(`continuers.${row.continuer}`) : t('notAsked')}
        </Info>
        {row.frein && <Info label={t('colBrake')}>{t(`freins.${row.frein}`)}</Info>}
        <Info label={t('colPrice')}>
          {row.avis_prix ? t(`avisPrix.${row.avis_prix}`) : t('notAsked')}
        </Info>
      </dl>
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-app-text-muted">{t('colFunctions')}</span>
        <FunctionBadges values={row.fonctions_testees} />
      </div>
      <TextBlock label={t('whatPleased')} text={row.ce_qui_plait} />
      <TextBlock label={t('whatStuck')} text={row.ce_qui_coince} />
    </>
  );
}

function IdeaDetail({ row }: { row: BetaFeedbackRow }) {
  const t = useTranslations('admin.platform.betaFeedback');
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <ImportanceBadge value={row.importance} />
      </div>
      <Info label={t('colTitle')}>
        <span className="whitespace-pre-wrap break-words font-medium">{row.titre}</span>
      </Info>
      <TextBlock label={t('ideaDescription')} text={row.description} />
    </>
  );
}

function DetailBody({ row }: { row: BetaFeedbackRow }) {
  const t = useTranslations('admin.platform.betaFeedback');
  const locale = useLocale();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { reverifiable, dialog } = useReverification();
  const [statut, setStatut] = useState<StatutRetour>(row.statut);
  const [note, setNote] = useState(row.note_interne ?? '');

  function save() {
    startTransition(async () => {
      const res = await reverifiable(() =>
        actionUpdateBetaFeedback({ id: row.id, statut, noteInterne: note }),
      );
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(t('saved'));
      router.refresh();
    });
  }

  const when = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short' }).format(
    new Date(row.created_at),
  );

  return (
    <div className="mt-4 flex flex-col gap-5">
      {row.type_retour === 'experience' ? <ExperienceDetail row={row} /> : <IdeaDetail row={row} />}
      <dl className="grid grid-cols-2 gap-4">
        <Info label={t('colDate')}>{when}</Info>
        <Info label={t('business')}>{t(`businessTypes.${row.type_commerce}`)}</Info>
        <Info label={t('contact')}>
          <ContactInfo row={row} />
        </Info>
      </dl>
      <FieldGroup>
        <Field orientation="responsive">
          <FieldContent className="flex-1">
            <FieldLabel htmlFor="beta-statut">{t('status')}</FieldLabel>
          </FieldContent>
          <div className="flex @md/field-group:w-64! @md/field-group:shrink-0">
            <Select value={statut} onValueChange={(v) => setStatut(v as StatutRetour)}>
              <SelectTrigger id="beta-statut" className="min-h-[44px] w-full">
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
        </Field>
        <Field>
          <FieldLabel htmlFor="beta-note">{t('note')}</FieldLabel>
          <Textarea
            id="beta-note"
            rows={4}
            maxLength={4000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t('notePlaceholder')}
          />
        </Field>
      </FieldGroup>
      <SheetFooter>
        <Button type="button" onClick={save} disabled={pending} className="min-h-[44px]">
          {pending && (
            <HugeiconsIcon
              icon={Loading03Icon}
              size={16}
              strokeWidth={1.5}
              className="animate-spin"
            />
          )}
          {pending ? t('saving') : t('save')}
        </Button>
      </SheetFooter>
      {dialog}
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
          <SheetDescription>
            {row?.type_retour === 'fonctionnalite' ? t('detailIdea') : t('detailExperience')}
          </SheetDescription>
        </SheetHeader>
        {row && <DetailBody key={row.id} row={row} />}
      </SheetContent>
    </Sheet>
  );
}
