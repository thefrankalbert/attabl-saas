#!/usr/bin/env bash
#
# Jour J du chantier roles : applique, en production, UNE des deux migrations
# differees du chantier. Une migration par lancement.
#
#   bash scripts/roles-jour-j.sh l3b    a partir du 2026-12-08 00:30 UTC
#   bash scripts/roles-jour-j.sh mig5   a partir du 2026-12-09 01:30 UTC, jamais
#                                       le meme jour UTC que L3-B, et seulement
#                                       si L3-B est deja enregistree
#   bash scripts/roles-jour-j.sh proprietaire-demo
#                                       AVANT mig5 : donne le poste owner a
#                                       l'unique membre de atfood-demo-apple
#                                       (decision du proprietaire du 2026-12-11)
#
# PROPRIETAIRE-DEMO. Enregistre 20261205235000 et applique, dans UNE
# transaction, supabase/migrations/20261205235000_octroi_proprietaire_par_operateur.sql
# (porte d'octroi par operateur dans garder_proprietaire) puis
# supabase/migrations-differees/proprietaire-demo-atfood.sql (l'octroi). Si la
# migration est deja en place ET enregistree, seule l'operation est jouee.
# Refus si MIG5 est enregistree, si l'etat de depart n'est pas EXACTEMENT celui
# mesure (ligne 9c910202 active, {manager}, atfood-demo-apple vivant, aucun
# proprietaire), ou si le corps de garder_proprietaire n'est ni celui d'avant
# ni celui d'apres. Deja fait : le dit et sort en 0, sans rien ecrire. Pas de
# seuil de date. Retour arriere : aucun par l'application (le retrait du poste
# owner est refuse a tous) ; dernier recours, les sauvegardes.
#
# A LANCER depuis la RACINE du checkout principal, juste apres `git pull` :
# le script refuse hors de la racine du depot, si la branche courante est en
# retard sur origin/main, et si les dossiers de migrations different de
# origin/main (fichier modifie, commit local, fichier non suivi).
#
# Option --forcer-date : saute UNIQUEMENT les deux seuils de date (08/12 00:30 et
# 09/12 01:30). Elle exige l'accord ECRIT du proprietaire. Elle ne saute JAMAIS
# la regle "pas le meme jour que L3-B", ni l'ordre, ni la sauvegarde, ni le refus
# d'une version deja enregistree.
#
# VERSIONS FIGEES : 20261206010000 (L3-B) et 20261206020000 (MIG5). Les fichiers
# differes disent qu'ils recoivent leur horodatage le jour ou ils sont deplaces :
# la PR "jour J" doit reprendre EXACTEMENT ces deux versions, sinon l'historique
# portera une version sans fichier.
#
# Ce que fait le script, dans l'ordre, et s'arrete a la premiere anomalie :
#   1. controles du depot (racine, branche a jour, dossiers de migrations) ;
#   2. connexion lue dans .env.local (DATABASE_URL puis DATABASE_URL_POOLED, sans
#      sourcer le fichier). Refus de tout ce qui n'est pas la PRODUCTION (reference
#      nqufpobuozrzwpeijkxt, recoupee avec NEXT_PUBLIC_SUPABASE_URL). L'adresse
#      n'est JAMAIS affichee, le mot de passe ne passe JAMAIS par la ligne de
#      commande ;
#   3. dates lues sur l'HORLOGE DU SERVEUR (UTC) ; refus si la version est deja
#      enregistree ; pour mig5, la date de L3-B est lue DANS la base (colonne
#      `name` de supabase_migrations.schema_migrations, ecrite par ce script dans
#      la meme transaction que la migration) ;
#   4. sauvegarde : pg_dump de version >= serveur, schema complet PLUS donnees de
#      admin_users et invitations (colonnes retirees par MIG5), fichiers en 600,
#      verifies ;
#   5. mig5 seulement : pre-vol en lecture seule (resultat dans un fichier) ;
#   6. UN SEUL appel psql -1 -v ON_ERROR_STOP=1 : enregistrement de la version
#      (sans ON CONFLICT : la cle primaire refuse aussi deux lancements en
#      parallele) puis migration. Tout ou rien ;
#   7. verifications par existence : un ecart donne un code non nul et PAS de
#      ligne TERMINE.
# Sortie grep-friendly : lignes `jour-j: ...`.
#
# LISTE BLANCHE DE CONNEXION : un seul hote, db.<ref>.supabase.co (utilisateur
# postgres) ou aws-N-<region>.pooler.supabase.com (utilisateur postgres.<ref>),
# port 5432, base postgres ; parametres d'URL limites a sslmode (require ou plus),
# connect_timeout et application_name. Le script refuse de demarrer si PGSERVICE,
# PGSERVICEFILE, PGHOST ou PGHOSTADDR sont definis et retire toutes les autres
# variables PG*.
#
# POOLER. MIG5 porte ses propres gardes (une seule transaction verifiee par
# comparaison d'identifiant). Le pooler en mode SESSION (port 5432) garde une
# connexion par session : il est accepte, car l'hote direct n'a qu'une adresse
# IPv6 et rendrait le script inutilisable. Le pooler en mode transaction (6543)
# et tout hote pooler sur un autre port que 5432 sont refuses.
#
# RETOUR ARRIERE
#   L3-B : reappliquer le corps de refuser_argent_sans_orders_pay de la
#          migration 20261204190000 (psql -1 sur son CREATE OR REPLACE FUNCTION).
#   MIG5 : fichier de retour arriere, selon l'etat du depot :
#          avant la PR "jour J" : supabase/retour-arriere/A_DATER_retrait_admin_et_colonne_role.sql
#          apres la PR "jour J" : supabase/retour-arriere/20261206020000_*.sql
#          (colonnes recreees depuis `postes` ; jetons en clair non restaures).
#   Dernier recours : les sauvegardes ~/attabl-backup-<date>-schema.sql et
#   ~/attabl-backup-<date>-donnees-roles.sql.
set -uo pipefail

