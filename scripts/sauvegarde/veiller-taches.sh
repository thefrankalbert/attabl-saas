#!/usr/bin/env bash
# Verifie que les taches planifiees quotidiennes ont tourne avec succes depuis
# moins de SEUIL_H heures (26 par defaut), d'apres la table cron_heartbeats que
# chaque passage autorise met a jour (src/lib/cron-monitor.ts). Sinon ouvre
# l'issue d'alerte, dont GitHub previent le proprietaire par e-mail.
#
# Pourquoi ici et pas dans Sentry: l'offre gratuite de Sentry ne surveille
# qu'une tache planifiee (reminders, toutes les minutes); les moniteurs des
# trois taches quotidiennes y sont desactives faute de quota.
#
# BACKUP_DB_URL requis (lecture seule posee en SQL, voir plus bas). GH_TOKEN et GITHUB_REPOSITORY
# requis pour alerter. VEILLE_SANS_ALERTE=1 affiche sans ouvrir d'issue.
# Sortie: ^veille-taches: OK|ALERTE
set -euo pipefail
SEUIL_H="${SEUIL_H:-26}"
: "${BACKUP_DB_URL:?BACKUP_DB_URL requis}"

# Lecture seule posee en SQL : le pooler Supabase ignore PGOPTIONS
# (mesure le 2026-12-12, default_transaction_read_only restait a off).
PROBLEMES="$(psql "$BACKUP_DB_URL" -X -q -At -v ON_ERROR_STOP=1 -v seuil="$SEUIL_H" <<'SQL'
SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY;
WITH attendues(job) AS (
  VALUES ('freeze-expired-trials'), ('reconcile-payments'), ('trial-idle-emails')
)
SELECT a.job || ' : ' || COALESCE(
         'dernier passage ' || to_char(h.last_run_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC, statut ' || h.last_status,
         'aucun passage enregistre')
FROM attendues a
LEFT JOIN public.cron_heartbeats h ON h.job = a.job
WHERE h.job IS NULL
   OR h.last_status <> 'ok'
   OR h.last_run_at < now() - make_interval(hours => :seuil);
SQL
)"

if [ -z "$PROBLEMES" ]; then
  echo "veille-taches: OK"
  exit 0
fi

MESSAGE="Tache(s) planifiee(s) sans passage reussi depuis plus de ${SEUIL_H} h :
${PROBLEMES}

Verifier dans Vercel (Settings > Cron Jobs) et dans les journaux de la route /api/cron/<tache>."
echo "$MESSAGE"
if [ "${VEILLE_SANS_ALERTE:-0}" != "1" ]; then
  TITRE_ALERTE="Taches planifiees: alerte" bash "$(dirname "$0")/signaler.sh" "$MESSAGE"
fi
echo "veille-taches: ALERTE"
exit 1
