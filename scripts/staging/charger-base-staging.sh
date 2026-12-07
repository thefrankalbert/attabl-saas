#!/usr/bin/env bash
#
# Charge la base de TEST des previews Vercel (projet Supabase separe de la prod).
#
# Ce que fait ce script, dans l'ordre, sur une base VIDE:
#   0. suspend les privileges par defaut de postgres pour anon et authenticated
#      dans public (schema.sql remet ceux de la production a la fin);
#   1. charge supabase/schema.sql (l'instantane de la production);
#   2. applique, dans l'ordre, chaque migration de supabase/migrations dont le
#      numero est STRICTEMENT superieur au marqueur SCHEMA_SNAPSHOT_MIGRATION
#      lu en tete de schema.sql, chacune dans sa transaction
#      (psql -X -q -1 -v ON_ERROR_STOP=1);
#   3. enregistre les migrations dans supabase_migrations.schema_migrations
#      (celles de l'instantane comprises, pour que `supabase migration list`
#      ne les voie pas "en attente");
#   4. verifie que authenticated ne modifie que les 5 colonnes de la liste
#      blanche d'admin_users, et qu'aucune table de public ne donne TRUNCATE,
#      REFERENCES, TRIGGER ni MAINTAIN a anon ou authenticated (sinon ECHEC).
#
# Il lit STAGING_DATABASE_URL dans `.env.staging` (fichier local, jamais
# versionne). Le fichier n'est PAS source: on extrait la seule ligne utile, comme
# scripts/appliquer-migrations-ciblees.sh. L'URL n'est JAMAIS affichee.
#
# GARDE-FOUS (dans cet ordre, avant toute connexion a une base):
#   - refus si l'URL contient la reference du projet de PRODUCTION;
#   - refus si l'URL est identique a une URL de .env.local;
#   - refus si la base n'est pas vide (public.tenants existe), sauf --reprendre;
#   - refus si la base n'a pas auth.users (ce n'est pas un projet Supabase).
# Sur un projet Supabase neuf, auth.users, realtime.messages et storage.objects
# existent deja: les annexes de schema.sql (declencheurs auth.users, politique
# realtime, politiques de stockage) s'appliquent donc telles quelles.
#
# Usage:
#   bash scripts/staging/charger-base-staging.sh --montrer              (n'applique rien)
#   bash scripts/staging/charger-base-staging.sh --confirmer
#   bash scripts/staging/charger-base-staging.sh --confirmer --reprendre (apres un echec
#        en cours de migrations: saute le schema et les migrations deja enregistrees)
#
# Sortie grep-friendly: ^staging: (CHARGE|ECHEC|REFUSE|MONTRE).*
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" 2>/dev/null && pwd)" || { echo "staging: REFUSE - dossier du script introuvable."; exit 2; }
cd "$SCRIPT_DIR/../.." || { echo "staging: REFUSE - racine du depot introuvable."; exit 2; }

# Garde-fou anti-production et lecture de .env.staging: partages avec le seed.
# shellcheck source=scripts/staging/lib-garde.sh
[ -f "$SCRIPT_DIR/lib-garde.sh" ] || { echo "staging: REFUSE - lib-garde.sh introuvable a cote du script (lancer depuis un clone complet du depot)."; exit 2; }
source "$SCRIPT_DIR/lib-garde.sh"

USAGE="Usage: bash scripts/staging/charger-base-staging.sh --montrer|--confirmer [--reprendre]"
MODE=""
REPRENDRE=0
for arg in "$@"; do
  case "$arg" in
    --montrer) MODE="montrer" ;;
    --confirmer) MODE="appliquer" ;;
    --reprendre) REPRENDRE=1 ;;
    *) echo "$USAGE" >&2; exit 2 ;;
  esac
done
[ -n "$MODE" ] || { echo "$USAGE" >&2; exit 2; }

refuse() { echo "staging: REFUSE - $1"; exit 2; }

[ -f .env.staging ] || refuse ".env.staging introuvable (copier .env.staging.example, remplir STAGING_DATABASE_URL)"
URL="$(extract_env .env.staging STAGING_DATABASE_URL)"
[ -n "$URL" ] || refuse "STAGING_DATABASE_URL absente ou vide dans .env.staging"
case "$URL" in
  postgres://*|postgresql://*) ;;
  *) refuse "STAGING_DATABASE_URL n'est pas une URL postgresql://" ;;