REF_PROD=nqufpobuozrzwpeijkxt
# Empreintes md5 du corps de refuser_argent_sans_orders_pay : avant et apres L3-B
# (une recherche de texte ne distingue pas les deux : orders.cancel y est deja).
MD5_L3B_AVANT=f73382354098a6cb8c7993325d585439
MD5_L3B_APRES=e8b2de97ab06ad6bd71dd232ad93d57c
V_L3B=20261206010000
V_MIG5=20261206020000
# proprietaire-demo : version de la porte d'octroi, empreintes md5 du corps de
# private.garder_proprietaire() avant (20261205230000) et apres (20261205235000).
V_DEMO=20261205235000
MD5_GARDE_AVANT=352e04ff301967fcb1ab9fca996572a8
MD5_GARDE_APRES=05cf8f77d2954033bc194a6c08d48ae7
ID_DEMO=9c910202-be7e-456f-a486-c3a3391f27a8

FORCER=0
ETAPE=""
for a in "$@"; do
  case "$a" in
    --forcer-date) FORCER=1 ;;
    l3b|mig5|proprietaire-demo) ETAPE="$a" ;;
    *) echo "usage: bash scripts/roles-jour-j.sh [--forcer-date] l3b|mig5|proprietaire-demo"; exit 2 ;;
  esac
done
[ -n "$ETAPE" ] || { echo "usage: bash scripts/roles-jour-j.sh [--forcer-date] l3b|mig5|proprietaire-demo"; exit 2; }

refuse_ssl() { refus "sslmode inferieur a require dans .env.local (disable, allow, prefer refuses) : chiffrement obligatoire"; }
refus() { echo "jour-j: REFUS $*"; exit 1; }
echec() { echo "jour-j: ECHEC $*"; exit 1; }

# --- 1. Depot -----------------------------------------------------------
RACINE="$(git rev-parse --show-toplevel 2>/dev/null)" || refus "pas dans un depot git"
[ "$(pwd -P)" = "$(cd "$RACINE" && pwd -P)" ] || refus "a lancer depuis la racine du depot (cd $RACINE)"
git fetch -q origin || echec "git fetch"
RETARD="$(git rev-list --count HEAD..origin/main 2>/dev/null || echo erreur)"
[ "$RETARD" = "0" ] || refus "la branche courante est en retard sur origin/main ($RETARD commits) : git pull d'abord"
DOSSIERS=(supabase/migrations-differees supabase/migrations)
[ -z "$(git status --porcelain -- "${DOSSIERS[@]}" 2>/dev/null)" ] \
  || refus "modification ou fichier non suivi dans supabase/migrations*/ : l'arbre doit etre propre"
