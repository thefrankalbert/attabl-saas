#!/usr/bin/env bash
# Les controles du scan DAST doivent refuser tout scan qui n'a pas travaille.
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
echecs=0
verdict() { # nom, code attendu, code obtenu
  if [ "$3" -eq "$2" ]; then echo "ok - $1"; else echo "ECHEC - $1 (code $3)"; cat "$tmp/sortie"; echecs=1; fi
}
cas() { # nom, code attendu, resultats, journal
  printf '%s' "$3" > "$tmp/r"
  printf '%s\n' "$4" > "$tmp/l"
  bash scripts/verifier-scan-dast.sh "$tmp/r" "$tmp/l" localhost:3100 > "$tmp/sortie" 2>&1
  verdict "$1" "$2" $?
}
zap() { # nom, code attendu, releve
  printf '%s' "$3" > "$tmp/z"
  bash scripts/verifier-zap.sh "$tmp/z" > "$tmp/sortie" 2>&1
  verdict "zap: $1" "$2" $?
}
stats() { printf '{"requests":"%s","errors":"%s","total":"14923"}' "$1" "$2"; }

temoin='{"template-id":"phpinfo-files","info":{"severity":"low"},"matched-at":"x"}'
faille='{"template-id":"git-config","info":{"severity":"medium"},"matched-at":"y"}'
info='{"template-id":"tls-version","info":{"severity":"info"},"matched-at":"z"}'
titre=$'\033[1;34mTop Status Codes:\033[0m' # colore, comme dans le vrai journal
codes="
$titre
  404: 9000
  200: 500"
saute='[INF] Skipped localhost:3100 from target list as found unresponsive permanently'
autre='[INF] Skipped localhost:4040 from target list as found unresponsive permanently'
bon="$(stats 14950 44)$codes"

cas "scan complet sans constat" 0 "$temoin" "$bon"
cas "autre port ferme, sans importance" 0 "$temoin" "$autre
$bon"
cas "temoin positif absent" 1 "" "$bon"
cas "trop peu de demandes" 1 "$temoin" "$(stats 90 0)$codes"
cas "copie morte avant la fin" 1 "$temoin" "$(stats 10100 74)$codes"
cas "cible abandonnee" 1 "$temoin" "$saute
$bon"
cas "trop d'erreurs" 1 "$temoin" "$(stats 14950 4000)$codes"
cas "compteurs absents" 1 "$temoin" "rien"
cas "releve des reponses absent" 1 "$temoin" "$(stats 14950 44)"
cas "releve trop partiel" 1 "$temoin" "$(stats 14950 44)

$titre
  200: 5"
cas "refus partout, zero erreur" 1 "$temoin" "$(stats 14950 0)

$titre
  429: 8000
  200: 500"
cas "constat non accepte" 1 "$temoin
$faille" "$bon"

export DAST_TEMOIN=tls-version DAST_SANS_HTTP=1 DAST_MIN_DEMANDES=100
cas "dns-tls: temoin trouve" 0 "$info" '{"requests":"166","errors":"0","total":"166"}'
cas "dns-tls: quelques erreurs reseau" 0 "$info" '{"requests":"156","errors":"10","total":"166"}'
cas "dns-tls: temoin absent" 1 "" '{"requests":"166","errors":"0","total":"166"}'
cas "dns-tls: constat" 1 "$info
$faille" '{"requests":"166","errors":"0","total":"166"}'

zap "vraies pages" 0 '{"200":120,"404":400,"307":6}'
zap "refus partout" 1 '{"200":60,"403":300}'
zap "trop peu de reponses" 1 '{"200":60}'
zap "aucune page" 1 '{"404":500}'
zap "releve vide" 1 '{}'
zap "releve absent" 1 ''
exit "$echecs"
