#!/usr/bin/env bash
#
# Jour J du chantier roles : applique, en production, UNE des deux migrations
# differees du chantier. Une migration par lancement.
#
#   bash scripts/roles-jour-j.sh l3b    a partir du 2026-12-08 00:30 UTC
#   bash scripts/roles-jour-j.sh mig5   a partir du 2026-12-09 01:30 UTC, jamais
#                                       le meme jour UTC que L3-B, et seulement
#                                       si L3-B est deja enregistree
#
# A LANCER depuis la RACINE du checkout principal, juste apres `git pull` :
# le script refuse hors de la racine du depot et si la branche courante est en
# retard sur origin/main (il lit les fichiers de migration dans l'arbre).
#
# Option --forcer-date : saute les verrous de date. Exige l'accord ECRIT du
# proprietaire (decision G.b.2 : 72 h apres le service du code, un jour de
# creux). Ne saute ni la sauvegarde, ni le refus d'une version deja enregistree.
#
# Ce que fait le script, dans l'ordre, et s'arrete a la premiere anomalie :
#   1. controles du depot (racine, branche a jour) et des dates (UTC) ;
#   2. connexion lue dans .env.local (DATABASE_URL puis DATABASE_URL_POOLED, sans
#      sourcer le fichier) ; l'adresse n'est JAMAIS affichee, le mot de passe ne
#      passe JAMAIS par la ligne de commande ;
#   3. refus si la version est deja enregistree ;
#   4. sauvegarde pg_dump --schema-only dans ~/attabl-backup-<date>-schema.sql,
#      verifiee (plus de 40 CREATE TABLE) ;
#   5. mig5 seulement : pre-vol en lecture seule (resultat dans un fichier) ;
#   6. psql -1 -v ON_ERROR_STOP=1 (une transaction), puis enregistrement dans
#      supabase_migrations.schema_migrations ;
#   7. verifications par existence.
# Sortie grep-friendly : lignes `jour-j: ...`.
#
# Les migrations se lisent dans supabase/migrations-differees/ ; si la PR "jour J"
# les a deja deplacees dans supabase/migrations/, elles sont retrouvees la sous
# leur version.
#
# RETOUR ARRIERE
#   L3-B : reappliquer le corps de refuser_argent_sans_orders_pay de la
#          migration 20261204190000 (psql -1 sur son CREATE OR REPLACE FUNCTION).
#   MIG5 : supabase/retour-arriere/A_DATER_retrait_admin_et_colonne_role.sql
#          (colonnes recreees depuis `postes` ; jetons en clair non restaures).
#   Dernier recours : la sauvegarde ~/attabl-backup-<date>-schema.sql.
set -uo pipefail

FORCER=0
ETAPE=""
for a in "$@"; do
  case "$a" in
    --forcer-date) FORCER=1 ;;
    l3b|mig5) ETAPE="$a" ;;
    *) echo "usage: bash scripts/roles-jour-j.sh [--forcer-date] l3b|mig5"; exit 2 ;;
  esac
done
[ -n "$ETAPE" ] || { echo "usage: bash scripts/roles-jour-j.sh [--forcer-date] l3b|mig5"; exit 2; }

refus() { echo "jour-j: REFUS $*"; exit 1; }
echec() { echo "jour-j: ECHEC $*"; exit 1; }

# --- 1. Depot -----------------------------------------------------------
RACINE="$(git rev-parse --show-toplevel 2>/dev/null)" || refus "pas dans un depot git"
[ "$(pwd -P)" = "$(cd "$RACINE" && pwd -P)" ] || refus "a lancer depuis la racine du depot (cd $RACINE)"
git fetch -q origin || echec "git fetch"
RETARD="$(git rev-list --count HEAD..origin/main 2>/dev/null || echo erreur)"
[ "$RETARD" = "0" ] || refus "la branche courante est en retard sur origin/main ($RETARD commits) : git pull d'abord"

V_L3B=20261206010000
V_MIG5=20261206020000
if [ "$ETAPE" = l3b ]; then V="$V_L3B"; NOM_DIFF="A_DATER_roles_lot3_b_fin_interim.sql"
else V="$V_MIG5"; NOM_DIFF="A_DATER_retrait_admin_et_colonne_role.sql"; fi

trouver() { # $1 = nom dans migrations-differees, $2 = version (ou vide)
  if [ -s "supabase/migrations-differees/$1" ]; then echo "supabase/migrations-differees/$1"; return 0; fi
  if [ -n "${2:-}" ]; then
    for f in supabase/migrations/"$2"_*.sql; do [ -s "$f" ] && { echo "$f"; return 0; }; done
  fi
  return 1
}
FICHIER="$(trouver "$NOM_DIFF" "$V")" || refus "fichier de migration introuvable ($NOM_DIFF ni supabase/migrations/${V}_*.sql)"
if [ "$ETAPE" = mig5 ]; then
  PREVOL="$(trouver preflight-mig5.sql "")" || refus "pre-vol introuvable (supabase/migrations-differees/preflight-mig5.sql)"
