#!/usr/bin/env bash
#
# Preuve que `signaler.sh` survit a un refus passager de GitHub.
#
# LE DEFAUT VERROUILLE ICI (19/12/2026): `gh issue list` a recu un 503 de
# GitHub, `set -e` a arrete signaler.sh, et l'alerte de veille-taches n'est
# jamais partie.
#
# `gh` est remplace par une doublure: rien ne part vers GitHub.
#
# Execution: bash scripts/__tests__/signaler-reessai.test.sh
# SCRIPT_SOUS_TEST permet de prouver que le test est ROUGE sur l'ancienne version.
set -uo pipefail
RACINE="$(cd "$(dirname "$0")/../.." && pwd)"
SCRIPT="${SCRIPT_SOUS_TEST:-$RACINE/scripts/sauvegarde/signaler.sh}"
BAC="$(mktemp -d)"
trap 'rm -rf "$BAC"' EXIT

# Doublure de gh: echoue ECHECS_GH fois (503), puis reussit. Note chaque appel.
cat > "$BAC/gh" <<'DOUBLURE'
#!/usr/bin/env bash
n=$(cat "$COMPTEUR" 2>/dev/null || echo 0)
n=$((n + 1)); echo "$n" > "$COMPTEUR"
echo "$*" >> "$APPELS_GH"
if [ "$n" -le "$ECHECS_GH" ]; then
  echo "non-200 OK status code: 503 Service Unavailable" >&2
  exit 1
fi
exit 0
DOUBLURE
chmod +x "$BAC/gh"

echecs=0
verifier() { # nom; s'appelle juste apres la condition, dont il lit le code
  if [ "$?" -eq 0 ]; then echo "ok - $1"; else echo "ECHEC - $1"; echecs=$((echecs + 1)); fi
}

lancer() { # nombre d'echecs de GitHub avant reussite
  : > "$BAC/appels"; rm -f "$BAC/compteur"
  SORTIE="$(PATH="$BAC:$PATH" APPELS_GH="$BAC/appels" COMPTEUR="$BAC/compteur" ECHECS_GH="$1" \
    ALERTE_PAUSE_S=0 GH_TOKEN=faux GITHUB_REPOSITORY=exemple/depot \
    bash "$SCRIPT" "message de test" 2>&1)"
  CODE=$?
}

lancer 2
[ "$CODE" -eq 0 ]
verifier "deux 503 puis reussite: code de sortie 0"
grep -q "issue create" "$BAC/appels"
verifier "deux 503 puis reussite: issue d'alerte ouverte"
grep -q "^alerte: issue ouverte" <<<"$SORTIE"
verifier "deux 503 puis reussite: verdict ecrit"

# Temoin: GitHub en panne durable -> echec franc et cause ecrite.
lancer 99
[ "$CODE" -ne 0 ]
verifier "GitHub en panne durable: code de sortie non nul"
grep -q "GitHub injoignable apres 4 essais" <<<"$SORTIE"
verifier "GitHub en panne durable: cause ecrite"
[ "$(grep -c "issue list" "$BAC/appels")" -eq 4 ]
verifier "GitHub en panne durable: 4 essais, pas plus"

# Temoin: GitHub sain -> un seul appel par etape, aucune pause.
lancer 0
[ "$CODE" -eq 0 ] && [ "$(wc -l < "$BAC/appels")" -eq 2 ]
verifier "GitHub sain: deux appels (recherche puis creation)"

[ "$echecs" -eq 0 ] && echo "signaler-reessai: PASS" || echo "signaler-reessai: FAIL ($echecs)"
[ "$echecs" -eq 0 ]
