#!/usr/bin/env bash
# Verrouille les garde-fous de scripts/staging/charger-base-staging.sh:
#   - refus ABSOLU quand l'URL designe la production (avant toute connexion);
#   - refus sur une base non vide, sauf --reprendre;
#   - l'URL, le mot de passe et l'hote ne sont jamais affiches;
#   - temoin positif: sur une base de test vide, le chargement a bien lieu.
# Le script tourne dans un bac a sable avec un FAUX `psql` qui ne fait qu'enregistrer
# ses arguments: aucune base n'est jamais contactee.
# Sortie: ^charger-base-staging: N/N passed
set -euo pipefail
cd "$(dirname "$0")/../.."

sandbox="$(mktemp -d)"
trap 'rm -rf "$sandbox"' EXIT
mkdir -p "$sandbox/scripts/staging" "$sandbox/bin" "$sandbox/supabase/migrations"
cp scripts/staging/charger-base-staging.sh scripts/staging/lib-garde.sh scripts/staging/buckets-staging.sql "$sandbox/scripts/staging/"
cp scripts/verifier-instantane.sh "$sandbox/scripts/"

cat > "$sandbox/supabase/schema.sql" <<'SQL'
-- SCHEMA_SNAPSHOT_MIGRATION=20260102000000
-- SCHEMA_SNAPSHOT_FICHIERS=2
select 1;
SQL
echo "select 1;" > "$sandbox/supabase/migrations/20260101000000_avant.sql"
echo "select 1;" > "$sandbox/supabase/migrations/20260102000000_marqueur.sql"
echo "select 1;" > "$sandbox/supabase/migrations/20260103000000_apres.sql"
echo "select 1;" > "$sandbox/supabase/migrations/20260104000000_apres_bis.sql"

cat > "$sandbox/bin/psql" <<'STUB'
#!/usr/bin/env bash
echo "$*" >> "$PSQL_CALLS"
env | grep '^PG' >> "$SANDBOX_ENV" || true
args="$*"
if [ -n "${STUB_FAIL_ON:-}" ] && [[ "$args" == *"-f"*"$STUB_FAIL_ON"* ]]; then
  echo "psql: error: connection to server at \"$STUB_HOTE\" failed for $1 (password $STUB_MDP)" >&2
  exit 1
fi
case "$args" in
  *"not like 'staging-%'"*) echo "${STUB_AUTRES:-0}" ;;
  *"to_regclass('auth.users')"*) echo "${STUB_AUTH:-t}" ;;
  *"to_regclass('public.tenants')"*) echo "${STUB_TENANTS:-f}" ;;
  *"select version from"*) printf '%s\n' ${STUB_DEJA:-} ;;
  *"has_column_privilege('authenticated'"*) echo "${STUB_COLONNES-full_name,last_login,last_login_at,login_count,phone}" ;;
  *"'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN'"*) echo "${STUB_LARGES-0}" ;;
  *"has_function_privilege('anon'"*) echo "${STUB_ANON_EXEC-f}" ;;
esac
exit 0
STUB
chmod +x "$sandbox/bin/psql"
export PATH="$sandbox/bin:$PATH"
export PSQL_CALLS="$sandbox/calls.log" SANDBOX_ENV="$sandbox/env.log"
export STUB_HOTE="aws-0-eu-west-1.pooler.supabase.com"
export STUB_MDP="Mdp-Secret-42"

ok_url="postgresql://postgres.abcdefghijklmnopqrst:${STUB_MDP}@${STUB_HOTE}:5432/postgres"
prod_ref="nqufpobuozrzwpeijkxt"

passed=0
total=0
sortie=""
code=0
lancer() { # args du script ; resultat dans $sortie / $code
  : > "$PSQL_CALLS"
  set +e
  sortie="$(bash "$sandbox/scripts/staging/charger-base-staging.sh" "$@" 2>&1)"
  code=$?
  set -e
}
verdict() { # nom condition(0=ok)
  total=$((total + 1))
  if [ "$2" = "0" ]; then passed=$((passed + 1)); echo "ok - $1"; else echo "FAIL - $1"; echo "$sortie" | sed 's/^/    /'; fi
}
a_appele() { [ -s "$PSQL_CALLS" ]; }
a_applique() { grep -q -- "-f supabase/$1" "$PSQL_CALLS"; }
no_fuite() { ! printf "%s" "$sortie" | grep -qE "$STUB_MDP|postgresql://"; }
no_hote_apres_echec() { ! printf "%s" "$sortie" | sed -n "/^staging: ECHEC/,\$p" | grep -q "$STUB_HOTE"; }

