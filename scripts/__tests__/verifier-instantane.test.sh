#!/usr/bin/env bash
# Verrouille scripts/verifier-instantane.sh : compte des migrations posterieures
# au marqueur de supabase/schema.sql, seuil, codes de sortie. Le premier cas joue
# le script sur le VRAI depot, sans exiger OK : un retard doit rester un
# avertissement en pull request (pgtap.yml), pas un echec de cette porte.
# Sortie: ^verifier-instantane-test: N/N passed
set -euo pipefail
cd "$(dirname "$0")/../.."

bac="$(mktemp -d)"
trap 'rm -rf "$bac"' EXIT

passed=0
total=0
cas() { # nom code_attendu motif_sortie args...
  local nom="$1" attendu="$2" motif="$3"
  shift 3
  total=$((total + 1))
  set +e
  bash scripts/verifier-instantane.sh "$@" > "$bac/sortie.log" 2>&1
  local obtenu=$?
  set -e
  if [ "$obtenu" = "$attendu" ] && grep -qE "$motif" "$bac/sortie.log"; then
    passed=$((passed + 1))
    echo "ok - $nom"
  else
    echo "FAIL - $nom (code $obtenu, attendu $attendu, motif $motif)"
    sed 's/^/    /' "$bac/sortie.log"
  fi
}

# Depot reel : le script s'execute et respecte le contrat de sortie.
total=$((total + 1))
set +e
bash scripts/verifier-instantane.sh > "$bac/reel.log" 2>&1
code_reel=$?
set -e
if { [ "$code_reel" = 0 ] || [ "$code_reel" = 1 ]; } \
  && grep -qE '^instantane: (OK|EN-RETARD) [0-9]+ migration\(s\)' "$bac/reel.log"; then
  passed=$((passed + 1)); echo "ok - depot reel: contrat de sortie respecte ($(cat "$bac/reel.log"))"
else
  echo "FAIL - depot reel (code $code_reel)"; sed 's/^/    /' "$bac/reel.log"
fi

# Bac a sable : marqueur 20990101000000.
mkdir -p "$bac/m"
printf -- '-- en-tete\n-- SCHEMA_SNAPSHOT_MIGRATION=20990101000000\nselect 1;\n' > "$bac/schema.sql"
touch "$bac/m/20981231000000_avant.sql" "$bac/m/20990101000000_marqueur.sql" "$bac/m/README.md"
cas 'aucune migration apres le marqueur (avant et egale ignorees): OK 0' 0 '^instantane: OK 0 migration' "$bac/schema.sql" "$bac/m"

for i in 1 2 3 4 5 6 7 8; do touch "$bac/m/2099010200000${i}_apres.sql"; done
cas 'exactement 8 apres le marqueur: OK (le seuil est "au-dela de 8")' 0 '^instantane: OK 8 migration' "$bac/schema.sql" "$bac/m"

touch "$bac/m/20990103000000_neuvieme.sql"
cas '9 apres le marqueur: EN-RETARD 9, code 1' 1 '^instantane: EN-RETARD 9 migration' "$bac/schema.sql" "$bac/m"

touch "$bac/m/2099010400000_mal_nomme.sql" "$bac/m/notes.sql"
cas 'fichiers hors convention de nom ignores' 1 '^instantane: EN-RETARD 9 migration' "$bac/schema.sql" "$bac/m"

cas '--seuil 20: 9 restent OK' 0 '^instantane: OK 9 migration' --seuil 20 "$bac/schema.sql" "$bac/m"
cas '--seuil 0: une seule migration suffit a EN-RETARD' 1 '^instantane: EN-RETARD 9 migration' --seuil 0 "$bac/schema.sql" "$bac/m"
cas '--seuil invalide: erreur 2' 2 '^instantane: ERREUR seuil' --seuil abc "$bac/schema.sql" "$bac/m"

printf -- '-- pas de marqueur\nselect 1;\n' > "$bac/sans-marqueur.sql"
cas 'marqueur absent: erreur 2' 2 '^instantane: ERREUR marqueur' "$bac/sans-marqueur.sql" "$bac/m"
cas 'schema absent: erreur 2' 2 '^instantane: ERREUR fichier' "$bac/absent.sql" "$bac/m"
cas 'dossier absent: erreur 2' 2 '^instantane: ERREUR dossier' "$bac/schema.sql" "$bac/absent"

echo "verifier-instantane-test: $passed/$total passed"
[ "$passed" = "$total" ]
