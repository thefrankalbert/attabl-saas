/**
 * Tenant timezone resolution.
 *
 * The `tenants` table has no `timezone` column today. This helper derives a
 * reasonable IANA timezone string from the tenant's `country` (which IS on
 * the schema, see src/lib/cache.ts:42) so that month-start boundaries align
 * with local time rather than server UTC.
 *
 * Dominant ATTABL tenant geography: francophone West/Central Africa.
 * Fallback: `Africa/Abidjan` (UTC+0, matches Greenwich, no DST).
 */

export const COUNTRY_TZ: Readonly<Record<string, string>> = {
  // Central Africa (WAT, UTC+1)
  CM: 'Africa/Douala', // Cameroun
  TD: 'Africa/Ndjamena', // Tchad
  CF: 'Africa/Bangui', // Centrafrique
  CD: 'Africa/Kinshasa', // RDC (partie ouest)
  CG: 'Africa/Brazzaville', // Congo
  GA: 'Africa/Libreville', // Gabon
  GQ: 'Africa/Malabo', // Guinée équatoriale
  NE: 'Africa/Niamey', // Niger
  NG: 'Africa/Lagos', // Nigeria

  // West Africa (GMT, UTC+0)
  CI: 'Africa/Abidjan', // Côte d'Ivoire
  SN: 'Africa/Dakar', // Sénégal
  BF: 'Africa/Ouagadougou', // Burkina Faso
  ML: 'Africa/Bamako', // Mali
  GN: 'Africa/Conakry', // Guinée
  GH: 'Africa/Accra', // Ghana
  TG: 'Africa/Lome', // Togo
  BJ: 'Africa/Porto-Novo', // Bénin
  MR: 'Africa/Nouakchott', // Mauritanie

  // East Africa (EAT, UTC+3)
  RW: 'Africa/Kigali',
  BI: 'Africa/Bujumbura',
  KE: 'Africa/Nairobi',
  UG: 'Africa/Kampala',
  TZ: 'Africa/Dar_es_Salaam',

  // Europe (selection)
  FR: 'Europe/Paris',
  BE: 'Europe/Brussels',
  LU: 'Europe/Luxembourg',
  CH: 'Europe/Zurich',

  // North America (selection)
  US: 'America/New_York',
  CA: 'America/Toronto',
};

const DEFAULT_TIMEZONE = 'Africa/Abidjan';

// `tenants.country` stocke un NOM de pays (defaut 'Cameroun', onboarding
// 'Burkina Faso'), pas un code ISO: sans cette table, un restaurant de
// Cameroun ou du Tchad (UTC+1) tombait sur la zone par defaut (UTC+0) et son
// "aujourd'hui" basculait une heure trop tard (audit R-02).
const NAME_TO_CODE: Record<string, string> = {
  CAMEROUN: 'CM',
  CAMEROON: 'CM',
  'REPUBLIQUE DU CAMEROUN': 'CM',
  TCHAD: 'TD',
  CHAD: 'TD',
  CENTRAFRIQUE: 'CF',
  'REPUBLIQUE CENTRAFRICAINE': 'CF',
  'CENTRAL AFRICAN REPUBLIC': 'CF',
  CONGO: 'CG',
  'REPUBLIQUE DU CONGO': 'CG',
  'CONGO BRAZZAVILLE': 'CG',
  RDC: 'CD',
  DRC: 'CD',
  'RD CONGO': 'CD',
  'CONGO KINSHASA': 'CD',
  'REPUBLIQUE DEMOCRATIQUE DU CONGO': 'CD',
  GABON: 'GA',
  'GUINEE EQUATORIALE': 'GQ',
  'EQUATORIAL GUINEA': 'GQ',
  NIGERIA: 'NG',
  NIGER: 'NE',
  "COTE D'IVOIRE": 'CI',
  'IVORY COAST': 'CI',
  SENEGAL: 'SN',
  'BURKINA FASO': 'BF',
  MALI: 'ML',
  GUINEE: 'GN',
  GUINEA: 'GN',
  GHANA: 'GH',
  TOGO: 'TG',
  BENIN: 'BJ',
  MAURITANIE: 'MR',
  MAURITANIA: 'MR',
  FRANCE: 'FR',
  BELGIQUE: 'BE',
  BELGIUM: 'BE',
  SUISSE: 'CH',
  SWITZERLAND: 'CH',
  LUXEMBOURG: 'LU',
  RWANDA: 'RW',
  BURUNDI: 'BI',
  KENYA: 'KE',
  OUGANDA: 'UG',
  UGANDA: 'UG',
  TANZANIE: 'TZ',
  TANZANIA: 'TZ',
  CANADA: 'CA',
  'ETATS UNIS': 'US',
  'UNITED STATES': 'US',
};