git diff --quiet origin/main -- "${DOSSIERS[@]}" \
  || refus "supabase/migrations*/ differe de origin/main (commit local ou modification) : les fichiers lus doivent etre ceux de origin/main"

OPERATION=""
if [ "$ETAPE" = l3b ]; then
  V="$V_L3B"; NOM_DIFF="A_DATER_roles_lot3_b_fin_interim.sql"; NOMMIG="roles_lot3_b"
elif [ "$ETAPE" = mig5 ]; then
  V="$V_MIG5"; NOM_DIFF="A_DATER_retrait_admin_et_colonne_role.sql"; NOMMIG="roles_lot4_mig5"
else
  # Migration deja rangee dans supabase/migrations/ (pas de fichier differe).
  V="$V_DEMO"; NOM_DIFF=""; NOMMIG="octroi_proprietaire_demo"
  OPERATION=supabase/migrations-differees/proprietaire-demo-atfood.sql
  [ -s "$OPERATION" ] || refus "operation introuvable ($OPERATION)"
fi

# Le fichier fusionne (supabase/migrations/<V>_*.sql) prime ; si les deux
# existent et different, refus.
FUSIONNE=""
for f in supabase/migrations/"$V"_*.sql; do [ -s "$f" ] && FUSIONNE="$f"; done
DIFFERE=""; [ -n "$NOM_DIFF" ] && [ -s "supabase/migrations-differees/$NOM_DIFF" ] && DIFFERE="supabase/migrations-differees/$NOM_DIFF"
if [ -n "$FUSIONNE" ] && [ -n "$DIFFERE" ]; then
  cmp -s "$FUSIONNE" "$DIFFERE" || refus "$FUSIONNE et $DIFFERE existent et different : en garder un seul"
fi
FICHIER="${FUSIONNE:-$DIFFERE}"
[ -n "$FICHIER" ] || refus "fichier de migration introuvable ($NOM_DIFF ni supabase/migrations/${V}_*.sql)"
if [ "$ETAPE" = mig5 ]; then
  # La PR "jour J" supprime le pre-vol de migrations-differees/ : on le relit alors
  # dans l'historique de origin/main (derniere version avant sa suppression).
  PREVOL=""
  if [ -s supabase/migrations-differees/preflight-mig5.sql ]; then
    PREVOL=supabase/migrations-differees/preflight-mig5.sql
  else
    SUPPR="$(git log --diff-filter=D --format=%H -1 origin/main -- supabase/migrations-differees/preflight-mig5.sql 2>/dev/null)"
    if [ -n "$SUPPR" ]; then
      PREVOL="$(mktemp "${TMPDIR:-/tmp}/preflight-mig5.XXXXXX")"
      trap 'rm -f "$PREVOL"' EXIT
      git show "$SUPPR^:supabase/migrations-differees/preflight-mig5.sql" > "$PREVOL" 2>/dev/null && [ -s "$PREVOL" ] || PREVOL=""
    fi
  fi
  [ -n "$PREVOL" ] || refus "pre-vol introuvable (ni supabase/migrations-differees/preflight-mig5.sql ni dans l'historique de origin/main)"
fi

# --- 2. Connexion (jamais affichee, mot de passe hors ligne de commande) ------
[ -f .env.local ] || refus ".env.local introuvable a la racine"
extract_env() {
  local brut
  brut="$(sed -n "s/^[[:space:]]*\(export[[:space:]]\{1,\}\)\{0,1\}$1=//p" .env.local | head -1 | tr -d '\r')"
  case "$brut" in
    \"*|\'*) printf '%s' "$brut" | sed -e 's/^["'"'"']//' -e 's/["'"'"'].*$//' ;;
    *) printf '%s' "$brut" | sed -e 's/[[:space:]]\{1,\}#.*$//' -e 's/[[:space:]]*$//' ;;
  esac
}
command -v psql >/dev/null 2>&1 || refus "psql introuvable"

