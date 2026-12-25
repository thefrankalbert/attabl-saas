#!/usr/bin/env bash
# Un scan "0 constat" ne vaut que s'il a vraiment travaille. Verifie, dans
# l'ordre: le temoin positif trouve, assez de demandes, scan mene au bout, peu
# d'erreurs, peu de refus (403, 429, 5xx), puis aucun constat hors .nuclei-ignore.
# Usage: verifier-scan-dast.sh nuclei.jsonl nuclei.log cible
#   DAST_TEMOIN      modele qui doit sortir (phpinfo-files par defaut)
#   DAST_SANS_HTTP=1 scan DNS et TLS: pas de releve des reponses HTTP
set -uo pipefail
resultats="$1"
journal="$2"
cible="$3"
temoin="${DAST_TEMOIN:-phpinfo-files}"
min="${DAST_MIN_DEMANDES:-10000}"
max_erreurs="${DAST_MAX_ERREURS_PCT:-10}"
max_refus="${DAST_MAX_REFUS_PCT:-20}"
echec() {
  echo "dast: FAIL $1"
  exit 1
}
touch "$resultats"

jq -e --arg t "$temoin" 'select(.["template-id"] == $t)' "$resultats" >/dev/null ||
  echec "temoin positif $temoin non trouve (le scan n'a pas travaille)"

stats="$(grep -E '^\{.*"requests"' "$journal" | tail -1)"
read -r demandes total erreurs < <(jq -r '[.requests, .total, .errors] | @tsv' <<<"$stats" 2>/dev/null)
[[ "${demandes:-}" =~ ^[0-9]+$ && "${total:-}" =~ ^[1-9][0-9]*$ && "${erreurs:-}" =~ ^[0-9]+$ ]] ||
  echec "compteurs absents du journal"
echo "dast: $demandes demandes sur $total prevues, $erreurs erreurs"
[ "$demandes" -ge "$min" ] || echec "moins de $min demandes"
# Une cible qui meurt en route est abandonnee sans compter ni demande ni erreur.
[ $(((demandes + erreurs) * 100)) -ge $((total * 95)) ] || echec "scan interrompu avant 95 % des demandes prevues"
! grep -qF "Skipped $cible from target list" "$journal" || echec "cible abandonnee en cours de scan"
[ $((erreurs * 100)) -le $((demandes * max_erreurs)) ] || echec "plus de $max_erreurs % d'erreurs"

if [ -z "${DAST_SANS_HTTP:-}" ]; then
  # Releve de -http-stats: "Top Status Codes:" puis "  200: 1234" (six
  # premiers). Le titre reste colore malgre -no-color.
  read -r reponses refus < <(awk '
    /Top Status Codes:/ { bloc = 1; next }
    bloc && /^  [0-9]+: [0-9]+$/ { sub(":", "", $1); t += $2; if ($1 == 403 || $1 == 429 || $1 >= 500) r += $2; next }
    { bloc = 0 }
    END { print t + 0, r + 0 }' "$journal")
  echo "dast: $refus refus sur $reponses reponses relevees"
  # Sous la moitie, les refus peuvent se cacher dans les codes non affiches.
  [ $((reponses * 2)) -ge "$demandes" ] || echec "releve des reponses HTTP absent ou trop partiel"
  [ $((refus * 100)) -le $((reponses * max_refus)) ] || echec "plus de $max_refus % de refus (403, 429, 5xx)"
fi

ignores="$(grep -v '^#' .nuclei-ignore 2>/dev/null | cut -f1 | sed '/^$/d')"
ouverts="$(jq -r --arg ok "$ignores" --arg t "$temoin" \
  '.["template-id"] as $id | select(.info.severity != "info" and $id != $t and ($ok | split("\n") | index($id) | not)) | "\(.info.severity) \($id): \(.["matched-at"])"' "$resultats")"
if [ -n "$ouverts" ]; then
  echo "$ouverts"
  echec "constats non acceptes"
fi
echo "dast: OK"