fi

# --- Dates (UTC) ----------------------------------------------------------
MAINTENANT="${ROLES_JOUR_J_MAINTENANT:-$(date -u +%Y%m%d%H%M)}"   # variable reservee aux tests
JOUR="${MAINTENANT:0:8}"
if [ "$FORCER" = 0 ]; then
  if [ "$ETAPE" = l3b ] && [ "$MAINTENANT" -lt 202612080030 ]; then
    refus "l3b avant 2026-12-08 00:30 UTC (maintenant $MAINTENANT). --forcer-date exige l'accord ecrit du proprietaire"
  fi
  if [ "$ETAPE" = mig5 ] && [ "$MAINTENANT" -lt 202612090130 ]; then
    refus "mig5 avant 2026-12-09 01:30 UTC (maintenant $MAINTENANT). --forcer-date exige l'accord ecrit du proprietaire"
  fi
fi

# --- 2. Connexion (jamais affichee, mot de passe hors ligne de commande) ------
[ -f .env.local ] || refus ".env.local introuvable a la racine"
extract_env() { sed -n "s/^$1=//p" .env.local | head -1 | sed -e 's/^["'"'"']//' -e 's/["'"'"']$//'; }
command -v psql >/dev/null 2>&1 || refus "psql introuvable"
command -v pg_dump >/dev/null 2>&1 || refus "pg_dump introuvable"

PGH=""; PGP=""; PGU=""; PGD=""; PGW=""; PGS=""
pg() { PGHOST="$PGH" PGPORT="$PGP" PGUSER="$PGU" PGDATABASE="$PGD" PGPASSWORD="$PGW" PGSSLMODE="$PGS" psql -X "$@"; }
analyser() { # $1 = URL ; remplit PGH PGP PGU PGD PGW PGS
  local u="$1" reste infos hote_port base requete
  reste="${u#*://}"
  requete=""; case "$reste" in *\?*) requete="${reste#*\?}"; reste="${reste%%\?*}" ;; esac
  infos="${reste%@*}"; hote_port="${reste##*@}"
  [ "$infos" = "$reste" ] && return 1
  PGU="${infos%%:*}"; PGW="${infos#*:}"
  PGW="$(printf '%b' "$(printf '%s' "$PGW" | sed 's/%\([0-9A-Fa-f][0-9A-Fa-f]\)/\\x\1/g')")"
  base="${hote_port#*/}"; [ "$base" = "$hote_port" ] && base="postgres"
  hote_port="${hote_port%%/*}"
  PGH="${hote_port%%:*}"; PGP="${hote_port#*:}"; [ "$PGP" = "$hote_port" ] && PGP=5432
  PGD="$base"
  PGS="require"; case "$requete" in *sslmode=*) PGS="$(printf '%s' "$requete" | sed -n 's/.*sslmode=\([a-z-]*\).*/\1/p')" ;; esac
  [ -n "$PGH" ] && [ -n "$PGU" ]
}

CONNECTE=0; POOLER_REFUSE=0
for c in "$(extract_env DATABASE_URL)" "$(extract_env DATABASE_URL_POOLED)"; do
  [ -z "$c" ] && continue
  analyser "$c" || continue
  if [ "$ETAPE" = mig5 ] && [ "$PGP" = "6543" ]; then POOLER_REFUSE=1; continue; fi
  if pg -At -c "select 1" >/dev/null 2>&1; then CONNECTE=1; break; fi
done
if [ "$CONNECTE" = 0 ]; then
  [ "$POOLER_REFUSE" = 1 ] && refus "mig5 exige une connexion DIRECTE (ou pooler en mode session, port 5432) : le pooler en mode transaction (6543) coupe la transaction unique. Mettre l'adresse directe dans DATABASE_URL"
  echec "connexion a la base impossible"
fi
case "$PGH" in
  *[!A-Za-z0-9.-]*|"") echo "jour-j: base (hote masque)" ;;
  *) echo "jour-j: base $PGH" ;;
esac

# --- 3. Ordre et version deja enregistree ----------------------------------
registree() { pg -At -c "select count(*) from supabase_migrations.schema_migrations where version='$1'" 2>/dev/null; }
DEJA="$(registree "$V")"
[ "$DEJA" = "0" ] || refus "$ETAPE deja enregistree ($V) ou historique illisible : rien fait"