PUB="$(extract_env NEXT_PUBLIC_SUPABASE_URL)"
case "$PUB" in
  https://"$REF_PROD".supabase.co*) ;;
  *) refus "NEXT_PUBLIC_SUPABASE_URL de .env.local ne designe pas la production ($REF_PROD)" ;;
esac

# Environnement : ces variables redirigent la connexion en contournant l'URL de
# .env.local (donc la liste blanche ci-dessous) : refus net si elles sont posees,
# puis TOUTES les variables PG* sont retirees. Les seules valeurs transmises a
# psql et pg_dump sont celles posees par poser_env, dans un sous-shell.
for v in PGSERVICE PGSERVICEFILE PGHOST PGHOSTADDR; do
  [ -z "${!v:-}" ] || refus "$v est defini dans l'environnement : il redirige la connexion, le retirer (unset $v)"
done
for v in $(env | sed -n 's/^\(PG[A-Za-z_]*\)=.*/\1/p'); do unset "$v"; done

PGH=""; PGP=""; PGU=""; PGD=""; PGW=""; PGS=""; PGT=""; PGA=""; ILLISIBLE=0; SSL_FAIBLE=0
poser_env() {
  export PGHOST="$PGH" PGPORT="$PGP" PGUSER="$PGU" PGDATABASE="$PGD" PGPASSWORD="$PGW" PGSSLMODE="$PGS"
  [ -z "$PGT" ] || export PGCONNECT_TIMEOUT="$PGT"
  [ -z "$PGA" ] || export PGAPPNAME="$PGA"
}
pg() { ( poser_env; exec psql -X "$@" ); }
analyser() { # $1 = URL ; remplit PGH PGP PGU PGD PGW PGS PGT PGA
  local u="$1" reste infos hote_port base requete param cle val
  reste="${u#*://}"
  requete=""; case "$reste" in *\?*) requete="${reste#*\?}"; reste="${reste%%\?*}" ;; esac
  infos="${reste%@*}"; hote_port="${reste##*@}"
  [ "$infos" = "$reste" ] && return 1
  PGU="${infos%%:*}"; PGW="${infos#*:}"
  PGW="$(printf '%b' "$(printf '%s' "$PGW" | sed -e 's/\\/\\\\/g' -e 's/%\([0-9A-Fa-f][0-9A-Fa-f]\)/\\x\1/g')")"
  base="${hote_port#*/}"; [ "$base" = "$hote_port" ] && base="postgres"
  hote_port="${hote_port%%/*}"
  # Un seul hote : une liste (h1,h2) laisserait libpq choisir un autre serveur.
  case "$hote_port" in *,*) ILLISIBLE=1; return 1 ;; esac
  PGH="${hote_port%%:*}"; PGP="${hote_port#*:}"; [ "$PGP" = "$hote_port" ] && PGP=5432
  PGD="$base"
  [ "$PGD" = "postgres" ] || { ILLISIBLE=1; return 1; }
  # Parametres d'URL : liste blanche stricte (host=, hostaddr=, service=, options=,
  # target_session_attrs=... redirigent ou alterent la connexion : refuses).
  PGS="require"; PGT=""; PGA=""
  local params=()
  IFS='&' read -r -a params <<< "$requete"
  for param in ${params[@]+"${params[@]}"}; do
    cle="${param%%=*}"; val="${param#*=}"
    case "$cle" in
      sslmode) PGS="$val" ;;
      connect_timeout) case "$val" in ""|*[!0-9]*) ILLISIBLE=1; return 1 ;; esac; PGT="$val" ;;
      application_name) case "$val" in ""|*[!A-Za-z0-9_.-]*) ILLISIBLE=1; return 1 ;; esac; PGA="$val" ;;
      *) ILLISIBLE=1; return 1 ;;
    esac
  done
  case "$PGS" in require|verify-ca|verify-full) ;; *) SSL_FAIBLE=1; return 1 ;; esac
  [ -n "$PGH" ] && [ -n "$PGU" ]
}
# Liste blanche : UN hote exactement, avec l'utilisateur qui va avec.
#   direct : db.<ref>.supabase.co, utilisateur postgres
#   pooler en mode session : aws-N-<region>.pooler.supabase.com, utilisateur postgres.<ref>
hote_autorise() {
  [ "$PGH" = "db.$REF_PROD.supabase.co" ] && [ "$PGU" = "postgres" ] && return 0
  [[ "$PGH" =~ ^aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com$ ]] && [ "$PGU" = "postgres.$REF_PROD" ] && return 0
  return 1
}

