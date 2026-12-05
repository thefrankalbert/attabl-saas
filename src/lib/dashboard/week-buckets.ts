/** Une barre du graphique: un jour (`date` = AAAA-MM-JJ) avec ses deux canaux. */
export interface ChannelDay {
  date: string;
  surplace: number;
  emporter: number;
}

export interface ChannelWeek extends ChannelDay {
  /** Premiere ou derniere semaine, vue en partie seulement (jours manquants). */
  partial: boolean;
}

/** Jour de la semaine d'une date AAAA-MM-JJ, lundi = 0 (calcul sur la chaine, aucun fuseau). */
function mondayIndex(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

/** Lundi de la semaine d'une date AAAA-MM-JJ, au meme format. */
function weekStart(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const monday = new Date(Date.UTC(y, m - 1, d - mondayIndex(date)));
  return monday.toISOString().slice(0, 10);
}

/**
 * Regroupe des jours consecutifs par semaine (semaines du lundi au dimanche).
 * `date` d'une barre = le lundi de sa semaine. La premiere semaine est partielle
 * si la serie ne commence pas un lundi, la derniere si elle ne finit pas un
 * dimanche (semaine en cours): le graphique le signale dans l'infobulle.
 */
export function groupByWeek(days: readonly ChannelDay[]): ChannelWeek[] {
  const weeks: ChannelWeek[] = [];
  for (const day of days) {
    const start = weekStart(day.date);
    const last = weeks[weeks.length - 1];
    if (last && last.date === start) {
      last.surplace += day.surplace;
      last.emporter += day.emporter;
    } else {
      weeks.push({ date: start, surplace: day.surplace, emporter: day.emporter, partial: false });
    }
  }
  if (weeks.length > 0) {
    if (mondayIndex(days[0].date) !== 0) weeks[0].partial = true;
    if (mondayIndex(days[days.length - 1].date) !== 6) weeks[weeks.length - 1].partial = true;
  }
  return weeks;
}
