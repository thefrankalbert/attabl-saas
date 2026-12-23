#!/usr/bin/env bash
# La production doit TOUJOURS se construire, et tout doute aussi ; seule une
# preview qui ne touche que tests, docs ou migrations est ignoree (sortie 0).
set -euo pipefail
script="$(cd "$(dirname "$0")/.." && pwd)/vercel-ignorer-build.sh"
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT; echec=0; n=0
cd "$t"; git init -q; git config user.email t@t; git config user.name t
commit() { mkdir -p "$(dirname "$1")"; echo "$RANDOM" >> "$1"; git add -A; git commit -qm x; git rev-parse HEAD; }
base=$(commit README.md)
cas() { # libelle attendu env previous fichier...
  local lib=$1 att=$2 env=$3 prev=$4; shift 4
  git reset -q --hard "$base"
  for f in "$@"; do commit "$f" >/dev/null; done
  if VERCEL_ENV="$env" VERCEL_GIT_PREVIOUS_SHA="$prev" bash "$script" >/dev/null; then r=0; else r=$?; fi
  n=$((n+1)); if [ "$r" = "$att" ]; then echo "ok - $lib"; else echo "not ok - $lib (obtenu $r)"; echec=1; fi
}
cas "preview tests seuls -> ignore" 0 preview "$base" src/hooks/__tests__/a.test.ts
cas "preview docs + migration -> ignore" 0 preview "$base" docs/x.md supabase/migrations/1_a.sql
cas "preview code -> construit" 1 preview "$base" src/app/page.tsx
cas "preview test + code -> construit" 1 preview "$base" src/a.test.ts src/lib/a.ts
cas "production tests seuls -> construit" 1 production "$base" src/a.test.ts
cas "pas de base -> construit" 1 preview "" docs/a.md
cas "base inconnue -> construit" 1 preview 0123456789012345678901234567890123456789 docs/a.md
cas "aucun changement -> construit" 1 preview "$base"
cas "vercel.json -> construit" 1 preview "$base" vercel.json
# Un deplacement de code vers docs/ doit construire (l'ancien chemin compte).
git reset -q --hard "$base"; commit src/lib/a.ts >/dev/null; base2=$(git rev-parse HEAD)
mkdir -p docs; git mv src/lib/a.ts docs/a.md; git commit -qm mv
if VERCEL_ENV=preview VERCEL_GIT_PREVIOUS_SHA="$base2" bash "$script" >/dev/null; then r=0; else r=$?; fi
n=$((n+1)); if [ "$r" = 1 ]; then echo "ok - deplacement src vers docs -> construit"; else echo "not ok - deplacement src vers docs (obtenu $r)"; echec=1; fi
echo "vercel-ignorer-build: $((n - echec))/$n passed"
[ "$echec" = 0 ]
