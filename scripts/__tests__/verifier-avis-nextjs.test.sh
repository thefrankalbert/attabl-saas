#!/usr/bin/env bash
#
# Preuve que verifier-avis-nextjs.mjs refuse une version touchee par un avis
# haut ou critique que pnpm audit ne voit pas encore, et laisse passer le reste.
# Aucun appel reseau: `fetch` est remplace par une doublure (node --import) qui
# sert les fichiers page1, page2 et base/<GHSA>.
#
# Execution: bash scripts/__tests__/verifier-avis-nextjs.test.sh
set -uo pipefail
SCRIPT="$(cd "$(dirname "$0")/.." && pwd)/verifier-avis-nextjs.mjs"
BAC="$(mktemp -d)"
trap 'rm -rf "$BAC"' EXIT
cd "$BAC" || exit 1
printf 'auditConfig:\n  ignoreGhsas:\n    - GHSA-exce-ptio-nnnn\n' > pnpm-workspace.yaml

# base/<GHSA> absent: liste vide, comme l'API; un fichier contenant "500" repond 500.
cat > doublure.mjs <<'DOUBLURE'
import { existsSync, readFileSync } from 'node:fs';
globalThis.fetch = async (url) => {
  const id = String(url).match(/\/advisories\?ghsa_id=(GHSA-.+)$/)?.[1];
  const fichier = id ? `base/${id}` : String(url).includes('page=2') ? 'page2' : 'page1';
  if (!existsSync(fichier)) return new Response('[]');
  const corps = readFileSync(fichier, 'utf8');
  if (corps === '500') return new Response('{}', { status: 500 });
  const headers = fichier === 'page1' && existsSync('page2') ? { link: '<https://x.test/?page=2>; rel="next"' } : {};
  return new Response(corps, { status: 200, headers });
};
DOUBLURE

PASSES=0
TOTAL=0
A=GHSA-aaaa-aaaa-aaaa
B=GHSA-bbbb-bbbb-bbbb
PLAGE='>= 16.0.0, <= 16.5.1'

avis() { # severite, plage, identifiant, paquet
  printf '{"ghsa_id":"%s","severity":"%s","summary":"essai\\n::notice::injecte","vulnerabilities":[{"package":{"name":"%s"},"vulnerable_version_range":"%s"}]}' \
    "${3:-$A}" "$1" "${4:-next}" "$2"
}
preparer() { # page 1, page 2 (facultative)
  rm -rf page1 page2 base
  mkdir base
  printf '%s' "$1" > page1
  if [ $# -gt 1 ]; then printf '%s' "$2" > page2; fi
}
essai() { # nom, version, code attendu, verdict attendu
  local sortie code
  TOTAL=$((TOTAL + 1))
  sortie="$(VERSION_NEXT="$2" node --import ./doublure.mjs "$SCRIPT" 2>&1)"
  code=$?
  if [ "$code" -eq "$3" ] && grep -q "^avis-nextjs: $4 " <<< "$sortie" && ! grep -q '^::notice' <<< "$sortie"; then
    PASSES=$((PASSES + 1))
  else
    printf 'ECHEC: %s (code %s, attendu %s %s)\n%s\n' "$1" "$code" "$3" "$4" "$sortie"
  fi
}

preparer "[$(avis high "$PLAGE")]"
essai 'temoin positif: 16.5.1 touchee' 16.5.1 1 TOUCHE
essai 'temoin negatif: 16.5.3 corrigee' 16.5.3 0 OK
preparer "[$(avis critical "$PLAGE")]"
essai 'critique bloque aussi' 16.5.1 1 TOUCHE
preparer "[$(avis medium "$PLAGE")]"
essai 'moyenne ne bloque pas' 16.5.1 0 OK
preparer "[$(avis high "$PLAGE" "$A" @next/mdx)]"
essai 'autre paquet du depot ignore' 16.5.1 0 OK
preparer "[$(avis high "$PLAGE" "$A" next.js)]"
essai 'paquet nomme next.js' 16.5.1 1 TOUCHE
preparer "[$(avis high "$PLAGE" GHSA-exce-ptio-nnnn)]"
essai 'exception ecrite dans pnpm-workspace.yaml' 16.5.1 0 OK

# Plage reelle de GHSA-q4gf: la virgule y veut dire "ou".
preparer "[$(avis high '>=13.0.0 < 15.5.15, >= 16.0 < 16.2.3')]"
essai 'deux plages: la seconde compte' 16.2.0 1 TOUCHE
essai 'deux plages: version corrigee' 16.2.3 0 OK
preparer "[$(avis high '<14.2.32, <15.4.7')]"
essai 'deux bornes hautes: la seconde compte' 15.4.0 1 TOUCHE
essai 'deux bornes hautes: version corrigee' 15.4.7 0 OK
for liste in '15.x, 16.x' '= 16.5.0, = 16.5.1' '>= 15.0.0 < 15.5.15, 16.x'; do
  preparer "[$(avis high "$liste")]"
  essai "virgule = ou: $liste" 16.5.1 1 TOUCHE
  essai "virgule = ou, hors plage: $liste" 17.0.0 0 OK
done
preparer "[$(avis high 'toutes les versions')]"
essai 'plage illisible: bloque' 16.5.3 1 TOUCHE
preparer "[{\"ghsa_id\":\"$A\",\"severity\":null,\"summary\":\"x\",\"vulnerabilities\":[]}]"
essai 'avis sans gravite ni plage: bloque' 16.5.3 1 TOUCHE

preparer "[$(avis high "$PLAGE")]"
printf '[{"ghsa_id":"%s","type":"reviewed"}]' "$A" > "base/$A"
essai 'deja relu dans la base mondiale: pnpm audit le couvre' 16.5.1 0 OK
printf '[{"ghsa_id":"%s","type":"unreviewed"}]' "$A" > "base/$A"
essai 'present mais non relu: npm ne le voit pas' 16.5.1 1 TOUCHE
printf '[{"ghsa_id":"%s","type":"reviewed"}]' "$B" > "base/$A"
essai 'la liste renvoie un autre avis: ne compte pas' 16.5.1 1 TOUCHE
echo '{}' > "base/$A"
essai 'base mondiale illisible: ne dit pas OK' 16.5.1 0 INDISPONIBLE

preparer "[$(avis medium "$PLAGE")]" "[$(avis high "$PLAGE")]"
essai 'avis en page 2' 16.5.1 1 TOUCHE

preparer 500
essai 'panne: avertit sans bloquer' 16.5.1 0 INDISPONIBLE
preparer '<html>'
essai 'reponse illisible: avertit sans bloquer' 16.5.1 0 INDISPONIBLE
preparer '[]'
essai 'liste vide: ne dit pas OK' 16.5.1 0 INDISPONIBLE
preparer "[$(avis high "$PLAGE")]"
printf 500 > "base/$A"
essai 'base mondiale en panne: ne dit pas OK' 16.5.1 0 INDISPONIBLE
preparer "[$(avis high "$PLAGE"),$(avis high "$PLAGE" "$B")]"
printf 500 > "base/$B"
essai 'panne partielle: garde un avis confirme' 16.5.1 1 TOUCHE
preparer "[null,$(avis high "$PLAGE")]"
essai 'avis malforme: garde son voisin' 16.5.1 1 TOUCHE
preparer "[$(avis high "$PLAGE")]" 500
essai 'panne en page 2: garde un avis confirme' 16.5.1 1 TOUCHE

echo "verifier-avis-nextjs: $PASSES/$TOTAL passed"
[ "$PASSES" -eq "$TOTAL" ]