# ---------------------------------------------------------------- production
echo "STAGING_DATABASE_URL=postgresql://postgres.${prod_ref}:${STUB_MDP}@${STUB_HOTE}:5432/postgres" > "$sandbox/.env.staging"
lancer --confirmer
r=1; [ "$code" = 2 ] && printf '%s' "$sortie" | grep -q '^staging: REFUSE' && ! a_appele && r=0
verdict "prod (ref dans l'utilisateur): refus, AUCUNE connexion" "$r"

echo "STAGING_DATABASE_URL=postgresql://postgres:${STUB_MDP}@db.${prod_ref}.supabase.co:5432/postgres" > "$sandbox/.env.staging"
lancer --confirmer
r=1; [ "$code" = 2 ] && ! a_appele && no_fuite && r=0
verdict "prod (ref dans l'hote db.<ref>.supabase.co): refus, aucune connexion, rien d'affiche" "$r"

lancer --montrer
r=1; [ "$code" = 2 ] && ! a_appele && r=0
verdict "prod avec --montrer: refus aussi, aucune connexion" "$r"

echo "STAGING_DATABASE_URL=$ok_url" > "$sandbox/.env.staging"
echo "NEXT_PUBLIC_SUPABASE_URL=https://${prod_ref}.supabase.co" >> "$sandbox/.env.staging"
lancer --confirmer
r=1; [ "$code" = 2 ] && ! a_appele && r=0
verdict "NEXT_PUBLIC_SUPABASE_URL de prod dans .env.staging: refus" "$r"

echo "STAGING_DATABASE_URL=$ok_url" > "$sandbox/.env.staging"
echo "DATABASE_URL=$ok_url" > "$sandbox/.env.local"
lancer --confirmer
r=1; [ "$code" = 2 ] && ! a_appele && no_fuite && r=0
verdict "URL identique a .env.local: refus, aucune connexion" "$r"
rm -f "$sandbox/.env.local"

# ------------------------------------- contournements par ecriture de l'adresse
for variante in \
  "postgresql://postgres:${STUB_MDP}@db.NQUFPOBUOZRZWPEIJKXT.supabase.co:5432/postgres" \
  "postgresql://postgres.NQUFPOBUOZRZWPEIJKXT:${STUB_MDP}@${STUB_HOTE}:5432/postgres" \
  "postgresql://postgres:${STUB_MDP}@db.%6equfpobuozrzwpeijkxt.supabase.co:5432/postgres" \
  "postgresql://postgres:${STUB_MDP}@db.%256equfpobuozrzwpeijkxt.supabase.co:5432/postgres" \
  "postgresql:///postgres" \
  "postgresql://postgres@/postgres" \
  "postgresql://postgres:${STUB_MDP}@:5432/postgres" \
  "postgresql://?service=prod" \
  "postgresql://postgres:${STUB_MDP}@${STUB_HOTE}:5432/postgres?host=autre" \
  "postgresql://postgres:${STUB_MDP}@${STUB_HOTE}:5432/postgres?hostaddr=10.0.0.1" ; do
  echo "STAGING_DATABASE_URL=$variante" > "$sandbox/.env.staging"
  lancer --confirmer
  r=1; [ "$code" = 2 ] && printf '%s' "$sortie" | grep -q '^staging: REFUSE' && ! a_appele && no_fuite && r=0
  verdict "contournement refuse sans connexion: ${variante%%${STUB_MDP}*}..." "$r"
done
echo "STAGING_DATABASE_URL=$ok_url" > "$sandbox/.env.staging"

# -------------------------------------------- PG*, mot de passe, hors racine
: > "$sandbox/env.log"
PGHOST=hote-de-prod.example PGSERVICE=prod PGPASSFILE=/tmp/x lancer --confirmer
r=1
[ "$code" = 0 ] && ! grep -q -E '^(PGHOST|PGSERVICE|PGPASSFILE)=' "$sandbox/env.log" && grep -q "^PGPASSWORD=$STUB_MDP" "$sandbox/env.log" && r=0
verdict "variables PGHOST/PGSERVICE/PGPASSFILE heritees neutralisees; mot de passe via PGPASSWORD" "$r"