esac

# --- Garde-fou anti-production (AVANT toute connexion) -----------------------
garde_anti_production "$URL" "$(extract_env .env.staging NEXT_PUBLIC_SUPABASE_URL)"

command -v psql >/dev/null 2>&1 || refuse "psql introuvable"
# Supprime les PG* herites et retire le mot de passe de la ligne de commande de psql.
preparer_cible "$URL"

# Masque fail-closed: si l'hote extrait n'est pas un nom plausible, on n'affiche
# rien plutot que de risquer d'imprimer l'URL complete (mot de passe compris).
HOTE="$(printf '%s' "$URL" | sed -E 's#.*@([^:/?]+).*#\1#')"
MOTDEPASSE="$(printf '%s' "$URL" | sed -nE 's#^[a-z]+://[^:]+:([^@]*)@.*#\1#p')"
case "$HOTE" in
  *@*|*:*|*/*|"$URL"|"") HOTE_AFFICHE="(hote masque)"; HOTE="" ;;
  *) HOTE_AFFICHE="$HOTE" ;;
esac

# Retire de n'importe quel texte l'URL, le mot de passe et l'hote.
nettoyer() {
  local t
  t="$(cat)"
  t="${t//"$URL"/(url)}"
  t="${t//"$PG_URL"/(url)}"
  if [ -n "$MOTDEPASSE" ]; then t="${t//"$MOTDEPASSE"/(secret)}"; fi
  if [ -n "$HOTE" ]; then t="${t//"$HOTE"/(hote)}"; fi
  printf '%s\n' "$t"
}

LOGDIR="$(mktemp -d)"
trap 'rm -rf "$LOGDIR"' EXIT
sql() { psql_cible -X -A -t -q -c "$1" 2>"$LOGDIR/sql.err"; }

if ! sql "select 1;" >/dev/null; then
  echo "staging: ECHEC - connexion impossible. Message (hote et secret masques):"
  tail -3 "$LOGDIR/sql.err" | nettoyer | sed 's/^/  /'
  exit 3
fi

AUTH="$(sql "select to_regclass('auth.users') is not null;")"
[ "$AUTH" = "t" ] || refuse "auth.users absent: ce n'est pas un projet Supabase."
TENANTS="$(sql "select to_regclass('public.tenants') is not null;")"
if [ "$TENANTS" = "t" ] && [ "$REPRENDRE" -eq 0 ]; then
  refuse "la base n'est pas vide (public.tenants existe). Vider le projet de test, ou --reprendre pour continuer un chargement interrompu."
fi
if [ "$TENANTS" != "t" ] && [ "$REPRENDRE" -eq 1 ]; then
  refuse "--reprendre exige une base deja chargee (public.tenants absent)."
fi
# --reprendre ecrit sur une base NON vide: temoin ultime que c'est bien la base de test.
if [ "$TENANTS" = "t" ]; then refuser_si_tenant_hors_staging; fi

[ -s supabase/schema.sql ] || refuse "supabase/schema.sql introuvable"
SNAPSHOT="$(sed -n 's/^-- SCHEMA_SNAPSHOT_MIGRATION=\([0-9]*\).*/\1/p' supabase/schema.sql | head -1)"
[ -n "$SNAPSHOT" ] || refuse "marqueur SCHEMA_SNAPSHOT_MIGRATION absent de supabase/schema.sql"
# Une migration ajoutee SOUS le marqueur serait enregistree dans schema_migrations
# sans etre appliquee: la base de test mentirait (constat A-H1). Un simple retard
# (code 1) n'empeche pas le chargement: les migrations posterieures sont appliquees.
[ -f scripts/verifier-instantane.sh ] || refuse "scripts/verifier-instantane.sh introuvable (lancer depuis un clone complet du depot)"
FRAICHEUR="$(bash scripts/verifier-instantane.sh 2>&1)"
[ "$?" -le 1 ] || refuse "instantane incoherent: $FRAICHEUR"

