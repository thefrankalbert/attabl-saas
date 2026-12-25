#!/usr/bin/env bash
# Demarrage de Supabase dans run-journeys-local.sh: un seul second essai, et la
# raison d'un echec lisible sans aucune cle. Tout est simule (aucun Docker).
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1
racine="$(pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
echecs=0

mkdir -p "$tmp/bin" "$tmp/depot/scripts" "$tmp/depot/supabase/migrations" "$tmp/depot/tests/journeys/fixtures"
cp "$racine/scripts/run-journeys-local.sh" "$racine/scripts/expurger-journal.sh" "$tmp/depot/scripts/"
touch "$tmp/depot/tests/journeys/fixtures/schema.sql"
# lsof muet: le nettoyage du script ne doit arreter aucun vrai serveur. psql en
# echec: le script s'arrete juste apres le demarrage.
printf '#!/bin/sh\nexit 0\n' | tee "$tmp/bin/docker" > "$tmp/bin/lsof"
printf '#!/bin/sh\nexit 1\n' | tee "$tmp/bin/psql" "$tmp/bin/curl" "$tmp/bin/pnpm" > "$tmp/bin/npx"
cat > "$tmp/bin/supabase" <<'EOF'
#!/bin/sh
echo "$1" >> "$APPELS"
[ "$1" = start ] || exit 0
n="$(grep -c '^start$' "$APPELS")"
echo "raison de la panne, cle sb_secret_abcdef123456"
[ "$n" -gt "$PANNES" ]
EOF
chmod +x "$tmp/bin/"*

cas() { # nom, pannes simulees, demarrages attendus, texte attendu, texte interdit
  local code starts
  : > "$tmp/appels"
  (cd "$tmp/depot" && APPELS="$tmp/appels" PANNES="$2" PATH="$tmp/bin:$PATH" \
    bash scripts/run-journeys-local.sh > "$tmp/sortie" 2>&1)
  code=$?
  starts="$(grep -c '^start$' "$tmp/appels")"
  if [ "$code" -ne 0 ] && [ "$starts" -eq "$3" ] && grep -q "$4" "$tmp/sortie" &&
    ! grep -q "$5" "$tmp/sortie" && ! grep -q 'sb_secret_abcdef' "$tmp/sortie"; then
    echo "ok - $1"
  else
    echo "ECHEC - $1 (code $code, $starts demarrages)"
    cat "$tmp/sortie"
    echecs=1
  fi
}
cas "demarre du premier coup" 0 1 "charge le schema prod" "essai 1 sur 2"
cas "panne passagere: second essai" 1 2 "charge le schema prod" "essai 2 sur 2"
cas "la raison de la panne est affichee, sans cle" 1 2 "raison de la panne, cle \[cle-expurgee\]" "essai 2 sur 2"
cas "panne durable: arret apres deux essais" 9 2 "essai 2 sur 2" "charge le schema prod"
exit "$echecs"
