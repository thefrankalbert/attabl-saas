#!/usr/bin/env bash
# Sauvegarde complete de la base de production dans out/prod.dump.
# Appele par .github/workflows/sauvegarde.yml. Lecture seule sur la base.
set -euo pipefail

: "${BACKUP_DB_URL:?BACKUP_DB_URL absent}"
: "${PG_IMAGE:?PG_IMAGE absent}"

# La verification TLS se fait avec le certificat racine Supabase versionne.
# Un sslmode dans l'URL l'emporterait sur PGSSLMODE: on le refuse plutot que
# de risquer une connexion non verifiee sans le savoir.
case "$BACKUP_DB_URL" in
  *sslmode=*) echo "::error::BACKUP_DB_URL ne doit pas contenir sslmode (le TLS verifie est impose ici)"; exit 1 ;;
esac

# shellcheck source=scripts/sauvegarde/lib.sh
. "$(dirname "$0")/lib.sh"

mkdir -p out
# Depot PUBLIC: l'erreur brute de pg_dump peut contenir des morceaux du mot de
# passe. Elle reste dans un fichier jamais affiche; le journal ne recoit qu'une
# cause classee (lib.sh).
ERREUR_PG="$(mktemp)"
trap 'rm -f "$ERREUR_PG"' EXIT
if ! docker run --rm --network host \
  -e PGSSLMODE=verify-full \
  -e PGSSLROOTCERT=/certs/supabase-prod-ca-2021.crt \
  -e BACKUP_DB_URL \
  -v "$PWD/supabase/certs:/certs:ro" \
  -v "$PWD/out:/out" \
  --user "$(id -u):$(id -g)" \
  "$PG_IMAGE" \
  sh -c 'pg_dump --format=custom --file=/out/prod.dump "$BACKUP_DB_URL"' 2>"$ERREUR_PG"; then
  echo "::error::sauvegarde impossible : $(cause_erreur_pg "$ERREUR_PG")"
  exit 1
fi

test -s out/prod.dump
echo "sauvegarde: OK ($(du -h out/prod.dump | cut -f1))"
