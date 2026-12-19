#!/usr/bin/env bash
#
# Preuve que les alertes survivent a un refus passager de GitHub.
#
# LE DEFAUT VERROUILLE ICI (19/12/2026): `gh issue list` a recu un 503 de
# GitHub, `set -e` a arrete signaler.sh, et l'alerte de veille-taches n'est
# jamais partie. veiller.sh (veille de la sauvegarde) mourait de meme sur
# `gh run list`, avant meme d'appeler signaler.sh.
#
# `gh` est remplace par une doublure: rien ne part vers GitHub.
#
# Execution: bash scripts/__tests__/signaler-reessai.test.sh
# SCRIPTS_SOUS_TEST (dossier contenant signaler.sh, veiller.sh et lib.sh)
# permet de prouver que le test est ROUGE sur l'ancienne version.
set -uo pipefail
RACINE="$(cd "$(dirname "$0")/../.." && pwd)"
SOURCE="${SCRIPTS_SOUS_TEST:-$RACINE/scripts/sauvegarde}"
BAC="$(mktemp -d)"
trap 'rm -rf "$BAC"' EXIT
mkdir -p "$BAC/copie"
cp "$SOURCE/signaler.sh" "$SOURCE/veiller.sh" "$SOURCE/lib.sh" "$BAC/copie/"

# Doublure de gh. Les appels dont la commande contient ECHEC_SUR (list,
# create, comment, run) echouent en 503 les ECHECS_GH premieres fois, les
# autres reussissent. `issue list` reussi renvoie LISTE_RENVOIE.
cat > "$BAC/gh" <<'DOUBLURE'
#!/usr/bin/env bash
echo "$*" >> "$APPELS_GH"
if [ "$2" = "$ECHEC_SUR" ] || [ "$1" = "$ECHEC_SUR" ]; then
  n=$(cat "$COMPTEUR" 2>/dev/null || echo 0)
  n=$((n + 1)); echo "$n" > "$COMPTEUR"
  if [ "$n" -le "$ECHECS_GH" ]; then
    echo "non-200 OK status code: 503 Service Unavailable" >&2
    exit 1
  fi
fi
[ "$2" = "list" ] && [ -n "$LISTE_RENVOIE" ] && echo "$LISTE_RENVOIE"
exit 0
DOUBLURE
chmod +x "$BAC/gh"

echecs=0
verifier() { # nom; s'appelle juste apres la condition, dont il lit le code
  if [ "$?" -eq 0 ]; then echo "ok - $1"; else echo "ECHEC - $1"; echecs=$((echecs + 1)); fi
}

lancer() { # script echec_sur nombre_echecs liste_renvoie
  : > "$BAC/appels"; rm -f "$BAC/compteur"
  local args=("message de test")
  [ "$1" = veiller.sh ] && args=()
  SORTIE="$(PATH="$BAC:$PATH" APPELS_GH="$BAC/appels" COMPTEUR="$BAC/compteur" \
    ECHEC_SUR="$2" ECHECS_GH="$3" LISTE_RENVOIE="$4" ALERTE_PAUSE_S=0 \
    GH_TOKEN=faux GITHUB_REPOSITORY=exemple/depot \
    bash "$BAC/copie/$1" ${args[@]+"${args[@]}"} 2>&1)"
  CODE=$?
}
compte() { grep -c "$1" "$BAC/appels"; }

lancer signaler.sh list 2 ""
[ "$CODE" -eq 0 ] && [ "$(compte "issue create")" -eq 1 ]
verifier "recherche: deux 503 puis reussite, issue ouverte"
grep -q "^alerte: issue ouverte" <<<"$SORTIE"
verifier "recherche: deux 503 puis reussite, verdict ecrit"

lancer signaler.sh create 2 ""
[ "$CODE" -eq 0 ] && [ "$(compte "issue create")" -eq 3 ]
verifier "creation: deux 503 puis reussite, issue ouverte au 3e essai"

lancer signaler.sh comment 2 "42"
[ "$CODE" -eq 0 ] && [ "$(compte "issue comment 42")" -eq 3 ] && [ "$(compte "issue create")" -eq 0 ]
verifier "commentaire: deux 503 puis reussite, commentaire sur l'issue 42 au 3e essai"

# Temoin: GitHub en panne durable -> echec franc et cause ecrite.
lancer signaler.sh list 99 ""
[ "$CODE" -ne 0 ] && [ "$(compte "issue list")" -eq 4 ]
verifier "panne durable: code non nul apres 4 essais, pas plus"
grep -q "GitHub injoignable apres 4 essais" <<<"$SORTIE"
verifier "panne durable: cause ecrite"

# Temoin: GitHub sain -> un seul appel par etape.
lancer signaler.sh aucun 0 ""
[ "$CODE" -eq 0 ] && [ "$(wc -l < "$BAC/appels")" -eq 2 ]
verifier "GitHub sain: deux appels (recherche puis creation)"

# veiller.sh: `gh run list` en 503 deux fois, puis aucune sauvegarde reussie
# -> la veille doit quand meme alerter (aucun `date -d` sur ce chemin).
lancer veiller.sh run 2 ""
[ "$CODE" -eq 1 ] && [ "$(compte "run list")" -eq 3 ] && [ "$(compte "issue create")" -eq 1 ]
verifier "veille sauvegarde: deux 503 sur run list, alerte quand meme ouverte"
grep -q "^veille: ALERTE" <<<"$SORTIE"
verifier "veille sauvegarde: verdict ALERTE"

[ "$echecs" -eq 0 ] && echo "signaler-reessai: PASS" || echo "signaler-reessai: FAIL ($echecs)"
[ "$echecs" -eq 0 ]
