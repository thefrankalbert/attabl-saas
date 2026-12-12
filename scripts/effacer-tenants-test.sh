#!/usr/bin/env bash
#
# Effacement DEFINITIF de deux restaurants de test en production, et d'eux seuls :
#   lepicurien           (carte, tables, commandes de test et paiements, aucun membre)
#   mon-etablissement-2  (vide)
# Decision ecrite du proprietaire, 2026-12-11. JAMAIS atfood-demo-apple, JAMAIS
# __platform, jamais aucun autre restaurant : le script refuse a chaque etage.
#
# Deux etapes, une par lancement, depuis la RACINE du checkout principal juste
# apres `git pull` :
#   bash scripts/effacer-tenants-test.sh inventaire   lecture seule, rien n'est modifie
#   bash scripts/effacer-tenants-test.sh effacer      sauvegarde verifiee, puis effacement
# Reprise, seulement si l'etape `effacer` a dit que la suppression Storage a echoue :
#   bash scripts/effacer-tenants-test.sh fichiers ~/attabl-backup-<date>-fichiers.liste
#     rejoue la suppression des fichiers de cette liste (et d'elle seule), refuse
#     tout dossier d'un restaurant encore en base ; sans effet si c'est deja fait.
#
# Modele de securite : celui de scripts/roles-jour-j.sh (fonctions de connexion
# recopiees a l'identique, ce script-la ne se source pas : il s'execute) :
#   - refus hors de la racine du depot, si la branche est en retard sur
#     origin/main, ou si scripts/effacer-tenants-test* differe de origin/main ;
#   - connexion lue dans .env.local SANS le sourcer, jamais affichee, mot de
#     passe jamais en ligne de commande ; refus de tout ce qui n'est pas la
#     production (nqufpobuozrzwpeijkxt, recoupee avec NEXT_PUBLIC_SUPABASE_URL) ;
#   - sortie grep-friendly : lignes `effacer-tenants: ...` ; rapport complet
#     (fichier en 600) dans $HOME/attabl-effacement-<date>-<etape>.txt.
#
# Etape `effacer`, dans l'ordre, arret a la premiere anomalie :
#   1. inventaire (memes requetes que l'etape 1) et refus si une ligne d'un autre
#      restaurant est liee aux restaurants vises (cle etrangere ou adresse de fichier) ;
#   2. sauvegarde COMPLETE (pg_dump --format=custom : schema, donnees, droits) ;
#   3. restauration de cette sauvegarde dans une base Docker jetable par la
#      procedure de la sauvegarde nocturne (scripts/sauvegarde/restaurer-et-verifier.sh,
#      memes images que .github/workflows/sauvegarde.yml) : chaque table doit
#      revenir avec le meme nombre de lignes. Refus sinon ;
#   4. copie locale des fichiers Storage des deux restaurants ;
#   5. UNE transaction en repeatable read (scripts/effacer-tenants-test/effacer.sql) :
#      gardes (exactement les 2 ids attendus, aucun protege, aucune ligne d'un
#      autre restaurant liee, memes comptes ET memes empreintes de lignes pour
#      tous les autres restaurants avant et apres, sinon ROLLBACK). Aucun
#      declencheur desactive ; les declencheurs differes sont forces avant la garde ;
#   6. fichiers Storage effaces par l'API Storage officielle (cle service lue dans
#      .env.local, passee a curl par l'entree standard, jamais affichee) ;
#   7. verifications : restaurants absents, comptes identiques, plus aucun
#      fichier vise, fichiers des autres dossiers intacts, controle 9 du pre-vol
#      MIG5 = __platform seul (atfood-demo-apple a un proprietaire depuis
#      l'etape proprietaire-demo) ; residus conserves listes.
# Les comptes de connexion (auth.users) ne sont PAS effaces : hors decision,
# l'inventaire les liste.
#
# MODE TEST : --banc-test vise un banc LOCAL, jamais la production : adresse
# EFFACER_BANC_URL obligatoirement postgresql://<u>:<mdp>@127.0.0.1|localhost:55xxx/postgres,
# Storage EFFACER_BANC_STORAGE obligatoirement http://127.0.0.1|localhost:55xxx,
# cle EFFACER_BANC_CLE ; EFFACER_BANC_CIBLES remplace les deux slugs (tests de
# refus). Il saute les controles du depot et de .env.local, rien d'autre.
#
# RETOUR ARRIERE : JAMAIS de restauration de la sauvegarde ENTIERE sur la production
# (elle effacerait tout ce qui a ete ecrit depuis). Restauration SELECTIVE des
# lignes des deux restaurants depuis ~/attabl-backup-<date>-avant-effacement.dump
# (pg_restore vers une base jetable, puis copie des seules lignes voulues) et
# fichiers dans ~/attabl-backup-<date>-fichiers/<bucket>/<chemin>.
set -uo pipefail

