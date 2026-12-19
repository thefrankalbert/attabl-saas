#!/usr/bin/env bash
#
# Preuve que `veiller-taches.sh` alerte quand la base ne repond pas.
#
# LE DEFAUT VERROUILLE ICI, panne du 17/12/2026 (base injoignable 25 h): psql
# echouait, `set -e` arretait le script AVANT d'ouvrir l'issue d'alerte. La
# veille mourait avec ce qu'elle surveille.
#
# `psql` et `gh` sont remplaces par des doublures: rien ne part vers la base
# ni vers GitHub.
#
# Execution: bash scripts/__tests__/veiller-taches-base-injoignable.test.sh
# SCRIPT_SOUS_TEST permet de prouver que le test est ROUGE sur l'ancienne version.
set -uo pipefail
RACINE="$(cd "$(dirname "$0")/../.." && pwd)"
SCRIPT="${SCRIPT_SOUS_TEST:-$RACINE/scripts/sauvegarde/veiller-taches.sh}"
BAC="$(mktemp -d)"
trap 'rm -rf "$BAC"' EXIT
# signaler.sh est cherche a cote du script sous test.
mkdir -p "$BAC/copie"
cp "$SCRIPT" "$BAC/copie/veiller-taches.sh"
cp "$RACINE/scripts/sauvegarde/signaler.sh" "$BAC/copie/signaler.sh"

# Doublure de gh: note chaque appel, n'ouvre aucune issue.
cat > "$BAC/gh" <<'DOUBLURE'
#!/usr/bin/env bash
echo "$*" >> "$APPELS_GH"
exit 0
DOUBLURE
chmod +x "$BAC/gh"

echecs=0
verifier() { # nom; s'appelle juste apres la condition, dont il lit le code
  if [ "$?" -eq 0 ]; then echo "ok - $1"; else echo "ECHEC - $1"; echecs=$((echecs + 1)); fi
}

lancer() { # comportement de psql: "panne" ou "sain"
  if [ "$1" = "panne" ]; then
    printf '#!/usr/bin/env bash\necho "psql: error: could not translate host name" >&2\nexit 2\n' > "$BAC/psql"
  else
    printf '#!/usr/bin/env bash\ncat > /dev/null\nexit 0\n' > "$BAC/psql"
  fi
  chmod +x "$BAC/psql"
  : > "$BAC/appels"
  SORTIE="$(PATH="$BAC:$PATH" APPELS_GH="$BAC/appels" BACKUP_DB_URL=postgres://faux GH_TOKEN=faux \
    GITHUB_REPOSITORY=exemple/depot bash "$BAC/copie/veiller-taches.sh" 2>&1)"
  CODE=$?
}

lancer panne
[ "$CODE" -eq 1 ]
verifier "base injoignable: code de sortie 1"
grep -q "^veille-taches: ALERTE" <<<"$SORTIE"
verifier "base injoignable: verdict ALERTE"
grep -q "issue create" "$BAC/appels"
verifier "base injoignable: issue d alerte ouverte"
grep -q "ne repond pas" <<<"$SORTIE"
verifier "base injoignable: message explicite"
grep -q "could not translate host name" "$BAC/appels"
verifier "base injoignable: l'issue cite l'erreur de psql"

# Temoin: base joignable, aucune tache en retard -> aucune alerte.
lancer sain
[ "$CODE" -eq 0 ]
verifier "base saine: code de sortie 0"
grep -q "^veille-taches: OK" <<<"$SORTIE"
verifier "base saine: verdict OK"
[ ! -s "$BAC/appels" ]
verifier "base saine: aucun appel a gh"

# Chaque tache de src/lib/cron-jobs.ts est surveillee: le 19/12, la veille n'en
# lisait que 3 sur 5 (reminders et mobile-money sans aucune surveillance).
while read -r tache; do
  grep -q "('$tache'" "$SCRIPT"
  verifier "tache surveillee: $tache"
done < <(sed -n "s/^  '\{0,1\}\([a-z-]*\)'\{0,1\}: '.*',$/\1/p" "$RACINE/src/lib/cron-jobs.ts")

if [ "$echecs" -gt 0 ]; then echo "veiller-taches-base-injoignable: $echecs echec(s)"; exit 1; fi
echo "veiller-taches-base-injoignable: OK"