CONNECTE=0; POOLER_REFUSE=0; HORS_PROD=0; ERRCO="$(mktemp)"
for c in "$(extract_env DATABASE_URL)" "$(extract_env DATABASE_URL_POOLED)"; do
  [ -z "$c" ] && continue
  analyser "$c" || continue
  hote_autorise || { HORS_PROD=1; continue; }
  # Session (5432) seulement : 6543 (mode transaction) et tout autre port refuses.
  if [ "$PGP" != "5432" ]; then POOLER_REFUSE=1; continue; fi
  if pg -At -c "select 1" >/dev/null 2>"$ERRCO"; then CONNECTE=1; break; fi
done
if [ "$CONNECTE" = 0 ]; then
  [ "$POOLER_REFUSE" = 1 ] && { rm -f "$ERRCO"; refus "connexion par pooler en mode transaction (6543) ou pooler hors port 5432 : mettre l'adresse directe ou le pooler en mode session (5432) dans DATABASE_URL"; }
  [ "$SSL_FAIBLE" = 1 ] && { rm -f "$ERRCO"; refuse_ssl; }
  [ "$ILLISIBLE" = 1 ] && { rm -f "$ERRCO"; refus "adresse de base illisible dans .env.local (forme inattendue ou hostaddr qui n'est pas une adresse IP)"; }
  [ "$HORS_PROD" = 1 ] && { rm -f "$ERRCO"; refus "aucune adresse de .env.local ne vise la production ($REF_PROD) : base locale, staging ou autre projet refuses"; }
  echo "jour-j: ECHEC connexion a la base impossible. Message du serveur :"; tail -2 "$ERRCO" | sed 's/^/  /'
  echo "jour-j: le pooler en mode transaction (6543) n'est volontairement JAMAIS utilise ; verifier DATABASE_URL dans .env.local (hote, utilisateur, mot de passe, port 5432)."
  rm -f "$ERRCO"; exit 1
fi
rm -f "$ERRCO"
case "$PGH" in
  *[!A-Za-z0-9.-]*|"") echo "jour-j: base (hote masque)" ;;
  *) echo "jour-j: base $PGH" ;;
esac

# --- 3. Dates (horloge du SERVEUR, UTC), version deja enregistree, ordre -------
MAINTENANT="$(pg -At -c "select to_char(now() at time zone 'utc','YYYYMMDDHH24MI')" 2>/dev/null)"
case "$MAINTENANT" in
  [0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]) ;;
  *) refus "heure du serveur illisible ('$MAINTENANT') : rien fait" ;;
esac
JOUR="${MAINTENANT:0:8}"
if [ "$FORCER" = 0 ]; then
  if [ "$ETAPE" = l3b ] && [ "$MAINTENANT" -lt 202612080030 ]; then
    refus "l3b avant 2026-12-08 00:30 UTC (serveur : $MAINTENANT). --forcer-date exige l'accord ecrit du proprietaire"
  fi
  if [ "$ETAPE" = mig5 ] && [ "$MAINTENANT" -lt 202612090130 ]; then
    refus "mig5 avant 2026-12-09 01:30 UTC (serveur : $MAINTENANT). --forcer-date exige l'accord ecrit du proprietaire"
  fi
fi

[ "$(pg -At -c "select count(*) from information_schema.columns where table_schema='supabase_migrations' and table_name='schema_migrations' and column_name='name'" 2>/dev/null)" = "1" ] \
  || refus "colonne name absente de supabase_migrations.schema_migrations : la date ne peut pas etre enregistree"

