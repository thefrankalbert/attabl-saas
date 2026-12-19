#!/usr/bin/env bash
# Verifie qu'une sauvegarde nocturne REUSSIE date de moins de SEUIL_H heures
# (30 par defaut), sinon ouvre l'issue d'alerte et sort en erreur.
# GH_TOKEN et GITHUB_REPOSITORY requis. Sortie: ^veille: OK|ALERTE
set -euo pipefail
SEUIL_H="${SEUIL_H:-30}"
# shellcheck source=scripts/sauvegarde/lib.sh
. "$(dirname "$0")/lib.sh"
# Pas de `--status success`: le filtre cote serveur de l'API GitHub omet des
# runs reussis (mesure le 19/12: la sauvegarde reussie du 15/12 20:41 en etait
# absente, d'ou la fausse alerte "35 h sans sauvegarde" du 16/12 dans #656).
# Le tri se fait ici, sur les 30 derniers runs de main, du plus recent au plus ancien.
DERNIERE="$(gh_reessai run list --repo "$GITHUB_REPOSITORY" --workflow sauvegarde.yml --branch main \
  --limit 30 --json createdAt,conclusion \
  --jq '[.[] | select(.conclusion == "success")][0].createdAt // empty')"
MAINTENANT="$(date -u +%s)"
if [ -z "$DERNIERE" ]; then
  AGE=999999
else
  AGE=$(( (MAINTENANT - $(date -u -d "$DERNIERE" +%s)) / 3600 ))
fi
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  echo "derniere sauvegarde reussie: ${DERNIERE:-aucune} (il y a ${AGE} h)" >> "$GITHUB_STEP_SUMMARY"
fi
if [ "$AGE" -ge "$SEUIL_H" ]; then
  bash "$(dirname "$0")/signaler.sh" "Aucune sauvegarde reussie depuis ${AGE} h (derniere : ${DERNIERE:-aucune}). Lancer la sauvegarde a la main (Actions > Sauvegarde et restauration > Run workflow) et verifier les secrets BACKUP_DB_URL et BACKUP_PASSPHRASE."
  echo "veille: ALERTE (${AGE} h)"
  exit 1
fi
echo "veille: OK (${AGE} h)"