REF_PROD=nqufpobuozrzwpeijkxt
CIBLES=(lepicurien mon-etablissement-2)
PROTEGES=(atfood-demo-apple __platform)
CONTROLE9_ATTENDU="__platform"

refus() { echo "effacer-tenants: REFUS $*"; exit 1; }
echec() { echo "effacer-tenants: ECHEC $*"; exit 1; }
usage() { echo "usage: bash scripts/effacer-tenants-test.sh [--banc-test] inventaire|effacer|fichiers <liste>"; exit 2; }

ETAPE=""; BANC=0; LISTE_REPRISE=""
for a in "$@"; do
  case "$a" in
    inventaire|effacer|fichiers) [ -z "$ETAPE" ] || usage; ETAPE="$a" ;;
    --banc-test) BANC=1 ;;
    *) { [ "$ETAPE" = fichiers ] && [ -z "$LISTE_REPRISE" ]; } || usage; LISTE_REPRISE="$a" ;;
  esac
done
[ -n "$ETAPE" ] || usage
if [ "$ETAPE" = fichiers ]; then
  [ -n "$LISTE_REPRISE" ] || usage
  [ -f "$LISTE_REPRISE" ] && [ -r "$LISTE_REPRISE" ] || { echo "effacer-tenants: REFUS liste illisible : $LISTE_REPRISE"; exit 1; }
  LISTE_REPRISE="$(cd "$(dirname "$LISTE_REPRISE")" && pwd -P)/$(basename "$LISTE_REPRISE")"
fi

SCRIPTS="$(cd "$(dirname "$0")" && pwd -P)"
SQL="$SCRIPTS/effacer-tenants-test"

# --- 1. Cibles ---------------------------------------------------------------
if [ "$BANC" = 1 ] && [ -n "${EFFACER_BANC_CIBLES:-}" ]; then
  read -r -a CIBLES <<< "$EFFACER_BANC_CIBLES"
fi
[ "${#CIBLES[@]}" = 2 ] && [ "${CIBLES[0]}" != "${CIBLES[1]}" ] || refus "il faut exactement deux slugs distincts (lu : ${CIBLES[*]})"
for c in "${CIBLES[@]}"; do
  case "$c" in ""|*[!a-z0-9_-]*) refus "slug illisible : '$c'" ;; esac
  for p in "${PROTEGES[@]}"; do [ "$c" = "$p" ] && refus "slug protege dans la cible : $c"; done
done

# --- 2. Depot et connexion -----------------------------------------------------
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
# psql n'interpole les variables (-v) que dans un fichier ou l'entree standard, pas avec -c.
pgq() { local q="$1"; shift; printf '%s\n' "$q" | pg "$@" -f -; }
decoder_mdp() { printf '%b' "$(printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/%\([0-9A-Fa-f][0-9A-Fa-f]\)/\\x\1/g')"; }
command -v psql >/dev/null 2>&1 || refus "psql introuvable"
command -v jq >/dev/null 2>&1 || refus "jq introuvable (brew install jq)"
command -v curl >/dev/null 2>&1 || refus "curl introuvable"

