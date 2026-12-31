'use client';

import { useFormatter, useLocale, useTranslations } from 'next-intl';
import type { DueDate } from '@/lib/billing/due-dates';
import { calendarDays, daysBlock, methodKey, statusOf } from '../due-dates/presentation';
import { useDueWords } from '../due-dates/use-due-words';
import { duree, quand, type Client } from './client';
import { useEspace } from './contexte';

/** Les phrases de l'espace clients. Les mots des echeances viennent de `dueDates`. */
export function useMots() {
  const { now } = useEspace();
  const t = useTranslations('admin.platform.espace');
  const format = useFormatter();
  const locale = useLocale();
  const { t: td, day, planName } = useDueWords();

  /** L'etat detaille, mot pour mot celui de l'onglet Echeances. */
  function statut(due: DueDate): string {
    const s = statusOf(due);
    if (s.freeze) return td('status.closed', { reason: td(`freezes.${s.freeze}`) });
    return s.method ? td(`awaited.${s.method}`) : td(`status.${s.key}`);
  }

  const enMots = (jours: number, court: boolean) => {
    const { unite, nombre } = duree(jours);
    return t(`duree.${court && unite === 'jours' ? 'joursCourt' : unite}`, { nombre });
  };

  /** "Reste 2 jours", "Retard 9 jours", "Depuis 12 jours", ou l'etat quand aucun compte n'existe. */
  function delai({ due, tenant, suivi }: Client, court = false): string | null {
    if (tenant.suspended_at) {
      const jours = Math.max(0, -calendarDays(tenant.suspended_at, now));
      return jours === 0
        ? t('delai.aujourdhui')
        : t('delai.depuis', { duree: enMots(jours, court) });
    }
    if (!suivi) return null;
    const bloc = daysBlock(due, now);
    if ('word' in bloc) return bloc.word === 'today' ? t('delai.aujourdhui') : null;
    return t(`delai.${bloc.label}`, { duree: enMots(bloc.days, court) });
  }

  /** Pourquoi ce restaurant est a traiter, en une ligne. */
  function raison(client: Client): string {
    const { due } = client;
    const bloc = daysBlock(due, now);
    if (due.action === 'confirm_payment' || 'word' in bloc) {
      if (!('word' in bloc) || bloc.word !== 'today' || due.action === 'confirm_payment') {
        return statut(due);
      }
      return t(due.onTrial ? 'raison.essaiAujourdhui' : 'raison.aujourdhui');
    }
    const reste = enMots(bloc.days, false);
    if (due.onTrial) return t(`raison.essai.${bloc.label}`, { duree: reste });
    const base = t(`delai.${bloc.label}`, { duree: reste });
    // Un virement ou un cheque peut etre en route : le dire avant de relancer.
    const habitude = due.lastPayment?.method ?? '';
    const lent = ['bank_transfer', 'check'].includes(habitude) ? habitude : null;
    const attendu = due.expectedMethod ?? (due.state === 'late' ? lent : null);
    return attendu ? `${base}, ${td(`methods.${methodKey(attendu)}`)}` : base;
  }

  /** "Fini le 22 dec.", "Au 2 janv.", "Suspendu le 27 dec.". */
  function periode({ due, tenant }: Client): string {
    if (tenant.suspended_at) return t('periode.suspendu', { date: day(tenant.suspended_at) });
    if (!due.endsAt) return t('periode.inconnue');
    const fini = Date.parse(due.endsAt) <= now;
    return t(fini ? 'periode.fini' : 'periode.au', { date: day(due.endsAt) });
  }

  function formule({ due, tenant }: Client): string {
    const nom = planName(tenant.subscription_plan);
    return due.paidMonths && due.paidMonths > 1
      ? td('planMonths', { plan: nom, count: due.paidMonths })
      : nom;
  }

  function moment(iso: string): string {
    const q = quand(iso, now);
    if (q === 'hier') return t('hier');
    if (q === 'date') return day(iso);
    return format.dateTime(new Date(iso), { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
  }

  /** `AAAA-MM` vers "decembre", "Decembre 2026" ou "Dec.". */
  function mois(cle: string, forme: 'long' | 'complet' | 'court'): string {
    const texte = format.dateTime(new Date(`${cle}-01T00:00:00Z`), {
      month: forme === 'court' ? 'short' : 'long',
      year: forme === 'complet' ? 'numeric' : undefined,
      timeZone: 'UTC',
    });
    return forme === 'long' ? texte : texte.charAt(0).toUpperCase() + texte.slice(1);
  }

  /** "2 janvier" ou "18 aout 2026" : le mois en entier. */
  function jourEntier(iso: string, annee = false): string {
    const texte = format.dateTime(new Date(iso), {
      day: 'numeric',
      month: 'long',
      year: annee ? 'numeric' : undefined,
      timeZone: 'UTC',
    });
    return locale.startsWith('fr') ? texte.replace(/^1 /, '1er ') : texte;
  }

  const jour = format.dateTime(new Date(now), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const aujourdhui = jour.charAt(0).toUpperCase() + jour.slice(1);

  const moyen = (method: string | null) =>
    method === 'card' ? t('carte') : td(`methods.${methodKey(method)}`);

  /** "Virement, 28 nov.", "Orange Money, aujourd'hui". */
  function moyenEtDate(method: string, iso: string): string {
    const q = quand(iso, now);
    const jour = q === 'date' ? day(iso) : t(q === 'hier' ? 'hier' : 'aujourdhui').toLowerCase();
    const nom = moyen(method);
    return `${nom.charAt(0).toUpperCase()}${nom.slice(1)}, ${jour}`;
  }

  return {
    t,
    td,
    day,
    moyenEtDate,
    jourEntier,
    aujourdhui,
    statut,
    delai,
    raison,
    periode,
    formule,
    moment,
    mois,
    moyen,
    planName,
  };
}