registree() { pg -At -c "select count(*) from supabase_migrations.schema_migrations where version='$1'" 2>/dev/null; }
DEJA="$(registree "$V")"
if [ "$ETAPE" = proprietaire-demo ]; then
  [ "$(registree "$V_MIG5")" = "0" ] || refus "MIG5 ($V_MIG5) est deja enregistree : proprietaire-demo se lance AVANT mig5, rien fait"
  # Etat de la ligne et du restaurant, puis corps de la garde : un seul champ par ligne.
  ETAT_DEMO="$(pg -At -c "select coalesce((select a.postes::text || ' actif=' || coalesce(a.is_active::text, 'null') || ' supprime=' || (a.deleted_at is not null)::text || ' drapeau=' || coalesce(a.is_super_admin, false)::text || ' restaurant=' || t.slug || ' ferme=' || (t.deleted_at is not null)::text || ' proprietaires=' || (select count(*) from public.admin_users o where o.tenant_id = a.tenant_id and 'owner' = any (o.postes) and o.deleted_at is null) from public.admin_users a join public.tenants t on t.id = a.tenant_id where a.id = '$ID_DEMO'), 'absente') as etat_demo" 2>/dev/null)"
  SUITE_DEMO="actif=true supprime=false drapeau=false restaurant=atfood-demo-apple ferme=false"
  if [ "$ETAT_DEMO" = "{owner} $SUITE_DEMO proprietaires=1" ]; then
    echo "jour-j: proprietaire-demo DEJA FAIT (ligne $ID_DEMO proprietaire de atfood-demo-apple), rien ecrit"
    echo "jour-j: TERMINE"; exit 0
  fi
  [ "$ETAT_DEMO" = "{manager} $SUITE_DEMO proprietaires=0" ] \
    || refus "etat de depart inattendu pour $ID_DEMO (lu '$ETAT_DEMO', attendu '{manager} $SUITE_DEMO proprietaires=0') : rien fait"
  GARDE="$(pg -At -c "select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('private.garder_proprietaire()')), '') as empreinte_garde" 2>/dev/null)"
  if [ "$GARDE" = "$MD5_GARDE_AVANT" ] && [ "$DEJA" = "0" ]; then
    AVEC_MIGRATION=1
  elif [ "$GARDE" = "$MD5_GARDE_APRES" ] && [ "$DEJA" = "1" ]; then
    AVEC_MIGRATION=0; echo "jour-j: porte d'octroi deja en place ($V), seule l'operation sera jouee"
  else
    refus "corps de garder_proprietaire inattendu ou historique incoherent (empreinte '$GARDE', version $V enregistree : '$DEJA') : rien fait"
  fi
else
  [ "$DEJA" = "0" ] || refus "$ETAPE deja enregistree ($V) ou historique illisible : rien fait"
fi

if [ "$ETAPE" = mig5 ]; then
  [ "$(registree "$V_L3B")" = "1" ] || refus "L3-B ($V_L3B) n'est pas enregistree : appliquer l3b d'abord"
  DATE_L3B="$(pg -At -c "select coalesce(substring(name from 'applique ([0-9]{8})'),'') from supabase_migrations.schema_migrations where version='$V_L3B'" 2>/dev/null)"
  case "$DATE_L3B" in
    [0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]) ;;
    *) refus "date d'application de L3-B illisible dans la base (colonne name) : verifier a la main, aucun contournement" ;;
  esac
  [ "$DATE_L3B" -lt "$JOUR" ] || refus "L3-B a ete appliquee aujourd'hui ($JOUR UTC, heure du serveur) : attendre le lendemain"
fi

if [ "$ETAPE" = l3b ]; then
  AVANT="$(pg -At -c "select coalesce((select md5(prosrc) from pg_proc where proname='refuser_argent_sans_orders_pay' limit 1),'') as empreinte_avant" 2>/dev/null)"
  [ "$AVANT" = "$MD5_L3B_AVANT" ] || refus "empreinte de refuser_argent_sans_orders_pay inattendue avant L3-B (lu '$AVANT', attendu $MD5_L3B_AVANT) : etat de la base different de celui prevu, rien fait"
fi

