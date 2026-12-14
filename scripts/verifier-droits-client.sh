#!/usr/bin/env bash
#
# Garde CI : chaque `.rpc('nom')` de src/ vise une fonction de `public` que
# `authenticated` ou `anon` peut executer, et chaque `.from('table')` de src/
# vise une table ou vue que l'un des deux peut lire ou ecrire.
#
# POURQUOI. Depuis 20261214120000 (audit L1-B2), une table ou une fonction
# NOUVELLE de `public` n'est plus ouverte par defaut. Une migration qui oublie
# son GRANT casse l'appel en production ("permission denied") sans qu'aucun
# test unitaire ne le voie : ils remplacent la base. Ce script le voit.
#
# Les appels faits UNIQUEMENT avec la cle de service (createAdminClient) n'ont
# besoin d'aucun droit pour anon ou authenticated : leurs noms sont listes,
# avec la raison, dans scripts/droits-client-service-role.txt. Un nom de cette
# liste qui n'existe plus dans src/ est une erreur (liste qui ment).
#
# Usage : scripts/verifier-droits-client.sh --db-url URL [--temoin]
#   --temoin : ajoute un appel inventaire ('rpc_temoin_inexistante') et verifie
#              que le script ECHOUE (temoin negatif de la garde elle-meme).
#
# Sortie grep-friendly, derniere ligne : ^droits-client: OK|FAIL (N)|TEMOIN OK|TEMOIN FAIL
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

DB_URL=""
TEMOIN=0
while [ $# -gt 0 ]; do
  case "$1" in
    --db-url) DB_URL="${2:-}"; shift 2 ;;
    --temoin) TEMOIN=1; shift ;;
    *) echo "Usage: $0 --db-url URL [--temoin]" >&2; exit 2 ;;
  esac
done
[ -n "$DB_URL" ] || { echo "droits-client: FAIL (URL de base absente)"; exit 2; }

SOURCES="$(find src \( -name '*.ts' -o -name '*.tsx' \) -not -path '*/__tests__/*' -not -name '*.test.*')"
# `rpcOrThrow('nom')` : enveloppe de useAdvancedReports qui appelle .rpc(nom).
RPCS="$(printf '%s\n' "$SOURCES" | xargs perl -0777 -ne \
  'print "$1\n" while /(?:\.rpc|rpcOrThrow)\(\s*[\x27"]([a-z_0-9]+)[\x27"]/g' | sort -u)"
TABLES="$(printf '%s\n' "$SOURCES" | xargs perl -0777 -ne \
  'print "$1\n" while /\.from\(\s*[\x27"]([a-z_0-9]+)[\x27"]/g' | sort -u)"
[ "$TEMOIN" = 1 ] && RPCS="$(printf '%s\nrpc_temoin_inexistante\n' "$RPCS")"

LISTE="scripts/droits-client-service-role.txt"
SERVICE="$(grep -vE '^\s*(#|$)' "$LISTE" | awk '{print $1}' | sort -u)"

ERREURS=0
for nom in $SERVICE; do
  if ! printf '%s\n%s\n' "$RPCS" "$TABLES" | grep -qx "$nom"; then
    echo "  liste service_role : '$nom' n'est plus appele dans src/ (retirer la ligne)"
    ERREURS=$((ERREURS + 1))
  fi
done

a_verifier() { printf '%s\n' "$1" | grep -vxF -f <(printf '%s\n' "$SERVICE" | sed '/^$/d'); }
RPCS_A="$(a_verifier "$RPCS")"
TABLES_A="$(a_verifier "$TABLES")"

sql_liste() { printf '%s\n' "$1" | sed '/^$/d' | sed "s/.*/'&'/" | paste -sd, -; }

# Fonction : absente de public, ou aucune surcharge executable par anon ou
# authenticated. Table : seuls les noms qui EXISTENT dans public sont juges
# (`.from()` sert aussi aux espaces de fichiers : storage.from('logos')).
RESULTAT="$(psql "$DB_URL" -X -A -t -v ON_ERROR_STOP=1 <<SQL
select 'rpc sans droit client : ' || n
  from unnest(array[$(sql_liste "$RPCS_A")]::text[]) n
 where not exists (
   select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and p.proname = n
      and (has_function_privilege('authenticated', p.oid, 'EXECUTE')
           or has_function_privilege('anon', p.oid, 'EXECUTE')));
select 'table sans droit client : ' || n
  from unnest(array[$(sql_liste "$TABLES_A")]::text[]) n
 where to_regclass('public.' || quote_ident(n)) is not null
   and not exists (
     select 1 from unnest(array['authenticated', 'anon']) r
      -- Droits par colonnes compris (ex. subscription_mm_payments : SELECT sur
      -- une liste de colonnes seulement).
      where has_any_column_privilege(r, ('public.' || quote_ident(n))::regclass, 'SELECT, INSERT, UPDATE')
         or has_table_privilege(r, ('public.' || quote_ident(n))::regclass, 'DELETE'));
SQL
)" || { echo "droits-client: FAIL (requete)"; exit 1; }

if [ -n "$RESULTAT" ]; then
  printf '%s\n' "$RESULTAT" | sed 's/^/  /'
  ERREURS=$((ERREURS + $(printf '%s\n' "$RESULTAT" | wc -l)))
fi

if [ "$TEMOIN" = 1 ]; then
  if printf '%s\n' "$RESULTAT" | grep -q "rpc_temoin_inexistante"; then
    echo "droits-client: TEMOIN OK"; exit 0
  fi
  echo "droits-client: TEMOIN FAIL (l'appel inventaire n'a pas ete detecte)"; exit 1
fi

if [ "$ERREURS" -gt 0 ]; then
  echo "droits-client: FAIL ($ERREURS)"; exit 1
fi
echo "droits-client: OK ($(printf '%s\n' "$RPCS_A" | sed '/^$/d' | wc -l | tr -d ' ') rpc, $(printf '%s\n' "$TABLES_A" | sed '/^$/d' | wc -l | tr -d ' ') noms de table)"
