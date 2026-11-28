/**
 * Fuseau des restaurants : controle de coherence et reprise (lot 2 des roles).
 *
 * La base lit `tenants.timezone` pour borner la journee de service des postes
 * de caisse ; les ecrans calculent le fuseau a partir du PAYS
 * (`resolveTenantTimezone`). Les deux doivent dire la meme chose. La colonne a
 * ete creee avec un defaut unique (`Africa/Douala`) : tant que la reprise n'est
 * pas faite, un restaurant d'un autre pays porte un fuseau faux. Un membre qui
 * a `settings.edit` peut aussi changer le pays par l'API sans passer par le
 * code : le controle le voit.
 *
 * Usage :
 *   npx tsx scripts/verifier-fuseaux-restaurants.ts           # lecture seule : liste les ecarts
 *   npx tsx scripts/verifier-fuseaux-restaurants.ts --write   # corrige les ecarts
 *
 * Sortie : `^fuseaux: OK` (aucun ecart) ou `^fuseaux: N ecart(s)`. Code de
 * sortie 1 s'il reste un ecart (lecture seule), pour servir de porte.
 *
 * --write exige CONFIRM_TIMEZONE_BACKFILL=yes. Identifiants : SUPABASE_URL (ou
 * NEXT_PUBLIC_SUPABASE_URL) et SUPABASE_SERVICE_ROLE_KEY, fournis par
 * l'environnement ; le script ne charge AUCUN fichier .env.
 */
import { createClient } from '@supabase/supabase-js';
import { findTimezoneDrift, type TenantTimezoneRow } from '../src/lib/tenant-timezone-drift';

function out(line: string): void {
  process.stdout.write(`${line}\n`);
}

function fail(message: string): never {
  process.stderr.write(`ERREUR: ${message}\n`);
  process.exit(2);
}

async function main(): Promise<void> {
  const write = process.argv.includes('--write');
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) fail('SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont requis.');
  if (write && process.env.CONFIRM_TIMEZONE_BACKFILL !== 'yes') {
    fail('--write exige CONFIRM_TIMEZONE_BACKFILL=yes.');
  }

  const admin = createClient(url, key, { auth: { persistSession: false } });
  const { data, error } = await admin
    .from('tenants')
    .select('id, slug, country, timezone')
    .order('slug');
  if (error) fail(`lecture de tenants: ${error.message}`);

  const rows = (data ?? []) as TenantTimezoneRow[];
  const drift = findTimezoneDrift(rows);
  out(`restaurants lus: ${rows.length}`);
  for (const row of drift) {
    out(
      `  ${row.slug}: pays "${row.country ?? ''}", stocke ${row.timezone}, attendu ${row.expected}`,
    );
  }

  if (!write || drift.length === 0) {
    out(drift.length === 0 ? 'fuseaux: OK' : `fuseaux: ${drift.length} ecart(s)`);
    process.exit(drift.length === 0 ? 0 : 1);
  }

  for (const row of drift) {
    // N'ecrit que `timezone`, et seulement si la ligne n'a pas bouge entre-temps.
    const { error: updateError } = await admin
      .from('tenants')
      .update({ timezone: row.expected })
      .eq('id', row.id)
      .eq('timezone', row.timezone);
    if (updateError) fail(`ecriture de ${row.slug}: ${updateError.message}`);
  }
  out(`fuseaux: ${drift.length} corrige(s)`);
}

void main();