/** Accents, apostrophes typographiques, tirets et espaces multiples ignores. */
export function normalizeCountry(raw: string): string {
  const up = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u2018\u2019`]/g, "'")
    .replace(/[-_\u2010-\u2015]/g, ' ')
    .replace(/\s+/g, ' ')
    .toUpperCase()
    .trim();
  return NAME_TO_CODE[up] ?? up;
}

/**
 * Code pays ISO 3166-1 alpha-2 d'un nom saisi librement, ou rien s'il n'est pas
 * reconnu ("Congo" seul designe deux pays).
 */
export function countryIsoCode(raw: string | null | undefined): string | undefined {
  if (!raw || raw.trim().toUpperCase() === 'CONGO') return undefined;
  const code = normalizeCountry(raw);
  return code in COUNTRY_TZ ? code : undefined;
}

/** Resolve an IANA timezone for the given tenant (or fall back to the default). */
export function resolveTenantTimezone(tenant: { country?: string | null }): string {
  if (!tenant.country) return DEFAULT_TIMEZONE;
  const code = normalizeCountry(tenant.country);
  return COUNTRY_TZ[code] ?? DEFAULT_TIMEZONE;
}

const OFFSET_RE = /(?:GMT|UTC)\s*([+-])?(\d{1,2})(?::?(\d{2}))?/;

/**
 * Return the IANA tz offset (in minutes, positive east of GMT) that applies
 * at the given instant. Uses Intl's `longOffset` token (Node 20+, all modern
 * browsers). Falls back to 0 if the platform reports an unexpected shape.
 */
function tzOffsetMinutes(tz: string, at: Date): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      timeZoneName: 'longOffset',
    }).formatToParts(at);
    const raw = parts.find((p) => p.type === 'timeZoneName')?.value ?? '';
    const match = raw.match(OFFSET_RE);
    if (!match) return 0;
    const sign = match[1] === '-' ? -1 : 1;
    const h = Number(match[2] || 0);
    const m = Number(match[3] || 0);
    return sign * (h * 60 + m);
  } catch {
    return 0;
  }
}

/**
 * Debut de journee (00:00 locale du restaurant) `daysAgo` jours avant `now`,
 * serialise en instant absolu. Remplace `setHours(0, 0, 0, 0)`, qui prenait
 * minuit du serveur (UTC sur Vercel) cote page et minuit de l'appareil cote
 * client: deux "aujourd'hui" differents pour le meme restaurant (audit R-02).
 * Decision: la journee de caisse est celle du restaurant, deduite de son pays
 * (pas de colonne fuseau en base), repli Africa/Abidjan.
 */
export function getTenantDayStart(
  tenant: { country?: string | null },
  daysAgo = 0,
  now = new Date(),
): Date {
  return getDayStartInZone(resolveTenantTimezone(tenant), daysAgo, now);
}

/**
 * Bornes d'un jour calendaire `AAAA-MM-JJ` dans un fuseau IANA: 00:00:00.000 et
 * 23:59:59.999 locales, en instants ISO. `null` si la date est mal formee.
 * Sert aux dates saisies sans heure (fin d'un coupon, B35): "jusqu'au 31/12"
 * vaut jusqu'a la fin du 31/12 chez le restaurant, pas jusqu'a minuit UTC.
 */
export function zonedDayBounds(day: string, tz: string): { start: string; end: string } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const startOf = (dd: number): number => {
    const naive = Date.UTC(y, mo - 1, dd, 0, 0, 0, 0);
    return naive - tzOffsetMinutes(tz, new Date(naive)) * 60 * 1000;
  };
  const start = startOf(d);
  if (Number.isNaN(start)) return null;
  return {
    start: new Date(start).toISOString(),
    end: new Date(startOf(d + 1) - 1).toISOString(),
  };
}

/**
 * Jour calendaire `AAAA-MM-JJ` d'un instant, dans le fuseau IANA donne (celui du
 * RESTAURANT), quel que soit le fuseau de l'appareil. Inverse de
 * `zonedDayBounds`: relire puis reenregistrer une borne ne la deplace pas
 * (B35, contre-audit 1: relue dans le fuseau de l'appareil, la fin "31/12" d'un
 * restaurant burkinabe s'affichait "01/01" a Douala, et chaque sauvegarde
 * allongeait le coupon d'un jour). Chaine vide si l'instant est illisible.
 */
export function isoToZonedDay(iso: string, tz: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Meme calcul a partir d'un fuseau IANA deja resolu (cote client). */
export function getDayStartInZone(tz: string, daysAgo = 0, now = new Date()): Date {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const year = Number(parts.find((p) => p.type === 'year')?.value);
  const month = Number(parts.find((p) => p.type === 'month')?.value);
  const day = Number(parts.find((p) => p.type === 'day')?.value);
  if (!year || !month || !day) {
    const d = new Date(now);
    d.setDate(d.getDate() - daysAgo);
    d.setHours(0, 0, 0, 0);
    return d;
  }
  const naiveStart = new Date(Date.UTC(year, month - 1, day - daysAgo, 0, 0, 0, 0));
  const offset = tzOffsetMinutes(tz, naiveStart);
  return new Date(naiveStart.getTime() - offset * 60 * 1000);
}
