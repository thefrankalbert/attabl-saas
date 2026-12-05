#!/usr/bin/env bash
# Restauration de controle de la copie des fichiers: depuis out/fichiers.tar
# (apres dechiffrement) dans un dossier neuf, chaque fichier doit retrouver son
# empreinte (.manifeste/sha256) et leur nombre doit egaler .manifeste/count.
# Aucun chemin ni comptage dans les journaux: le depot est public.
set -euo pipefail

test -f out/fichiers.tar
dest=$(mktemp -d)
tar -C "$dest" -xf out/fichiers.tar
test -f "$dest/.manifeste/sha256" && test -f "$dest/.manifeste/count"
# Un bucket vide a un manifeste vide: rien a comparer, le nombre le dira.
if [ -s "$dest/.manifeste/sha256" ]; then
  (cd "$dest" && sha256sum --quiet -c .manifeste/sha256)
fi
attendu=$(tr -d ' \n' < "$dest/.manifeste/count")
obtenu=$(find "$dest" -type f -not -path "$dest/.manifeste/*" | wc -l | tr -d ' ')
rm -rf "$dest"
if [ "$obtenu" != "$attendu" ]; then
  echo "fichiers: FAIL (nombre different de celui sauvegarde)"
  exit 1
fi
echo "fichiers: restauration OK (empreintes et nombre identiques)"
echo "### Fichiers restaures: empreintes et nombre identiques" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
