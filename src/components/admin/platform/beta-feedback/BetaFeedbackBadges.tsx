'use client';

import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import type { Gravite, StatutRetour, TypeRetour } from '@/lib/validations/beta-feedback.schema';

type BadgeVariant = 'destructive' | 'warning' | 'info' | 'muted' | 'success';

const KIND_VARIANT: Record<TypeRetour, BadgeVariant> = {
  bug: 'destructive',
  difficulte: 'warning',
  idee: 'info',
  question: 'muted',
};
const SEVERITY_VARIANT: Record<Gravite, BadgeVariant> = {
  bloquant: 'destructive',
  genant: 'warning',
  mineur: 'muted',
};
const STATUS_VARIANT: Record<StatutRetour, BadgeVariant> = {
  nouveau: 'info',
  en_cours: 'warning',
  traite: 'success',
  ecarte: 'muted',
};

export function KindBadge({ value }: { value: TypeRetour }) {
  const t = useTranslations('admin.platform.betaFeedback');
  return <Badge variant={KIND_VARIANT[value]}>{t(`kinds.${value}`)}</Badge>;
}

export function SeverityBadge({ value }: { value: Gravite }) {
  const t = useTranslations('admin.platform.betaFeedback');
  return <Badge variant={SEVERITY_VARIANT[value]}>{t(`severities.${value}`)}</Badge>;
}

export function StatusBadge({ value }: { value: StatutRetour }) {
  const t = useTranslations('admin.platform.betaFeedback');
  return <Badge variant={STATUS_VARIANT[value]}>{t(`statuses.${value}`)}</Badge>;
}
