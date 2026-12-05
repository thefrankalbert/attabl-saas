#!/usr/bin/env bash
# Copie tout le bucket Storage BUCKET (defaut menu-items) dans out/fichiers.tar,
# avec out/fichiers.sha256 (une empreinte par fichier) et out/fichiers.count.
# Appele par .github/workflows/sauvegarde.yml. Lecture seule sur Supabase.
# Le pg_dump ne couvre pas le Storage: sans ce script, une photo perdue est perdue.
set -euo pipefail

: "${SUPABASE_URL:?SUPABASE_URL absent}"
: "${SUPABASE_SERVICE_ROLE_KEY:?SUPABASE_SERVICE_ROLE_KEY absent}"
BUCKET=${BUCKET:-menu-items}
API="$SUPABASE_URL/storage/v1/object"
AUTH="Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY"

rm -rf out/fichiers && mkdir -p out/fichiers

# Liste un dossier du bucket (pagine par 1000). Un element sans `id` est un
# sous-dossier: on y descend. Ecrit un chemin de fichier par ligne.
lister() {
  local prefix=$1 offset=0 page n
  while :; do
    page=$(curl -sS --fail --retry 3 -H "$AUTH" -H 'Content-Type: application/json' \
      -d "$(jq -cn --arg p "$prefix" --argjson o "$offset" '{prefix:$p,limit:1000,offset:$o}')" "$API/list/$BUCKET")
    n=$(jq 'length' <<<"$page")
    jq -r --arg p "$prefix" '.[] | select(.id != null) | $p + .name' <<<"$page"
    while read -r dossier; do
      [ -n "$dossier" ] && lister "$prefix$dossier/"
    done < <(jq -r '.[] | select(.id == null) | .name' <<<"$page")
    # Page vide = fin (ne suppose pas que l'API accepte vraiment limit=1000).
    [ "$n" -eq 0 ] && break
    offset=$((offset + n))
  done
}

lister "" > out/fichiers.liste
attendu=$(wc -l < out/fichiers.liste | tr -d ' ')

while read -r chemin; do
  [ -z "$chemin" ] && continue
  mkdir -p "out/fichiers/$(dirname "$chemin")"
  encode=$(jq -rn --arg c "$chemin" '$c | split("/") | map(@uri) | join("/")')
  curl -sS --fail --retry 3 -H "$AUTH" -o "out/fichiers/$chemin" "$API/$BUCKET/$encode"
done < out/fichiers.liste

obtenu=$(find out/fichiers -type f | wc -l | tr -d ' ')
if [ "$obtenu" != "$attendu" ]; then
  echo "::error::fichiers: $attendu listes, $obtenu telecharges"
  exit 1
fi

# Le manifeste vit DANS l'archive: elle est chiffree, le depot est public, et
# les chemins (restaurant/fichier) ne doivent pas sortir en clair.
mkdir out/fichiers/.manifeste
(cd out/fichiers && find . -type f -not -path './.manifeste/*' -print0 | sort -z | xargs -0 -r sha256sum) > out/fichiers/.manifeste/sha256
echo "$attendu" > out/fichiers/.manifeste/count
tar -C out/fichiers -cf out/fichiers.tar .
rm -rf out/fichiers out/fichiers.liste
echo "fichiers: OK (bucket $BUCKET copie)"
