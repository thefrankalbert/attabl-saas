#!/usr/bin/env bash
# Verifie que les 5 taches planifiees ont tourne avec succes recemment: moins de
# SEUIL_H heures (26 par defaut) pour les 3 quotidiennes, 1 h pour reminders
# (chaque minute), 3 h pour mobile-money (chaque heure), d'apres la table cron_heartbeats que
# chaque passage autorise met a jour (src/lib/cron-monitor.ts). Sinon ouvre
# l'issue d'alerte, dont GitHub previent le proprietaire par e-mail.
#
# Pourquoi ici et pas dans Sentry: l'offre gratuite de Sentry ne surveille
# qu'une tache planifiee; les autres moniteurs y sont desactives faute de
# quota. Cette veille les remplace, gratuitement.
#
# BACKUP_DB_URL requis (lecture seule posee en SQL, voir plus bas). GH_TOKEN et GITHUB_REPOSITORY
# requis pour alerter. VEILLE_SANS_ALERTE=1 affiche sans ouvrir d'issue.
# Sortie: ^veille-taches: OK|ALERTE
set -euo pipefail
SEUIL_H="${SEUIL_H:-26}"
: "${BACKUP_DB_URL:?BACKUP_DB_URL requis}"

# Lecture seule posee en SQL : le pooler Supabase ignore PGOPTIONS
# (mesure le 2026-12-12, default_transaction_read_only restait a off).
# Base injoignable: le 17/12/2026, psql echouait ici et `set -e` arretait le
# script AVANT l'alerte. La veille mourait avec ce qu'elle surveille.
ERREUR_PSQL="$(mktemp)"
trap 'rm -f "$ERREUR_PSQL"' EXIT
if ! PROBLEMES="$(psql "$BACKUP_DB_URL" -X -q -At -v ON_ERROR_STOP=1 -v seuil="$SEUIL_H" 2>"$ERREUR_PSQL" <<'SQL'
SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY;
-- Doit couvrir toutes les taches de src/lib/cron-jobs.ts (verifie par
-- scripts/__tests__/veiller-taches-base-injoignable.test.sh).
-- Seuils plus larges que cronSilenceLimitMs (console, 10 min et 2 h): cette
-- veille tourne une fois par jour et ne doit signaler qu'un arret durable.
-- reminders (chaque minute, age_seul): un passage en erreur isole n'est pas
-- une panne, seul l'age compte. Ses echecs repetes sont deja signales par le
-- moniteur Sentry et par la veille de la base (src/lib/veille-base.ts).
-- last_run_at bouge aussi en cas d'erreur: les autres taches gardent le statut.
WITH attendues(job, seuil_h, age_seul) AS (
  VALUES ('freeze-expired-trials', :seuil, false), ('reconcile-payments', :seuil, false),
         ('trial-idle-emails', :seuil, false), ('reminders', 1, true), ('mobile-money', 3, false)
)
SELECT a.job || ' : ' || COALESCE(
         'dernier passage ' || to_char(h.last_run_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC, statut ' || h.last_status,
         'aucun passage enregistre')
FROM attendues a
LEFT JOIN public.cron_heartbeats h ON h.job = a.job
WHERE h.job IS NULL
   OR (NOT a.age_seul AND h.last_status <> 'ok')
   OR h.last_run_at < now() - make_interval(hours => a.seuil_h);
SQL
)"; then
  # Le message de psql distingue une base injoignable d'un secret faux ou
  # d'une erreur SQL apres migration (jamais de mot de passe: psql ne l'affiche pas).
  MESSAGE="Lecture des passages des taches planifiees impossible : la base de production ne repond pas, ou l'acces a change.
Erreur psql : $(head -c 500 "$ERREUR_PSQL")
Verifier le tableau de bord Supabase, https://status.supabase.com et le secret BACKUP_DB_URL."
  echo "$MESSAGE"
  if [ "${VEILLE_SANS_ALERTE:-0}" != "1" ]; then
    TITRE_ALERTE="Taches planifiees: alerte" bash "$(dirname "$0")/signaler.sh" "$MESSAGE"
  fi
  echo "veille-taches: ALERTE"
  exit 1
fi

if [ -z "$PROBLEMES" ]; then
  echo "veille-taches: OK"
  exit 0
fi

MESSAGE="Tache(s) planifiee(s) sans passage reussi recent (seuils : ${SEUIL_H} h pour les quotidiennes, 1 h reminders, 3 h mobile-money) :
${PROBLEMES}

Verifier dans Vercel (Settings > Cron Jobs) et dans les journaux de la route /api/cron/<tache>."
echo "$MESSAGE"
if [ "${VEILLE_SANS_ALERTE:-0}" != "1" ]; then
  TITRE_ALERTE="Taches planifiees: alerte" bash "$(dirname "$0")/signaler.sh" "$MESSAGE"
fi
echo "veille-taches: ALERTE"
exit 1
