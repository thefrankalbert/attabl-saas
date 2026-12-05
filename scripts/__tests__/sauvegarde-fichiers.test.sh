#!/usr/bin/env bash
# Verrouille la restauration de controle des fichiers: OUI quand tout est
# revenu a l'identique, NON si un fichier est altere ou manquant.
set -euo pipefail
racine=$(cd "$(dirname "$0")/../.." && pwd)
t=$(mktemp -d)
echec=0
ok() { echo "ok - $1"; }
ko() { echo "not ok - $1"; echec=1; }

prepare() {
  rm -rf "$t/work" "$t/src" && mkdir -p "$t/work/out" "$t/src/tenant1"
  printf 'photo1' > "$t/src/tenant1/a.jpg"
  printf 'photo2' > "$t/src/b.png"
  mkdir -p "$t/src/.manifeste"
  (cd "$t/src" && find . -type f -not -path './.manifeste/*' -print0 | sort -z | xargs -0 sha256sum) > "$t/src/.manifeste/sha256"
  echo 2 > "$t/src/.manifeste/count"
  tar -C "$t/src" -cf "$t/work/out/fichiers.tar" .
}
verifie() { (cd "$t/work" && bash "$racine/scripts/sauvegarde/verifier-fichiers.sh") >/dev/null 2>&1; }

prepare
if verifie; then ok "copie intacte -> acceptee"; else ko "copie intacte -> acceptee"; fi

prepare; echo 3 > "$t/src/.manifeste/count"; tar -C "$t/src" -cf "$t/work/out/fichiers.tar" .
if verifie; then ko "nombre different -> refuse"; else ok "nombre different -> refuse"; fi

prepare; printf 'altere' > "$t/src/b.png"; tar -C "$t/src" -cf "$t/work/out/fichiers.tar" .
if verifie; then ko "fichier altere -> refuse"; else ok "fichier altere -> refuse"; fi

rm -rf "$t"
exit $echec