r=1; ! grep -q "$STUB_MDP" "$PSQL_CALLS" && r=0
verdict "le mot de passe de la base n'est dans AUCUNE ligne de commande de psql" "$r"

( cd "$sandbox/bin" && bash ../scripts/staging/charger-base-staging.sh --montrer > "$sandbox/rel.out" 2>&1 ); code=$?
sortie="$(cat "$sandbox/rel.out")"
r=1; [ "$code" = 0 ] && printf '%s' "$sortie" | grep -q '^staging: MONTRE' && r=0
verdict "lance par chemin relatif depuis un autre dossier: fonctionne" "$r"

# ------------------------------------------------------- temoin positif (vide)
lancer --confirmer
r=1
[ "$code" = 0 ] && printf '%s' "$sortie" | grep -q '^staging: CHARGE' && a_appele \
  && a_applique "schema.sql" && a_applique "migrations/20260103000000_apres.sql" \
  && a_applique "migrations/20260104000000_apres_bis.sql" \
  && ! a_applique "migrations/20260101000000_avant.sql" \
  && ! a_applique "migrations/20260102000000_marqueur.sql" && grep -q -- "-f scripts/staging/buckets-staging.sql" "$PSQL_CALLS" && no_fuite && r=0
verdict "temoin: base de test vide chargee (schema, puis seulement les migrations > marqueur), rien d'affiche" "$r"

r=1
grep -q "schema_migrations" "$PSQL_CALLS" && grep -q "20260101000000" "$PSQL_CALLS" \
  && grep -q "20260104000000" "$PSQL_CALLS" && r=0
verdict "temoin: les versions sont enregistrees dans schema_migrations" "$r"

# ------------------------------------- privileges par defaut et liste blanche
lancer --confirmer
r=1
l_defauts="$(grep -n "alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated" "$PSQL_CALLS" | head -1 | cut -d: -f1 || true)"
l_schema="$(grep -n -- "-f supabase/schema.sql" "$PSQL_CALLS" | head -1 | cut -d: -f1 || true)"
[ "$code" = 0 ] && [ -n "$l_defauts" ] && [ -n "$l_schema" ] && [ "$l_defauts" -lt "$l_schema" ] \
  && grep -q "revoke all on functions from anon, authenticated" "$PSQL_CALLS" \
  && grep -q "revoke all on sequences from anon, authenticated" "$PSQL_CALLS" && r=0
verdict "privileges par defaut de postgres suspendus (tables, sequences, fonctions) AVANT schema.sql" "$r"

STUB_COLONNES="email,full_name,is_active,last_login,last_login_at,login_count,phone" lancer --confirmer
r=1; [ "$code" = 4 ] && printf '%s' "$sortie" | grep -q "^staging: ECHEC - authenticated peut modifier" \
  && ! printf '%s' "$sortie" | grep -q '^staging: CHARGE' && no_fuite && r=0
verdict "admin_users modifiable au-dela des 5 colonnes apres chargement: ECHEC" "$r"

STUB_COLONNES="" lancer --confirmer
r=1; [ "$code" = 4 ] && printf '%s' "$sortie" | grep -q "^staging: ECHEC" && r=0
verdict "controle des colonnes illisible: ECHEC (jamais vert par defaut)" "$r"

STUB_LARGES=70 lancer --confirmer
r=1; [ "$code" = 4 ] && printf '%s' "$sortie" | grep -q "^staging: ECHEC - 70 table(s) de public donnent TRUNCATE" \
  && ! printf '%s' "$sortie" | grep -q '^staging: CHARGE' && no_fuite && r=0
verdict "tables avec TRUNCATE/REFERENCES/TRIGGER/MAINTAIN pour anon ou authenticated apres chargement: ECHEC" "$r"

STUB_LARGES="" lancer --confirmer
r=1; [ "$code" = 4 ] && printf '%s' "$sortie" | grep -q "^staging: ECHEC - (lecture impossible)" && r=0
verdict "controle des droits de table illisible: ECHEC (jamais vert par defaut)" "$r"