if [ "$BANC" = 1 ]; then
  # Banc : hote local et port 55xxx seulement, la production est inatteignable.
  U="${EFFACER_BANC_URL:-}"
  [[ "$U" =~ ^postgresql://([a-z_]+):([^@/]+)@(127\.0\.0\.1|localhost):(55[0-9][0-9][0-9])/postgres$ ]] \
    || refus "--banc-test : EFFACER_BANC_URL doit etre postgresql://<u>:<mdp>@127.0.0.1:55xxx/postgres (banc local seulement)"
  PGU="${BASH_REMATCH[1]}"; PGW="$(decoder_mdp "${BASH_REMATCH[2]}")"; PGH="${BASH_REMATCH[3]}"; PGP="${BASH_REMATCH[4]}"; PGD=postgres; PGS=disable
  SUPA="${EFFACER_BANC_STORAGE:-}"
  [[ "$SUPA" =~ ^http://(127\.0\.0\.1|localhost):55[0-9][0-9][0-9]$ ]] \
    || refus "--banc-test : EFFACER_BANC_STORAGE doit etre http://127.0.0.1:55xxx (banc local seulement)"
  CLE="${EFFACER_BANC_CLE:-}"; [ -n "$CLE" ] || refus "--banc-test : EFFACER_BANC_CLE vide"
  RACINE="$(cd "$SCRIPTS/.." && pwd -P)"
  pg -At -c "select 1" >/dev/null 2>&1 || echec "banc injoignable"
  echo "effacer-tenants: BANC DE TEST $PGH:$PGP (pas la production)"
else
  RACINE="$(git rev-parse --show-toplevel 2>/dev/null)" || refus "pas dans un depot git"
  [ "$(pwd -P)" = "$(cd "$RACINE" && pwd -P)" ] || refus "a lancer depuis la racine du depot (cd $RACINE)"
  git fetch -q origin || echec "git fetch"
  RETARD="$(git rev-list --count HEAD..origin/main 2>/dev/null || echo erreur)"
  [ "$RETARD" = "0" ] || refus "la branche courante est en retard sur origin/main ($RETARD commits) : git pull d'abord"
  LUS=(scripts/effacer-tenants-test.sh scripts/effacer-tenants-test scripts/sauvegarde)
  [ -z "$(git status --porcelain -- "${LUS[@]}" 2>/dev/null)" ] || refus "modification ou fichier non suivi dans les scripts d'effacement : l'arbre doit etre propre"
  git diff --quiet origin/main -- "${LUS[@]}" || refus "les scripts d'effacement different de origin/main : seuls ceux de origin/main sont executes"

  [ -f .env.local ] || refus ".env.local introuvable a la racine"
  extract_env() {
    local brut
    brut="$(sed -n "s/^[[:space:]]*\(export[[:space:]]\{1,\}\)\{0,1\}$1=//p" .env.local | head -1 | tr -d '\r')"
    case "$brut" in
      \"*|\'*) printf '%s' "$brut" | sed -e 's/^["'"'"']//' -e 's/["'"'"'].*$//' ;;
      *) printf '%s' "$brut" | sed -e 's/[[:space:]]\{1,\}#.*$//' -e 's/[[:space:]]*$//' ;;
    esac
  }
  SUPA="$(extract_env NEXT_PUBLIC_SUPABASE_URL)"; SUPA="${SUPA%/}"
  [ "$SUPA" = "https://$REF_PROD.supabase.co" ] || refus "NEXT_PUBLIC_SUPABASE_URL de .env.local ne designe pas la production ($REF_PROD)"
  CLE="$(extract_env SUPABASE_SERVICE_ROLE_KEY)"
  # Cle service : nouveau format sb_secret_, ou JWT dont le role est service_role sur la prod.
  case "$CLE" in
    sb_secret_*) ;;
    *.*.*)
      CHARGE="$(printf '%s' "$CLE" | cut -d. -f2 | tr '_-' '/+')"
      while [ $(( ${#CHARGE} % 4 )) -ne 0 ]; do CHARGE="$CHARGE="; done
      CHARGE="$(printf '%s' "$CHARGE" | base64 -d 2>/dev/null)"
      [ "$(printf '%s' "$CHARGE" | jq -r '.role + "|" + .ref' 2>/dev/null)" = "service_role|$REF_PROD" ] \
        || refus "SUPABASE_SERVICE_ROLE_KEY de .env.local n'est pas une cle service de la production" ;;
    *) refus "SUPABASE_SERVICE_ROLE_KEY absente ou illisible dans .env.local" ;;
  esac

  analyser() { # $1 = URL ; remplit PGH PGP PGU PGD PGW PGS PGT PGA (copie de roles-jour-j.sh)
    local u="$1" reste infos hote_port base requete param cle val
    reste="${u#*://}"
    requete=""; case "$reste" in *\?*) requete="${reste#*\?}"; reste="${reste%%\?*}" ;; esac
    infos="${reste%@*}"; hote_port="${reste##*@}"
    [ "$infos" = "$reste" ] && return 1
    PGU="${infos%%:*}"; PGW="$(decoder_mdp "${infos#*:}")"
    base="${hote_port#*/}"; [ "$base" = "$hote_port" ] && base="postgres"
    hote_port="${hote_port%%/*}"
    case "$hote_port" in *,*) ILLISIBLE=1; return 1 ;; esac
    PGH="${hote_port%%:*}"; PGP="${hote_port#*:}"; [ "$PGP" = "$hote_port" ] && PGP=5432
    PGD="$base"
    [ "$PGD" = "postgres" ] || { ILLISIBLE=1; return 1; }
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
    if [ "$PGP" != "5432" ]; then POOLER_REFUSE=1; continue; fi
    if pg -At -c "select 1" >/dev/null 2>"$ERRCO"; then CONNECTE=1; break; fi
  done
  if [ "$CONNECTE" = 0 ]; then
    [ "$POOLER_REFUSE" = 1 ] && { rm -f "$ERRCO"; refus "pooler en mode transaction (6543) ou hors port 5432 : mettre l'adresse directe ou le pooler en mode session (5432) dans DATABASE_URL"; }
    [ "$SSL_FAIBLE" = 1 ] && { rm -f "$ERRCO"; refus "sslmode inferieur a require dans .env.local : chiffrement obligatoire"; }
    [ "$ILLISIBLE" = 1 ] && { rm -f "$ERRCO"; refus "adresse de base illisible dans .env.local (forme inattendue)"; }
    [ "$HORS_PROD" = 1 ] && { rm -f "$ERRCO"; refus "aucune adresse de .env.local ne vise la production ($REF_PROD) : base locale, staging ou autre projet refuses"; }
    echo "effacer-tenants: ECHEC connexion a la base impossible. Message du serveur :"; tail -2 "$ERRCO" | sed 's/^/  /'
    rm -f "$ERRCO"; exit 1
  fi
  rm -f "$ERRCO"
  echo "effacer-tenants: base $PGH"
fi

# --- 3. Rapport --------------------------------------------------------------
STAMP="$(date -u +%Y%m%d-%H%M%S)"
RAPPORT="$HOME/attabl-effacement-$STAMP-$ETAPE.txt"
( umask 077; : > "$RAPPORT" ) || echec "rapport impossible a creer : $RAPPORT"
exec > >(tee -a "$RAPPORT") 2>&1
echo "effacer-tenants: rapport $RAPPORT"

# --- Outils Storage (API officielle, cle par l'entree standard de curl) -----------
cle_curl() { printf 'header = "apikey: %s"\nheader = "Authorization: Bearer %s"\n' "$CLE" "$CLE"; }
uri() { jq -rn --arg c "$1" '$c | split("/") | map(@uri) | join("/")'; }
# Fichiers HORS des dossiers vises, crees avant l'instant $2 : ce compte ne doit
# pas bouger pendant la suppression (une suppression qui deborderait le verrait).
compte_autres() { # $1 = dossiers '{...}' ; $2 = instant
  pgq "select count(*) from storage.objects where not (split_part(name, '/', 1) = any(:'dossiers'::text[])) and created_at <= :'t0'::timestamptz" \
    -At -v ON_ERROR_STOP=1 -v dossiers="$1" -v t0="$2" 2>/dev/null
}
# Supprime par l'API les fichiers d'une liste bucket<TAB>nom. Sans effet sur un
# fichier deja absent : relancer est sans danger.
supprimer_fichiers() { # $1 = liste
  local tmp b lot corps rep
  tmp="$(mktemp -d)"
  cut -f1 "$1" | sort -u > "$tmp/buckets"
  while read -r b; do
    awk -F '\t' -v b="$b" '$1 == b { print $2 }' "$1" | split -l 100 - "$tmp/lot-"
    for lot in "$tmp"/lot-*; do
      corps="$(jq -Rn '{prefixes: [inputs]}' < "$lot")"; rm -f "$lot"
      rep="$(cle_curl | curl -sS --fail --retry 3 -K - -X DELETE -H 'Content-Type: application/json' \
        --data-binary "$corps" "$SUPA/storage/v1/object/$(uri "$b")")" || { rm -rf "$tmp"; return 1; }
      echo "effacer-tenants: Storage $b : $(printf '%s' "$rep" | jq 'length' 2>/dev/null || echo '?') fichier(s) supprime(s)"
    done
  done < "$tmp/buckets"
  rm -rf "$tmp"
}
# Suppression + controles : plus rien dans les dossiers vises, rien ne bouge ailleurs.
supprimer_et_verifier() { # $1 = liste ; $2 = dossiers '{...}'
  local t0 avant apres reste
  t0="$(pg -At -c "select now()" 2>/dev/null)"; avant="$(compte_autres "$2" "$t0")"
  [ -n "$t0" ] && [ -n "$avant" ] || { echo "effacer-tenants: ECHEC lecture de storage.objects impossible avant suppression"; return 1; }
  if [ "$(grep -c . "$1" || true)" -gt 0 ]; then
    supprimer_fichiers "$1" || { echo "effacer-tenants: ECHEC suppression Storage refusee par l'API"; return 1; }
  fi
  reste="$(pgq "select count(*) from storage.objects where split_part(name, '/', 1) = any(:'dossiers'::text[])" -At -v dossiers="$2" 2>/dev/null)"
  [ "$reste" = 0 ] || { echo "effacer-tenants: ECHEC VERIFICATION Storage : ${reste:-?} fichier(s) encore presents dans les dossiers vises"; return 1; }
  apres="$(compte_autres "$2" "$t0")"
  [ "$apres" = "$avant" ] || { echo "effacer-tenants: ECHEC VERIFICATION Storage : fichiers des AUTRES dossiers $avant avant, ${apres:-?} apres. A examiner, ne rien restaurer en bloc"; return 1; }
  echo "effacer-tenants: verification Storage OK (0 fichier restant dans les dossiers vises, $avant fichier(s) des autres dossiers intacts)"
}

# --- Etape fichiers : reprise de la seule suppression Storage ---------------------
if [ "$ETAPE" = fichiers ]; then
  echo "effacer-tenants: reprise des fichiers de $LISTE_REPRISE"
  grep -v -q -E $'^[^\t]+\t[^\t]+$' "$LISTE_REPRISE" && refus "liste mal formee (attendu : bucket<TAB>nom par ligne)"
  # Les 2 identifiants effaces, ecrits par l'etape `effacer` a cote de la liste :
  # un identifiant d'un AUTRE restaurant absent de la base (efface plus tot) est refuse.
  IDS_FICHIER="$LISTE_REPRISE.ids"
  [ -f "$IDS_FICHIER" ] || refus "$IDS_FICHIER introuvable : seule une liste ecrite par l'etape effacer est acceptee"
  UUID_RE='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  { [ "$(grep -c . "$IDS_FICHIER" || true)" = 2 ] && ! grep -v -q -E "$UUID_RE" "$IDS_FICHIER"; } \
    || refus "$IDS_FICHIER illisible (attendu : les 2 identifiants effaces, un par ligne)"
  DOSS_LISTE="$(cut -f2 "$LISTE_REPRISE" | cut -d/ -f1 | sort -u)"
  while read -r d; do
    [ -n "$d" ] || continue
    [ "$d" = "${CIBLES[0]}" ] || [ "$d" = "${CIBLES[1]}" ] || grep -q -x -F -- "$d" "$IDS_FICHIER" \
      || refus "dossier '$d' : ni un des deux slugs vises ni un des deux identifiants effaces ($IDS_FICHIER)"
  done <<< "$DOSS_LISTE"
  DOSSIERS="{$(printf '%s\n' "$DOSS_LISTE" | grep . | paste -sd, -)}"
  VIVANTS="$(pgq "select string_agg(slug, ',' order by slug) from public.tenants where id::text = any(:'dossiers'::text[]) or slug = any(:'dossiers'::text[])" \
    -At -v ON_ERROR_STOP=1 -v dossiers="$DOSSIERS" 2>&1)" || echec "lecture des restaurants : $VIVANTS"
  [ -z "$VIVANTS" ] || refus "la liste vise des dossiers de restaurant(s) encore en base ($VIVANTS) : rien supprime"
  echo "effacer-tenants: $(grep -c . "$LISTE_REPRISE" || true) fichier(s) liste(s) dans les dossiers $DOSSIERS (aucun restaurant en base)"
  supprimer_et_verifier "$LISTE_REPRISE" "$DOSSIERS" || exit 1
  echo "effacer-tenants: FICHIERS TERMINE"; exit 0
fi

# --- 4. Resolution des slugs (et rien d'autre) ---------------------------------
SLUGS="{${CIBLES[0]},${CIBLES[1]}}"
RESOLU="$(pgq "select id, slug from public.tenants where slug = any(:'slugs'::text[]) order by slug" -At -F ' ' -v ON_ERROR_STOP=1 -v slugs="$SLUGS" 2>&1)" || echec "lecture des restaurants : $RESOLU"
[ "$(printf '%s\n' "$RESOLU" | grep -c .)" = 2 ] || refus "les slugs ${CIBLES[*]} ne designent pas exactement deux restaurants (lu : $(printf '%s' "$RESOLU" | tr '\n' ';'))"
IDS="{$(printf '%s\n' "$RESOLU" | cut -d' ' -f1 | paste -sd, -)}"
DOSSIERS="{$(printf '%s\n' "$RESOLU" | cut -d' ' -f1 | paste -sd, -),${CIBLES[0]},${CIBLES[1]}}"
printf '%s\n' "$RESOLU" | sed 's/^/effacer-tenants: cible /'

# --- 5. Inventaire (lecture seule) ---------------------------------------------
INV="$(mktemp)"; trap 'rm -f "$INV"' EXIT
pg -v ON_ERROR_STOP=1 -v ids="$IDS" -v slugs="$SLUGS" -v dossiers="$DOSSIERS" -f "$SQL/inventaire.sql" > "$INV" 2>&1 \
  || { cat "$INV"; echec "inventaire en erreur (voir ci-dessus), rien modifie"; }
cat "$INV"
controle() { sed -n "s/^ *controle: $1 \([0-9][0-9]*\) *$/\1/p" "$INV" | head -1; }
[ "$(controle cibles_resolues)" = 2 ] || refus "inventaire : cibles_resolues different de 2"
[ "$(controle cibles_protegees)" = 0 ] || refus "inventaire : un restaurant protege est concerne"
N_REFS="$(controle references_autres_restaurants)"; N_LIENS="$(controle fichiers_cites_ailleurs)"; N_BLOC="$(controle blocages_sans_cascade)"
echo "effacer-tenants: lignes d'autres restaurants liees : ${N_REFS:-?} ; fichiers cites ailleurs : ${N_LIENS:-?} ; lignes visees par une cle sans cascade : ${N_BLOC:-?}"
if [ "$ETAPE" = inventaire ]; then
  echo "effacer-tenants: INVENTAIRE TERMINE (lecture seule, rien modifie)"; exit 0
fi
[ "$N_REFS" = 0 ] || refus "des lignes d'autres restaurants sont liees aux restaurants vises (voir l'inventaire) : rien efface"
[ "$N_LIENS" = 0 ] || refus "des lignes d'autres restaurants citent des fichiers des restaurants vises (voir l'inventaire) : rien efface"

# --- 6. Sauvegarde complete ----------------------------------------------------
SRV_MAJEUR="$(pg -At -c "show server_version_num" 2>/dev/null)"; SRV_MAJEUR=$(( ${SRV_MAJEUR:-0} / 10000 ))
[ "$SRV_MAJEUR" -gt 0 ] || refus "version du serveur illisible : sauvegarde impossible"
PGDUMP=""; PGRESTORE=""; VUS=""
DIRS="${EFFACER_PG_BIN_DIRS-/opt/homebrew/opt/postgresql@17/bin /opt/homebrew/opt/postgresql@18/bin /usr/local/opt/postgresql@17/bin /usr/local/opt/postgresql@18/bin}"
for cand in $(for d in $DIRS; do [ -x "$d/pg_dump" ] && echo "$d/pg_dump"; done) "$(command -v pg_dump || true)"; do
  [ -n "$cand" ] || continue
  maj="$("$cand" --version 2>/dev/null | sed -n 's/^[^0-9]*\([0-9][0-9]*\)\..*/\1/p')"
  VUS="$VUS ${maj:-?}"
  if [ -n "$maj" ] && [ "$maj" -ge "$SRV_MAJEUR" ] && [ -x "$(dirname "$cand")/pg_restore" ]; then
    PGDUMP="$cand"; PGRESTORE="$(dirname "$cand")/pg_restore"; break
  fi
done
[ -n "$PGDUMP" ] || refus "aucun pg_dump de version $SRV_MAJEUR ou plus (trouves :${VUS:- aucun}). Installer : brew install postgresql@$SRV_MAJEUR"
{ command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; } || refus "Docker n'est pas demarre : la verification par restauration est obligatoire (ouvrir Docker Desktop)"
[ ! -e "$RACINE/out" ] || refus "$RACINE/out existe deja : la verification de restauration l'utilise, le deplacer d'abord"

DUMP="$HOME/attabl-backup-$STAMP-avant-effacement.dump"
( umask 077; : > "$DUMP.err" ) || echec "fichier d'erreur de sauvegarde impossible a creer"
( umask 077; poser_env; "$PGDUMP" --format=custom -f "$DUMP" ) 2>"$DUMP.err" \
  || { echo "effacer-tenants: ECHEC SAUVEGARDE (pg_dump). Message :"; tail -3 "$DUMP.err" | sed 's/^/  /'; exit 1; }
chmod 600 "$DUMP"; rm -f "$DUMP.err"
NDATA="$("$PGRESTORE" --list "$DUMP" 2>/dev/null | grep -c ' TABLE DATA ' || true)"
[ "${NDATA:-0}" -gt 40 ] || echec "SAUVEGARDE SUSPECTE ($NDATA tables de donnees, attendu plus de 40) : $DUMP"
echo "effacer-tenants: SAUVEGARDE $DUMP ($NDATA tables de donnees)"

# --- 7. Verification par restauration (procedure de la sauvegarde nocturne) ------
IMG_CLIENT="$(sed -n 's/^ *PG_IMAGE: *\(postgres:[^ ]*@sha256:[0-9a-f]*\) *$/\1/p' "$RACINE/.github/workflows/sauvegarde.yml" | head -1)"
IMG_CIBLE="$(sed -n 's/^ *image: *\(supabase\/postgres:[^ ]*@sha256:[0-9a-f]*\) *$/\1/p' "$RACINE/.github/workflows/sauvegarde.yml" | head -1)"
{ [ -n "$IMG_CLIENT" ] && [ -n "$IMG_CIBLE" ]; } || refus "images Docker introuvables dans .github/workflows/sauvegarde.yml"
NOM="attabl-effacement-$STAMP-$$"; MDPJ="$(openssl rand -hex 16)"
nettoyer() {
  docker rm -f "$NOM" >/dev/null 2>&1; docker network rm "$NOM" >/dev/null 2>&1
  rm -rf "$RACINE/out"; rm -f "$INV"
}
trap nettoyer EXIT
docker network create "$NOM" >/dev/null || echec "docker network create"
docker run -d --name "$NOM" --network "$NOM" -e POSTGRES_PASSWORD="$MDPJ" "$IMG_CIBLE" >/dev/null || echec "base jetable impossible a demarrer ($IMG_CIBLE)"
PRET=0
for _ in $(seq 90); do docker exec "$NOM" pg_isready -U postgres -h localhost >/dev/null 2>&1 && { PRET=1; break; }; sleep 2; done
[ "$PRET" = 1 ] || echec "base jetable pas prete apres 3 minutes"
( umask 077; mkdir "$RACINE/out" && cp "$DUMP" "$RACINE/out/prod.dump" ) || echec "copie de la sauvegarde vers out/"
RESTO="$(TARGET_URL="postgresql://supabase_admin:$MDPJ@$NOM:5432/postgres" PG_IMAGE="$IMG_CLIENT" PG_NETWORK="$NOM" \
  bash "$SCRIPTS/sauvegarde/restaurer-et-verifier.sh" 2>&1)"
printf '%s\n' "$RESTO" | sed 's/^/  /'
printf '%s\n' "$RESTO" | grep -q '^restauration: OK' \
  || echec "VERIFICATION DE LA SAUVEGARDE : la restauration ne retrouve pas toutes les lignes, rien efface ($DUMP)"
echo "effacer-tenants: SAUVEGARDE VERIFIEE par restauration complete"
nettoyer; trap 'rm -f "$INV"' EXIT

# --- 8. Copie locale des fichiers Storage ---------------------------------------
LISTE="$HOME/attabl-backup-$STAMP-fichiers.liste"
( umask 077; pgq "select bucket_id, name from storage.objects where split_part(name, '/', 1) = any(:'dossiers'::text[]) order by 1, 2" \
    -At -F "$(printf '\t')" -v ON_ERROR_STOP=1 -v dossiers="$DOSSIERS" > "$LISTE" ) \
  || echec "liste des fichiers Storage illisible, rien efface"
( umask 077; printf '%s\n' "$RESOLU" | cut -d' ' -f1 > "$LISTE.ids" ) || echec "liste des identifiants impossible a ecrire, rien efface"
NFICH="$(grep -c . "$LISTE" || true)"
COPIE="$HOME/attabl-backup-$STAMP-fichiers"
while IFS="$(printf '\t')" read -r b chemin; do
  [ -n "$chemin" ] || continue
  ( umask 077; mkdir -p "$COPIE/$b/$(dirname "$chemin")" )
  cle_curl | curl -sS --fail --retry 3 -K - -o "$COPIE/$b/$chemin" "$SUPA/storage/v1/object/$(uri "$b")/$(uri "$chemin")" \
    || echec "copie du fichier $b/$chemin impossible, rien efface"
done < "$LISTE"
NCOPIE="$( [ -d "$COPIE" ] && find "$COPIE" -type f | wc -l | tr -d ' ' || echo 0)"
[ "$NCOPIE" = "$NFICH" ] || echec "fichiers copies $NCOPIE sur $NFICH, rien efface"
echo "effacer-tenants: FICHIERS COPIES $NFICH dans $COPIE"

# --- 9. Effacement en base : une transaction -------------------------------------
SORTIE="$(pg -v ON_ERROR_STOP=1 -v ids="$IDS" -v slugs="$SLUGS" -v dossiers="$DOSSIERS" -f "$SQL/effacer.sql" 2>&1)"; CODE=$?
printf '%s\n' "$SORTIE"
if ! printf '%s\n' "$SORTIE" | grep -q '^effacer: TRANSACTION VALIDEE'; then
  echo "effacer-tenants: ECHEC transaction annulee (garde ou declencheur), RIEN efface en base ni dans Storage"; exit 1
fi
if [ "$CODE" != 0 ]; then
  echo "effacer-tenants: ECHEC VERIFICATION apres COMMIT (voir ci-dessus). L'effacement EST fait."
  echo "effacer-tenants: NE PAS restaurer la sauvegarde entiere : elle effacerait tout ce qui a ete ecrit depuis. La garde 3 a prouve, dans la transaction, que les autres restaurants etaient intacts au COMMIT."
  echo "effacer-tenants: fichiers Storage NON supprimes. Envoyer ce rapport ($RAPPORT) avant toute autre action."
  exit 1
fi
if printf '%s\n' "$SORTIE" | grep -q '^effacer: AVERTISSEMENT'; then
  echo "effacer-tenants: AVERTISSEMENT comptes relus apres COMMIT differents (voir la ligne effacer: AVERTISSEMENT). C'est l'activite normale de la production pendant l'effacement : la garde 3 a prouve l'invariance dans la transaction. NE PAS restaurer la sauvegarde entiere."
fi
echo "effacer-tenants: BASE EFFACEE (2 restaurants)"

# --- 10. Fichiers Storage : API officielle --------------------------------------
supprimer_et_verifier "$LISTE" "$DOSSIERS" \
  || echec "la base EST effacee, les fichiers pas tous. Reprendre SEULEMENT les fichiers : bash scripts/effacer-tenants-test.sh fichiers $LISTE"

# --- 11. Controle 9 ---------------------------------------------------------------
C9="$(printf '%s\n' "$SORTIE" | sed -n 's/^effacer: restaurants vivants sans proprietaire actif = //p' | tail -1)"
[ "$C9" = "$CONTROLE9_ATTENDU" ] || echec "VERIFICATION controle 9 : restaurants vivants sans proprietaire actif = '$C9', attendu '$CONTROLE9_ATTENDU'. L'effacement EST fait"
echo "effacer-tenants: controle 9 OK ($C9)"
printf '%s\n' "$SORTIE" | sed -n 's/^effacer: residus conserves = /effacer-tenants: RESIDUS CONSERVES (par construction) : /p' | tail -1
echo "effacer-tenants: TERMINE"
