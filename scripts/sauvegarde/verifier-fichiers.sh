#!/usr/bin/env bash
# Restauration de controle de la copie des fichiers: depuis out/fichiers.tar
# (apres dechiffrement) dans un dossier neuf, chaque fichier doit retrouver son
# empreinte et leur nombre doit egaler out/fichiers.count. Appele par sauvegarde.yml.
set -euo pipefail

test -f out/fichiers.tar && test -f out/fichiers.sha256 && test -f out/fichiers.count
dest=$(mktemp -d)
tar -C "$dest" -xf out/fichiers.tar
(cd "$dest" && sha256sum --quiet -c "$OLDPWD/out/fichiers.sha256")
attendu=$(tr -d ' \n' < out/fichiers.count)
obtenu=$(find "$dest" -type f | wc -l | tr -d ' ')
rm -rf "$dest"
if [ "$obtenu" != "$attendu" ]; then
  echo "fichiers: FAIL ($attendu attendus, $obtenu restaures)"
  exit 1
fi
echo "fichiers: restauration OK ($obtenu fichiers, empreintes identiques)"
echo "### Fichiers restaures: $obtenu, empreintes identiques" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