STUB_ANON_EXEC=t lancer --confirmer
r=1; [ "$code" = 4 ] && printf '%s' "$sortie" | grep -q "^staging: ECHEC - anon peut executer public.facteurs_plateforme_conformes" \
  && ! printf '%s' "$sortie" | grep -q '^staging: CHARGE' && r=0
verdict "anon peut executer facteurs_plateforme_conformes apres chargement: ECHEC" "$r"

STUB_ANON_EXEC="" lancer --confirmer
r=1; [ "$code" = 4 ] && printf '%s' "$sortie" | grep -q "^staging: ECHEC - anon peut executer" && r=0
verdict "controle de la fonction illisible: ECHEC (jamais vert par defaut)" "$r"

# Garde A-H1: une migration ajoutee SOUS le marqueur serait enregistree sans etre appliquee.
echo "select 1;" > "$sandbox/supabase/migrations/20260101500000_sous_le_marqueur.sql"
lancer --confirmer
r=1; [ "$code" = 2 ] && printf '%s' "$sortie" | grep -q '^staging: REFUSE - instantane incoherent' \
  && ! a_applique "schema.sql" && ! grep -q "insert into supabase_migrations" "$PSQL_CALLS" && r=0
verdict "migration ajoutee sous le marqueur: refus avant tout chargement ni enregistrement" "$r"
rm "$sandbox/supabase/migrations/20260101500000_sous_le_marqueur.sql"

# ----------------------------------------------------------- base non vide
STUB_TENANTS=t lancer --confirmer
r=1; [ "$code" = 2 ] && printf '%s' "$sortie" | grep -q '^staging: REFUSE' && ! a_applique "schema.sql" && r=0
verdict "base non vide sans --reprendre: refus, schema jamais charge" "$r"

STUB_TENANTS=t STUB_DEJA="20260101000000 20260103000000" lancer --confirmer --reprendre
r=1
[ "$code" = 0 ] && ! a_applique "schema.sql" && a_applique "migrations/20260104000000_apres_bis.sql" \
  && ! a_applique "migrations/20260103000000_apres.sql" \
  && ! grep -q "alter default privileges" "$PSQL_CALLS" && r=0
verdict "--reprendre: saute le schema, la suspension des privileges par defaut et les migrations deja enregistrees" "$r"

lancer --confirmer --reprendre
r=1; [ "$code" = 2 ] && printf '%s' "$sortie" | grep -q '^staging: REFUSE' && r=0
verdict "--reprendre sur base vide: refus" "$r"

STUB_TENANTS=t STUB_AUTRES=7 lancer --confirmer --reprendre
r=1; [ "$code" = 2 ] && printf '%s' "$sortie" | grep -q '^staging: REFUSE' && ! grep -q -- "-f " "$PSQL_CALLS" && r=0
verdict "--reprendre sur une base avec des restaurants hors staging-* (= production): refus, rien applique" "$r"

STUB_AUTH=f lancer --confirmer
r=1; [ "$code" = 2 ] && ! a_applique "schema.sql" && r=0
verdict "sans auth.users (pas Supabase): refus" "$r"

# ---------------------------------------------------------------- --montrer
lancer --montrer
r=1
[ "$code" = 0 ] && printf '%s' "$sortie" | grep -q '^staging: MONTRE' \
  && ! grep -q -- "-f " "$PSQL_CALLS" && ! grep -q "insert into" "$PSQL_CALLS" && no_fuite && r=0
verdict "--montrer: rien applique, rien enregistre, rien d'affiche" "$r"

# ------------------------------------------------------------ echec migration
STUB_FAIL_ON="20260104000000" lancer --confirmer
r=1; [ "$code" = 4 ] && printf "%s" "$sortie" | grep -q "^staging: ECHEC" && no_fuite && no_hote_apres_echec && r=0
verdict "migration en echec: ECHEC, erreur nettoyee (ni URL, ni mot de passe, ni hote)" "$r"

# ----------------------------------------------------------- entrees absentes
rm -f "$sandbox/.env.staging"
lancer --confirmer
r=1; [ "$code" = 2 ] && printf '%s' "$sortie" | grep -q '^staging: REFUSE' && ! a_appele && r=0
verdict "sans .env.staging: refus" "$r"

echo "charger-base-staging: $passed/$total passed"
[ "$passed" = "$total" ]
