'use client';

import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import type {
  Fonction,
  Gravite,
  Importance,
  StatutRetour,
} from '@/lib/validations/beta-feedback.schema';

type BadgeVariant = 'destructive' | 'warning' | 'info' | 'muted' | 'success' | 'secondary';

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
const IMPORTANCE_VARIANT: Record<Importance, BadgeVariant> = {
  indispensable: 'destructive',
  utile: 'info',
  bonus: 'muted',
};

function noteVariant(note: number): BadgeVariant {
  if (note >= 4) return 'success';
  if (note === 3) return 'warning';
  return 'destructive';
}

/** Gravite du blocage rencontre ; aucune gravite = aucun blocage. */
export function SeverityBadge({ value }: { value: Gravite | null }) {
  const t = useTranslations('admin.platform.betaFeedback');
  if (!value) return <Badge variant="secondary">{t('blocageNone')}</Badge>;
  return <Badge variant={SEVERITY_VARIANT[value]}>{t(`severities.${value}`)}</Badge>;
}

export function StatusBadge({ value }: { value: StatutRetour }) {
  const t = useTranslations('admin.platform.betaFeedback');
  return <Badge variant={STATUS_VARIANT[value]}>{t(`statuses.${value}`)}</Badge>;
}

export function ImportanceBadge({ value }: { value: Importance | null }) {
  const t = useTranslations('admin.platform.betaFeedback');
  if (!value) return null;
  return <Badge variant={IMPORTANCE_VARIANT[value]}>{t(`importances.${value}`)}</Badge>;
}

/** Pastille de note de 1 a 5, coloree par palier (tokens de statut). */
export function NoteBadge({ value }: { value: number | null }) {
  const t = useTranslations('admin.platform.betaFeedback');
  if (value === null) return null;
  return (
    <Badge variant={noteVariant(value)} className="tabular-nums">
      <span aria-hidden="true">{value} / 5</span>
      <span className="sr-only">{t('noteAria', { note: value })}</span>
    </Badge>
  );
}

/** Fonctions testees : deux badges au plus, puis "+N". */
export function FunctionBadges({ values }: { values: Fonction[] }) {
  const t = useTranslations('admin.platform.betaFeedback');
  if (values.length === 0) return <span className="text-app-text-muted">{t('noFunctions')}</span>;
  const shown = values.slice(0, 2);
  const more = values.length - shown.length;
  return (
    <div className="flex flex-wrap items-center gap-1">
      {shown.map((f) => (
        <Badge key={f} variant="outline">
          {t(`functions.${f}`)}
        </Badge>
      ))}
      {more > 0 && <Badge variant="muted">{t('moreFunctions', { count: more })}</Badge>}
    </div>
  );
}
