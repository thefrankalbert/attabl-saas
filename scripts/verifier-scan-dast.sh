#!/usr/bin/env bash
# Un scan "0 constat" ne vaut que s'il a vraiment travaille. Verifie, dans
# l'ordre: le temoin positif trouve, assez de demandes, peu d'erreurs, puis
# aucun constat hors .nuclei-ignore.
# Usage: verifier-scan-dast.sh nuclei.jsonl nuclei.log
set -uo pipefail
resultats="$1"
journal="$2"
min="${DAST_MIN_DEMANDES:-5000}"
max_erreurs="${DAST_MAX_ERREURS_PCT:-10}"
touch "$resultats"

if ! jq -e 'select(.["template-id"] == "phpinfo-files")' "$resultats" >/dev/null; then
  echo "dast: FAIL temoin positif non trouve (le scan n'a pas travaille)"
  exit 1
fi

stats="$(grep -E '^\{.*"requests"' "$journal" | tail -1)"
demandes="$(jq -r '.requests // empty' <<<"$stats" 2>/dev/null)"
erreurs="$(jq -r '.errors // empty' <<<"$stats" 2>/dev/null)"
if ! [[ "$demandes" =~ ^[0-9]+$ && "$erreurs" =~ ^[0-9]+$ ]]; then
  echo "dast: FAIL compteurs absents du journal"
  exit 1
fi
echo "dast: $demandes demandes, $erreurs erreurs"
if [ "$demandes" -lt "$min" ]; then
  echo "dast: FAIL moins de $min demandes"
  exit 1
fi
if [ $((erreurs * 100)) -gt $((demandes * max_erreurs)) ]; then
  echo "dast: FAIL plus de $max_erreurs % d'erreurs"
  exit 1
fi

ignores="$(grep -v '^#' .nuclei-ignore 2>/dev/null | cut -f1 | sed '/^$/d')"
ouverts="$(jq -r --arg ok "$ignores" \
  '.["template-id"] as $id | select($id != "phpinfo-files" and ($ok | split("\n") | index($id) | not)) | "\(.info.severity) \($id): \(.["matched-at"])"' "$resultats")"
if [ -n "$ouverts" ]; then
  echo "dast: FAIL constats non acceptes"
  echo "$ouverts"
  exit 1
fi
echo "dast: OK"
