#!/usr/bin/env bash
#
# Preuve que `veiller.sh` (veille de la sauvegarde) trouve la derniere
# sauvegarde reussie meme quand le filtre `status=success` de l'API GitHub
# l'omet.
#
# LE DEFAUT VERROUILLE ICI, mesure le 19/12/2026: l'API listait les runs
# reussis de sauvegarde.yml SANS celui du 15/12 20:41 (pourtant
# "completed success"). La veille du 16/12 a donc conclu "35 h sans
# sauvegarde" et ouvert une fausse alerte (#656).
#
# `gh` est remplace par une doublure qui reproduit ce comportement du serveur:
# avec `--status success`, le run reussi recent disparait. Rien ne part vers GitHub.
#
# Execution: bash scripts/__tests__/veiller-sauvegarde-filtre.test.sh
# SCRIPT_SOUS_TEST permet de prouver que le test est ROUGE sur l'ancienne version.
set -uo pipefail
RACINE="$(cd "$(dirname "$0")/../.." && pwd)"
SCRIPT="${SCRIPT_SOUS_TEST:-$RACINE/scripts/sauvegarde/veiller.sh}"
BAC="$(mktemp -d)"
trap 'rm -rf "$BAC"' EXIT
mkdir -p "$BAC/copie"
cp "$SCRIPT" "$BAC/copie/veiller.sh"
cp "$RACINE/scripts/sauvegarde/signaler.sh" "$BAC/copie/signaler.sh"
cp "$RACINE/scripts/sauvegarde/lib.sh" "$BAC/copie/lib.sh"

# Le script calcule l'age avec `date -d` (GNU). Sur macOS, gdate le fournit.
if ! date -u -d "2026-01-01T00:00:00Z" +%s > /dev/null 2>&1; then
  if command -v gdate > /dev/null; then
    ln -s "$(command -v gdate)" "$BAC/date"
  else
    echo "veiller-sauvegarde-filtre: SAUTE (ni date GNU ni gdate)"
    exit 0
  fi
fi

iso() { # il y a N heures, au format de l'API
  if [ -e "$BAC/date" ]; then "$BAC/date" -u -d "-$1 hours" +%Y-%m-%dT%H:%M:%SZ
  else date -u -d "-$1 hours" +%Y-%m-%dT%H:%M:%SZ; fi
}

# Runs de main, du plus recent au plus ancien.
cat > "$BAC/runs.json" <<JSON
[
  {"createdAt": "$(iso 1)", "conclusion": "failure"},
  {"createdAt": "$(iso 10)", "conclusion": "success", "omis_par_le_filtre": true},
  {"createdAt": "$(iso 40)", "conclusion": "success"}
]
JSON

# Doublure de gh: `run list` applique --jq aux runs; avec --status success, elle
# retire les runs que le serveur omet. `issue ...` est seulement note.
cat > "$BAC/gh" <<'DOUBLURE'
#!/usr/bin/env bash
if [ "$1" = "run" ]; then
  filtre_serveur=0; expr='.'
  while [ $# -gt 0 ]; do
    case "$1" in
      --status) filtre_serveur=1; shift ;;
      --jq) expr="$2"; shift ;;
    esac
    shift
  done
  if [ "$filtre_serveur" = 1 ]; then
    jq '[.[] | select(.conclusion == "success" and (.omis_par_le_filtre | not))]' "$RUNS" | jq -r "$expr"
  else
    jq -r "$expr" "$RUNS"
  fi
  exit 0
fi
echo "$*" >> "$APPELS_GH"
DOUBLURE
chmod +x "$BAC/gh"

: > "$BAC/appels"
SORTIE="$(PATH="$BAC:$PATH" RUNS="$BAC/runs.json" APPELS_GH="$BAC/appels" GH_TOKEN=faux \
  GITHUB_REPOSITORY=exemple/depot bash "$BAC/copie/veiller.sh" 2>&1)"
CODE=$?

echecs=0
verifier() { # nom; s'appelle juste apres la condition, dont il lit le code
  if [ "$?" -eq 0 ]; then echo "ok - $1"; else echo "ECHEC - $1"; echecs=$((echecs + 1)); fi
}

[ "$CODE" -eq 0 ]
verifier "sauvegarde reussie il y a 10 h: pas d'alerte (code 0)"
grep -q "^veille: OK (10 h)" <<< "$SORTIE"
verifier "age calcule sur le run omis par le filtre du serveur (10 h)"
[ ! -s "$BAC/appels" ]
verifier "aucune issue ouverte"

if [ "$echecs" -gt 0 ]; then echo "veiller-sauvegarde-filtre: $echecs echec(s)"; exit 1; fi
echo "veiller-sauvegarde-filtre: OK"