# --- 4. Sauvegarde ---------------------------------------------------------
SRV_MAJEUR="$(pg -At -c "show server_version_num" 2>/dev/null)"; SRV_MAJEUR=$(( ${SRV_MAJEUR:-0} / 10000 ))
[ "$SRV_MAJEUR" -gt 0 ] || refus "version du serveur illisible : sauvegarde impossible"
PGDUMP=""; VUS=""
DIRS="${ROLES_JOUR_J_PG_BIN_DIRS-/opt/homebrew/opt/postgresql@17/bin /opt/homebrew/opt/postgresql@18/bin /usr/local/opt/postgresql@17/bin /usr/local/opt/postgresql@18/bin}"
for cand in $(for d in $DIRS; do [ -x "$d/pg_dump" ] && echo "$d/pg_dump"; done) "$(command -v pg_dump || true)"; do
  [ -n "$cand" ] || continue
  maj="$("$cand" --version 2>/dev/null | sed -n 's/^[^0-9]*\([0-9][0-9]*\)\..*/\1/p')"
  VUS="$VUS ${maj:-?}"
  if [ -n "$maj" ] && [ "$maj" -ge "$SRV_MAJEUR" ]; then PGDUMP="$cand"; break; fi
done
[ -n "$PGDUMP" ] || refus "aucun pg_dump de version $SRV_MAJEUR ou plus (trouves :${VUS:- aucun}). Installer : brew install postgresql@$SRV_MAJEUR"

STAMP="$(date -u +%Y%m%d-%H%M%S)"
B="$HOME/attabl-backup-$STAMP-schema.sql"
BD="$HOME/attabl-backup-$STAMP-donnees-roles.sql"
dump() { # $1 = fichier ; reste = options
  local out="$1"; shift
  ( umask 077; poser_env; "$PGDUMP" --no-owner "$@" -f "$out" ) 2>"$out.err" \
    || { echo "jour-j: ECHEC SAUVEGARDE (pg_dump). Message :"; tail -3 "$out.err" | sed 's/^/  /'; exit 1; }
  chmod 600 "$out"; rm -f "$out.err"
}
dump "$B" --schema-only
dump "$BD" --data-only -t public.admin_users -t public.invitations
N="$(grep -c "CREATE TABLE" "$B" 2>/dev/null || true)"; N="${N:-0}"
[ "$N" -gt 40 ] || { echo "jour-j: ECHEC SAUVEGARDE SUSPECTE ($N tables, attendu plus de 40) : $B"; exit 1; }
for f in "$B" "$BD"; do
  grep -q "PostgreSQL database dump complete" "$f" || { echo "jour-j: ECHEC SAUVEGARDE INCOMPLETE (marqueur de fin absent) : $f"; exit 1; }
done
{ grep -q "public.admin_users" "$BD" && grep -q "public.invitations" "$BD"; } \
  || { echo "jour-j: ECHEC SAUVEGARDE DES DONNEES SUSPECTE (admin_users ou invitations absentes) : $BD"; exit 1; }
echo "jour-j: SAUVEGARDE OK $B ($N tables) et $BD"

# --- 5. Pre-vol (mig5) ------------------------------------------------------
if [ "$ETAPE" = mig5 ]; then
  R="$HOME/attabl-jour-j-preflight-$STAMP.txt"
  ( umask 077; pg -t -A -F ' | ' -v ON_ERROR_STOP=1 -f "$PREVOL" > "$R" 2>&1 ) \
    || { echo "jour-j: ECHEC PRE-VOL (voir $R), rien applique"; exit 1; }
  MD5="$(grep -c '^md5 ' "$R" || true)"
  TOTAL="$(awk -F ' \\| ' 'NF>=3' "$R" | wc -l | tr -d ' ')"
  { [ "${MD5:-0}" -ge 12 ] && [ "${TOTAL:-0}" -ge 24 ]; } \
    || { echo "jour-j: ECHEC PRE-VOL incomplet ($MD5 empreintes, $TOTAL lignes ; attendu 12 et 24 au moins, voir $R), rien applique"; exit 1; }
  ECART="$(awk -F ' \\| ' 'NF>=3 && $3 !~ /^information/ { split($2,v," "); split($3,e," "); if (v[1]!=e[1]) print $1 }' "$R" | wc -l | tr -d ' ')"
  [ "$ECART" = "0" ] || { echo "jour-j: ECHEC PRE-VOL ($ECART ecarts, voir $R), rien applique"; exit 1; }
  echo "jour-j: PRE-VOL OK $R"
fi

