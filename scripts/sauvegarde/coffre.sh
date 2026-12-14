#!/usr/bin/env bash
# Coffre prive des sauvegardes: registre de paquets generiques du projet GitLab
# PRIVE qui sert deja de miroir (mirror.yml). Les artefacts GitHub d'un depot
# public sont telechargeables par tout compte GitHub (audit 2026-12-13, L5-M1):
# les sauvegardes chiffrees n'y sont plus deposees.
#
#   coffre.sh deposer VERSION FICHIER...   envoie chaque fichier dans VERSION
#   coffre.sh recuperer VERSION FICHIER... telecharge chaque fichier dans out/
#   coffre.sh purger PAQUET JOURS          supprime les versions plus vieilles
#
# Variables: GITLAB_TOKEN (droits Package: Create, Read, Delete sur le projet),
# COFFRE_PAQUET (nom du paquet: sauvegarde-prod ou sauvegarde-fichiers).
# Le jeton passe par la configuration de curl sur stdin, jamais en argument.
set -euo pipefail

API="https://gitlab.com/api/v4/projects/odcsupportagency%2Fodc-support-agency-project/packages"

if [ -z "${GITLAB_TOKEN:-}" ]; then
  echo "::error::secret GITLAB_TOKEN absent: coffre prive inaccessible"
  exit 1
fi

# appel CURL_ARGS...: curl authentifie, echoue sur tout code HTTP >= 400.
# Sans --retry: avec --fail-with-body, curl 8.14 rend 0 sur un refus 401 quand
# --retry est present (mesure le 2026-12-13). Un echec doit faire echouer le run.
appel() {
  printf 'header = "PRIVATE-TOKEN: %s"\n' "$GITLAB_TOKEN" |
    curl --config - --fail-with-body --silent --show-error --location "$@" ||
    {
      echo "::error::coffre prive: appel refuse" >&2
      exit 1
    }
}

action=${1:?action manquante}
shift
case "$action" in
  deposer)
    version=${1:?version manquante}
    shift
    for f in "$@"; do
      appel --upload-file "$f" "$API/generic/$COFFRE_PAQUET/$version/$(basename "$f")" >/dev/null
      echo "depose: $COFFRE_PAQUET/$version/$(basename "$f")"
    done
    ;;
  recuperer)
    version=${1:?version manquante}
    shift
    mkdir -p out
    for f in "$@"; do
      appel --output "out/$f" "$API/generic/$COFFRE_PAQUET/$version/$f"
      echo "recupere: $COFFRE_PAQUET/$version/$f"
    done
    ;;
  purger)
    paquet=${1:?paquet manquant}
    jours=${2:?jours manquants}
    limite=$(date -u -d "-$jours days" +%Y-%m-%dT%H:%M:%SZ)
    # ponytail: 100 versions par page suffisent, une par nuit et purge a 35 jours.
    appel "$API?package_type=generic&package_name=$paquet&order_by=created_at&sort=asc&per_page=100" |
      jq -r --arg p "$paquet" --arg l "$limite" '.[] | select(.name == $p and .created_at < $l) | .id' |
      while read -r id; do
        appel --request DELETE "$API/$id" >/dev/null
        echo "purge: $paquet id $id"
      done
    ;;
  *)
    echo "action inconnue: $action" >&2
    exit 2
    ;;
esac