# Migrations: celles de l'instantane (a enregistrer seulement) et les suivantes (a appliquer).
COUVERTES=()
A_APPLIQUER=()
for f in supabase/migrations/*.sql; do
  [ -e "$f" ] || continue
  base="$(basename "$f")"
  case "$base" in
    [0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]_*.sql) ;;
    *) continue ;;
  esac
  v="${base%%_*}"
  # Comparaison ARITHMETIQUE (10# evite la lecture en octal), comme scripts/run-pgtap.sh.
  if [ "$((10#$v))" -gt "$((10#$SNAPSHOT))" ]; then A_APPLIQUER+=("$f"); else COUVERTES+=("$f"); fi
done

if [ "$REPRENDRE" -eq 1 ]; then
  DEJA="$(sql "select version from supabase_migrations.schema_migrations;" || true)"
  RESTE=()
  for f in ${A_APPLIQUER[@]+"${A_APPLIQUER[@]}"}; do
    v="$(basename "$f" | cut -d_ -f1)"
    printf '%s\n' "$DEJA" | grep -qx "$v" || RESTE+=("$f")
  done
  A_APPLIQUER=(${RESTE[@]+"${RESTE[@]}"})
fi

echo "Base: $HOTE_AFFICHE"
echo "Instantane jusqu'a $SNAPSHOT; migrations a appliquer ensuite: ${#A_APPLIQUER[@]}"
if [ "$MODE" = "montrer" ]; then
  for f in ${A_APPLIQUER[@]+"${A_APPLIQUER[@]}"}; do echo "  - $(basename "$f")"; done
  if [ "$REPRENDRE" -eq 1 ]; then QUOI="schema saute, "; else QUOI="schema + "; fi
  echo "staging: MONTRE - rien applique (${QUOI}${#A_APPLIQUER[@]} migration(s) seraient appliquees)"
  exit 0
fi

enregistrer() { # fichier
  local base v nom
  base="$(basename "$1")"; v="${base%%_*}"; nom="${base#*_}"; nom="${nom%.sql}"
  sql "insert into supabase_migrations.schema_migrations (version, name) values ('$v', '${nom//\'/}') on conflict (version) do nothing;" >/dev/null
}

if ! sql "create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);" >/dev/null; then
  echo "staging: ECHEC - impossible de preparer supabase_migrations:"
  tail -3 "$LOGDIR/sql.err" | nettoyer | sed 's/^/  /'
  exit 4
fi

if [ "$REPRENDRE" -eq 0 ]; then
  # Privileges par defaut suspendus AVANT le chargement. Un projet Supabase neuf
  # donne ALL a anon et authenticated sur toute table, sequence et fonction que
  # postgres cree dans public. pg_dump n'ecrit que les GRANT de la production,
  # jamais le retrait de ces droits par defaut : sans cette suspension, chaque
  # objet de schema.sql recevrait ALL (UPDATE de toute la ligne admin_users,
  # TRUNCATE, fonctions fermees a anon rouvertes). La fin de schema.sql remet
  # les privileges par defaut de la production, que les migrations suivantes
  # utilisent ensuite comme en production.
  if ! sql "alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated;" >/dev/null; then
    echo "staging: ECHEC - impossible de suspendre les privileges par defaut de postgres (hote masque):"
    tail -3 "$LOGDIR/sql.err" | nettoyer | sed 's/^/  /'
    exit 4
  fi
  echo "[1/2] chargement de supabase/schema.sql"
  # Pas d'ON_ERROR_STOP: `CREATE SCHEMA "public"` echoue toujours (le schema existe
  # deja), c'est la seule erreur attendue. On compte les autres.
  psql_cible -X -q -f supabase/schema.sql >/dev/null 2>"$LOGDIR/schema.err"
  INATTENDUES="$(grep 'ERROR' "$LOGDIR/schema.err" | grep -v 'schema "public" already exists' || true)"
  if [ -n "$INATTENDUES" ]; then
    N="$(printf '%s\n' "$INATTENDUES" | wc -l | tr -d ' ')"
    echo "staging: ECHEC - $N erreur(s) inattendue(s) au chargement du schema (premieres, hote masque):"
    printf '%s\n' "$INATTENDUES" | head -8 | nettoyer | sed 's/^/  /'
    echo "  La base est partiellement chargee: la vider (voir docs/staging-previews.md) avant de relancer."
    exit 4
  fi
  for f in ${COUVERTES[@]+"${COUVERTES[@]}"}; do enregistrer "$f"; done
else
  echo "[1/2] schema deja charge (--reprendre)"
fi

echo "[2/2] migrations posterieures a l'instantane"
APPLIQUEES=0
for f in ${A_APPLIQUER[@]+"${A_APPLIQUER[@]}"}; do
  if ! psql_cible -X -q -1 -v ON_ERROR_STOP=1 -f "$f" >/dev/null 2>"$LOGDIR/migration.err"; then
    echo "staging: ECHEC - migration $(basename "$f") (annulee, la base est inchangee pour celle-ci). Message (hote masque):"
    tail -5 "$LOGDIR/migration.err" | nettoyer | sed 's/^/  /'
    echo "  Corriger puis relancer avec --reprendre."
    exit 4
  fi
  enregistrer "$f"
  APPLIQUEES=$((APPLIQUEES + 1))
done

# Controle des droits apres chargement: authenticated ne modifie que les 5
# colonnes de la liste blanche d'admin_users. Un ecart signale des privileges
# par defaut non suspendus (voir plus haut): la base est plus ouverte que la prod.
COLONNES_ATTENDUES="full_name,last_login,last_login_at,login_count,phone"
COLONNES="$(sql "select string_agg(a.attname::text, ',' order by a.attname) from pg_attribute a where a.attrelid = 'public.admin_users'::regclass and a.attnum > 0 and not a.attisdropped and has_column_privilege('authenticated', a.attrelid, a.attnum, 'UPDATE');" || true)"
if [ "$COLONNES" != "$COLONNES_ATTENDUES" ]; then
  echo "staging: ECHEC - authenticated peut modifier d'autres colonnes d'admin_users que la liste blanche ($COLONNES_ATTENDUES). Lu: ${COLONNES:-(rien)}."
  echo "  Les privileges par defaut n'ont pas ete suspendus avant schema.sql: vider la base (voir docs/staging-previews.md) et relancer."
  exit 4
fi
# Meme controle, deuxieme consequence mesuree: aucun droit TRUNCATE, REFERENCES,
# TRIGGER ni MAINTAIN pour anon ou authenticated sur une table de public.
LARGES="$(sql "select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f') and (has_table_privilege('anon', c.oid, 'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') or has_table_privilege('authenticated', c.oid, 'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN'));" || true)"
if [ "$LARGES" != "0" ]; then
  echo "staging: ECHEC - ${LARGES:-(lecture impossible)} table(s) de public donnent TRUNCATE, REFERENCES, TRIGGER ou MAINTAIN a anon ou authenticated (0 attendu)."
  echo "  Les privileges par defaut n'ont pas ete suspendus avant schema.sql: vider la base (voir docs/staging-previews.md) et relancer."
  exit 4
fi
# Troisieme consequence mesuree: une fonction fermee a anon en production
# (privileges par defaut de l'image) serait rouverte.
ANON_EXEC="$(sql "select has_function_privilege('anon', 'public.facteurs_plateforme_conformes()', 'EXECUTE');" || true)"
if [ "$ANON_EXEC" != "f" ]; then
  echo "staging: ECHEC - anon peut executer public.facteurs_plateforme_conformes() ou la lecture a echoue (lu: ${ANON_EXEC:-(rien)}, f attendu)."
  echo "  Les privileges par defaut n'ont pas ete suspendus avant schema.sql: vider la base (voir docs/staging-previews.md) et relancer."
  exit 4
fi

# Espaces de fichiers: absents d'un projet neuf, indispensables aux envois de photos.
if ! psql_cible -X -q -1 -v ON_ERROR_STOP=1 -f scripts/staging/buckets-staging.sql >/dev/null 2>"$LOGDIR/buckets.err"; then
  echo "staging: ECHEC - creation des espaces de fichiers. Message (hote masque):"
  tail -5 "$LOGDIR/buckets.err" | nettoyer | sed 's/^/  /'
  exit 4
fi

echo "staging: CHARGE - schema + $APPLIQUEES migration(s) apres l'instantane $SNAPSHOT sur $HOTE_AFFICHE"