# --- 6. Application : un seul appel, tout ou rien ----------------------------
ENREG="insert into supabase_migrations.schema_migrations (version, name) values ('$V', '$NOMMIG applique ' || to_char(now() at time zone 'utc','YYYYMMDD\"T\"HH24MI'))"
if [ "$ETAPE" = proprietaire-demo ] && [ "$AVEC_MIGRATION" = 0 ]; then
  APPEL=(-f "$OPERATION")
elif [ "$ETAPE" = proprietaire-demo ]; then
  APPEL=(-c "$ENREG" -f "$FICHIER" -f "$OPERATION")
else
  APPEL=(-c "$ENREG" -f "$FICHIER")
fi
if pg -q -1 -v ON_ERROR_STOP=1 "${APPEL[@]}"; then
  echo "jour-j: $ETAPE APPLIQUEE ($V)"
else
  echo "jour-j: ECHEC $ETAPE, transaction annulee (migration ET enregistrement), base inchangee"; exit 1
fi

# --- 7. Verifications par existence : un ecart = echec ------------------------
if [ "$ETAPE" = mig5 ]; then
  ATTENDU="0|0|"
  RES_ROLE="$(pg -At -v ON_ERROR_STOP=1 -c "select count(*) from information_schema.columns where table_schema='public' and table_name='admin_users' and column_name='role'" 2>/dev/null)";
  RES_TOKEN="$(pg -At -v ON_ERROR_STOP=1 -c "select count(*) from information_schema.columns where table_schema='public' and table_name='invitations' and column_name='token'" 2>/dev/null)"
  RES_SUPER="$(pg -At -v ON_ERROR_STOP=1 -c "select count(*) from public.admin_users where is_super_admin is true and is_active and deleted_at is null" 2>/dev/null)"
  RES="$RES_ROLE|$RES_TOKEN|$RES_SUPER"
  case "$RES" in
    0\|0\|[1-9]*) echo "jour-j: verification OK (colonne role: 0, colonne token: 0, super admins vivants: ${RES##*|})" ;;
    *) echo "jour-j: ECHEC VERIFICATION apres application (lu '$RES', attendu '${ATTENDU}N' avec N >= 1). La migration EST appliquee : voir le retour arriere en tete du script"; exit 1 ;;
  esac
elif [ "$ETAPE" = proprietaire-demo ]; then
  RES="$(pg -At -v ON_ERROR_STOP=1 -c "select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('private.garder_proprietaire()')), '') || '|' || coalesce((select a.postes::text || ' actif=' || coalesce(a.is_active::text, 'null') || ' supprime=' || (a.deleted_at is not null)::text from public.admin_users a where a.id = '$ID_DEMO'), 'absente') || '|' || (select count(*) from public.admin_users o join public.tenants t on t.id = o.tenant_id where t.slug = 'atfood-demo-apple' and 'owner' = any (o.postes) and o.is_active is true and o.deleted_at is null) || '|' || (select count(*) from supabase_migrations.schema_migrations where version = '$V') as verif_demo" 2>/dev/null)"
  ATTENDU="$MD5_GARDE_APRES|{owner} actif=true supprime=false|1|1"
  [ "$RES" = "$ATTENDU" ] || { echo "jour-j: ECHEC VERIFICATION apres application (lu '$RES', attendu '$ATTENDU'). L'octroi EST applique si la transaction a abouti : comparer a la main"; exit 1; }
  echo "jour-j: verification OK ($ID_DEMO proprietaire de atfood-demo-apple, porte d'octroi en place, $V enregistree)"
else
  RES="$(pg -At -v ON_ERROR_STOP=1 -c "select coalesce((select md5(prosrc) from pg_proc where proname='refuser_argent_sans_orders_pay' limit 1),'') as verif_l3b" 2>/dev/null)"
  [ "$RES" = "$MD5_L3B_APRES" ] || { echo "jour-j: ECHEC VERIFICATION apres application (empreinte de refuser_argent_sans_orders_pay lue '$RES', attendue $MD5_L3B_APRES). La migration EST appliquee : voir le retour arriere en tete du script"; exit 1; }
  echo "jour-j: verification OK (empreinte de refuser_argent_sans_orders_pay conforme a L3-B)"
fi
echo "jour-j: TERMINE"