MARQUEUR="$HOME/.attabl-jour-j/l3b-applique-utc"
if [ "$ETAPE" = mig5 ]; then
  L3B="$(registree "$V_L3B")"
  [ "$L3B" = "1" ] || refus "L3-B ($V_L3B) n'est pas enregistree : appliquer l3b d'abord"
  DATE_L3B=""
  [ -s "$MARQUEUR" ] && DATE_L3B="$(head -1 "$MARQUEUR")"
  if [ -z "$DATE_L3B" ]; then
    DATE_L3B="$(pg -At -c "select to_char(pg_xact_commit_timestamp(xmin) at time zone 'utc','YYYYMMDD') from supabase_migrations.schema_migrations where version='$V_L3B'" 2>/dev/null || true)"
  fi
  if [ "$FORCER" = 0 ]; then
    [ -n "$DATE_L3B" ] || refus "date d'application de L3-B inconnue (ni marqueur ni horodatage de commit) : --forcer-date avec l'accord ecrit du proprietaire"
    [ "$DATE_L3B" != "$JOUR" ] || refus "L3-B a ete appliquee aujourd'hui ($JOUR UTC) : attendre le lendemain"
  fi
fi

# --- 4. Sauvegarde ---------------------------------------------------------
B="$HOME/attabl-backup-$(date -u +%Y%m%d-%H%M%S)-schema.sql"
( umask 077; PGHOST="$PGH" PGPORT="$PGP" PGUSER="$PGU" PGDATABASE="$PGD" PGPASSWORD="$PGW" PGSSLMODE="$PGS" pg_dump --schema-only --no-owner -f "$B" ) >/dev/null 2>&1 \
  || echec "SAUVEGARDE (pg_dump)"
N="$(grep -c "CREATE TABLE" "$B" 2>/dev/null || true)"; N="${N:-0}"
[ "$N" -gt 40 ] || { echo "jour-j: ECHEC SAUVEGARDE SUSPECTE ($N tables, attendu plus de 40) : $B"; exit 1; }
echo "jour-j: SAUVEGARDE OK $B ($N tables)"

# --- 5. Pre-vol (mig5) ------------------------------------------------------
if [ "$ETAPE" = mig5 ]; then
  R="$HOME/attabl-jour-j-preflight-$(date -u +%Y%m%d-%H%M%S).txt"
  ( umask 077; pg -t -A -F ' | ' -v ON_ERROR_STOP=1 -f "$PREVOL" > "$R" 2>&1 ) \
    || { echo "jour-j: ECHEC PRE-VOL (voir $R), rien applique"; exit 1; }
  ECART="$(awk -F ' \\| ' 'NF>=3 && $3 !~ /^information/ { split($2,v," "); split($3,e," "); if (v[1]!=e[1]) print $1 }' "$R" | wc -l | tr -d ' ')"
  [ "$ECART" = "0" ] || { echo "jour-j: ECHEC PRE-VOL ($ECART ecarts, voir $R), rien applique"; exit 1; }
  echo "jour-j: PRE-VOL OK $R"
fi

# --- 6. Application ---------------------------------------------------------
if pg -q -1 -v ON_ERROR_STOP=1 -f "$FICHIER"; then
  pg -q -c "insert into supabase_migrations.schema_migrations (version) values ('$V') on conflict (version) do nothing" \
    || echo "jour-j: AVERTISSEMENT enregistrement de $V echoue (la migration EST appliquee)"
  echo "jour-j: $ETAPE APPLIQUEE ($V)"
  if [ "$ETAPE" = l3b ]; then
    mkdir -p "$HOME/.attabl-jour-j" && printf '%s\n' "$JOUR" > "$MARQUEUR"
  fi
else
  echo "jour-j: ECHEC $ETAPE, transaction annulee, base inchangee"; exit 1
fi

# --- 7. Verifications par existence ------------------------------------------
if [ "$ETAPE" = mig5 ]; then
  pg -At -c "
  select 'jour-j: colonne role de admin_users, existe encore: '||count(*) from information_schema.columns where table_schema='public' and table_name='admin_users' and column_name='role';
  select 'jour-j: colonne token de invitations, existe encore: '||count(*) from information_schema.columns where table_schema='public' and table_name='invitations' and column_name='token';
  select 'jour-j: super admins vivants avec drapeau: '||count(*) from public.admin_users where is_super_admin is true and is_active and deleted_at is null;"
else
  pg -At -c "select 'jour-j: refuser_argent_sans_orders_pay exige orders.cancel: '||(prosrc ilike '%orders.cancel%') from pg_proc where proname='refuser_argent_sans_orders_pay'"
fi
echo "jour-j: TERMINE"
