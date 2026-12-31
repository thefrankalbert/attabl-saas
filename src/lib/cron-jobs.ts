/**
 * Les taches planifiees et leur frequence (UTC). Source unique pour les routes
 * (moniteur, battement) et la console de la plateforme. vercel.json doit dire
 * la meme chose: verifie par src/lib/__tests__/cron-jobs.test.ts.
 */
export const CRON_JOBS = {
  reminders: '* * * * *',
  'freeze-expired-trials': '0 2 * * *',
  'reconcile-payments': '0 3 * * *',
  'trial-idle-emails': '0 9 * * *',
  'mobile-money': '0 * * * *',
  'stock-verification': '0 4 * * *',
  'stock-digest': '0 6 * * *',
} as const;

export type CronJob = keyof typeof CRON_JOBS;

const MINUTE_MS = 60_000;

/**
 * Au-dela de ce silence, la tache est consideree comme ne passant plus:
 * l'intervalle prevu plus une marge (10 min pour la tache a la minute, 1 h
 * sinon). ponytail: trois formes reconnues (chaque minute, chaque heure, chaque
 * jour), les seules de CRON_JOBS.
 */
export function cronSilenceLimitMs(schedule: string): number {
  if (schedule === '* * * * *') return 10 * MINUTE_MS;
  if (schedule === '0 * * * *') return 2 * 60 * MINUTE_MS;
  return 25 * 60 * MINUTE_MS;
}

/** Le rythme d'une tache en mots simples : chaque minute, chaque heure, ou l'heure du jour (UTC, l'heure de Ouagadougou). */
export function cronRhythm(schedule: string): {
  every: 'minute' | 'hour' | 'night' | 'morning';
  hour: number;
} {
  if (schedule === '* * * * *') return { every: 'minute', hour: 0 };
  if (schedule === '0 * * * *') return { every: 'hour', hour: 0 };
  const hour = Number(schedule.split(' ')[1]);
  return { every: hour < 6 ? 'night' : 'morning', hour };
}
