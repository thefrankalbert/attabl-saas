#!/usr/bin/env bash
# Le controle du scan DAST doit refuser tout scan qui n'a pas travaille.
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
temoin='{"template-id":"phpinfo-files","info":{"severity":"low"},"matched-at":"x"}'
faille='{"template-id":"git-config","info":{"severity":"medium"},"matched-at":"y"}'
compteurs='{"requests":"14950","errors":"10"}'
titre=$'\033[1;34mTop Status Codes:\033[0m' # colore, comme dans le vrai journal
codes="
$titre
  404: 8000
  200: 500"
bon="$compteurs$codes"
echecs=0
cas() { # nom, code attendu, resultats, journal
  printf '%s' "$3" > "$tmp/r"
  printf '%s\n' "$4" > "$tmp/l"
  bash scripts/verifier-scan-dast.sh "$tmp/r" "$tmp/l" > "$tmp/sortie" 2>&1
  local code=$?
  if [ "$code" -eq "$2" ]; then echo "ok - $1"; else echo "ECHEC - $1 (code $code)"; cat "$tmp/sortie"; echecs=1; fi
}
cas "scan complet sans constat" 0 "$temoin" "$bon"
cas "temoin positif absent" 1 "" "$bon"
cas "trop peu de demandes" 1 "$temoin" "{\"requests\":\"90\",\"errors\":\"0\"}$codes"
cas "trop d'erreurs" 1 "$temoin" "{\"requests\":\"14950\",\"errors\":\"4000\"}$codes"
cas "compteurs absents" 1 "$temoin" "rien"
cas "releve des reponses absent" 1 "$temoin" "$compteurs"
cas "refus partout, zero erreur" 1 "$temoin" "$compteurs

$titre
  429: 8000
  200: 500"
cas "constat non accepte" 1 "$temoin
$faille" "$bon"
exit "$echecs"
