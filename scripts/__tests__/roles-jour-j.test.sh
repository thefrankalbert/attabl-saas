#!/usr/bin/env bash
# scripts/roles-jour-j.sh doit REFUSER dans chaque cas dangereux et n'appliquer
# que dans le cas sain (temoin positif). Aucune base : psql, pg_dump et git sont
# remplaces par des faux qui lisent un petit etat dans un dossier temporaire.
# Chaque garde du script a son cas : supprimer une garde fait echouer un cas.
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1
SCRIPT="$PWD/scripts/roles-jour-j.sh"
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT
echec=0; total=0; reussis=0
MDP="x$(printf 'k%s' 9)Z"   # faux mot de passe construit, jamais en clair dans un fichier de test
REF=nqufpobuozrzwpeijkxt

mkdir -p "$t/bin"
cat > "$t/bin/psql" <<'SH'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$FAUX/argv.log"
printf 'PGPASSWORD=%s PGPORT=%s PGHOSTADDR=%s PGOPTIONS=%s PGPASSFILE=%s PGSYSCONFDIR=%s PGCONNECT_TIMEOUT=%s PGAPPNAME=%s\n' "${PGPASSWORD:-}" "${PGPORT:-}" "${PGHOSTADDR:-}" "${PGOPTIONS:-}" "${PGPASSFILE:-}" "${PGSYSCONFDIR:-}" "${PGCONNECT_TIMEOUT:-}" "${PGAPPNAME:-}" >> "$FAUX/env.log"
sql=""; fichier=""; fichiers=""
while [ $# -gt 0 ]; do
  case "$1" in -c) sql="$sql$2"; shift ;; -f) fichier="$2"; fichiers="$fichiers $2"; shift ;; esac
  shift
done
lire() { cat "$FAUX/$1" 2>/dev/null || printf '%s' "$2"; }
if [ -n "$fichier" ]; then
  case "$fichier" in
    *preflight*) cat "$FAUX/preflight_sortie"; exit 0 ;;
  esac
  # Application : enregistrement + migration dans une seule transaction (tout ou rien).
  v=$(printf '%s' "$sql" | sed -n "s/.*values ('\([0-9]*\)'.*/\1/p")
  [ -e "$FAUX/application_echoue" ] && exit 1
  if [ -n "$v" ]; then
    grep -q "^$v$" "$FAUX/enregistrees" && exit 1   # cle primaire
    echo "$v" >> "$FAUX/enregistrees"
  fi
  echo "$fichiers" >> "$FAUX/appliques"
  exit 0
fi
case "$sql" in
  "select 1") [ -e "$FAUX/connexion_echoue" ] && { echo "connexion refusee (simulee)" >&2; exit 2; }; echo 1 ;;
  "select to_char(now()"*) lire maintenant 202612080100 ;;
  "show server_version_num") lire server_version_num 170006 ;;
  *"information_schema.columns where table_schema='supabase_migrations'"*) lire col_name 1 ;;
  *"substring(name from"*) lire date_l3b "" ;;
  *"count(*) from supabase_migrations.schema_migrations where version="*)
    v=$(printf '%s' "$sql" | sed -n "s/.*version='\([0-9]*\)'.*/\1/p")
    [ "$(cat "$FAUX/cache_version" 2>/dev/null)" = "$v" ] && { echo 0; exit 0; }
    grep -c "^$v$" "$FAUX/enregistrees" 2>/dev/null || true ;;
  *"column_name='role'"*) cut -d'|' -f1 "$FAUX/verif_mig5" 2>/dev/null || echo 0 ;;
  *"column_name='token'"*) cut -d'|' -f2 "$FAUX/verif_mig5" 2>/dev/null || echo 0 ;;
  *"is_super_admin is true"*) cut -d'|' -f3 "$FAUX/verif_mig5" 2>/dev/null || echo 2 ;;
  *empreinte_avant*) lire empreinte_avant f73382354098a6cb8c7993325d585439 ;;
  *verif_l3b*) lire verif_l3b e8b2de97ab06ad6bd71dd232ad93d57c ;;
  *etat_demo*) lire etat_demo "{manager} actif=true supprime=false drapeau=false restaurant=atfood-demo-apple ferme=false proprietaires=0" ;;
  *empreinte_garde*) lire empreinte_garde 352e04ff301967fcb1ab9fca996572a8 ;;
  *verif_demo*) lire verif_demo "05cf8f77d2954033bc194a6c08d48ae7|{owner} actif=true supprime=false|1|1" ;;
  *) echo "inattendu" ;;
esac
exit 0
SH
cat > "$t/bin/pg_dump" <<'SH'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$FAUX/argv.log"
if [ "${1:-}" = "--version" ]; then cat "$FAUX/pgdump_version" 2>/dev/null || echo "pg_dump (PostgreSQL) 17.6"; exit 0; fi
[ -e "$FAUX/pgdump_echoue" ] && { echo "pg_dump: erreur simulee" >&2; exit 1; }
donnees=0
while [ $# -gt 0 ]; do case "$1" in -f) out="$2"; shift ;; --data-only) donnees=1 ;; esac; shift; done
: > "$out"; i=0
if [ "$donnees" = 1 ]; then
  { echo "COPY public.admin_users (id) FROM stdin;"; echo "COPY public.invitations (id) FROM stdin;"; } >> "$out"
else
  while [ "$i" -lt "$(cat "$FAUX/ntables")" ]; do echo "CREATE TABLE t$i ();" >> "$out"; i=$((i+1)); done
fi
[ -e "$FAUX/sans_marqueur" ] || echo "-- PostgreSQL database dump complete" >> "$out"
SH
cat > "$t/bin/git" <<'SH'
#!/usr/bin/env bash
case "$1" in
  rev-parse) echo "$FAUX/repo" ;;
  fetch) exit 0 ;;
  rev-list) cat "$FAUX/retard" ;;
  status) cat "$FAUX/status_sortie" ;;
  log) cat "$FAUX/log_hash" 2>/dev/null ;;
  show) cat "$FAUX/preflight_histo" ;;
  diff) exit "$(cat "$FAUX/diff_code")" ;;
esac
SH
chmod +x "$t/bin/"*

URL_DIRECTE="postgresql://postgres:${MDP}@db.${REF}.supabase.co:5432/postgres"
URL_PUB="https://${REF}.supabase.co"

# Prepare un monde ; $1 = URL de base (facultatif)
monde() {
  export FAUX="$t/etat" ROLES_JOUR_J_PG_BIN_DIRS=""
  rm -rf "${FAUX:?}" "${t:?}/home"
  mkdir -p "$FAUX/repo/supabase/migrations-differees" "$FAUX/repo/supabase/migrations" "$FAUX/repo/sub" "$t/home"
  : > "$FAUX/argv.log"; : > "$FAUX/env.log"; : > "$FAUX/appliques"; : > "$FAUX/enregistrees"; : > "$FAUX/status_sortie"
  echo 60 > "$FAUX/ntables"; echo 0 > "$FAUX/retard"; echo 0 > "$FAUX/diff_code"
  echo 202612080100 > "$FAUX/maintenant"
  echo "select 1;" > "$FAUX/repo/supabase/migrations-differees/A_DATER_roles_lot3_b_fin_interim.sql"
  echo "select 2;" > "$FAUX/repo/supabase/migrations-differees/A_DATER_retrait_admin_et_colonne_role.sql"
  echo "select 3;" > "$FAUX/repo/supabase/migrations-differees/preflight-mig5.sql"
  echo "select 4;" > "$FAUX/repo/supabase/migrations/20261205235000_octroi_proprietaire_par_operateur.sql"
  echo "select 5;" > "$FAUX/repo/supabase/migrations-differees/proprietaire-demo-atfood.sql"
  preflight_complet > "$FAUX/preflight_sortie"
  printf 'NEXT_PUBLIC_SUPABASE_URL=%s\nDATABASE_URL=%s\n' "${PUB:-$URL_PUB}" "${1:-$URL_DIRECTE}" > "$FAUX/repo/.env.local"
}
preflight_complet() { # 12 empreintes + 12 autres lignes de controle
  local i
  for i in 1 2 3 4 5 6 7 8 9 10 11 12; do echo "md5 f$i | abc | abc"; done
  for i in 1 2 3 4 5 6 7 8 9 10; do echo "section$i | 0 | 0"; done
  echo "info | 3 | information"; echo "info2 | 4 | information (a lire)"
}
# L3-B deja appliquee le jour $1 (UTC), date lue DANS la base
l3b_faite() { echo 20261206010000 >> "$FAUX/enregistrees"; echo "$1" > "$FAUX/date_l3b"; }
lancer() { # $1 = repertoire relatif, reste = arguments
  ( cd "$FAUX/repo/$1" && shift && HOME="$t/home" PATH="$t/bin:$PATH" bash "$SCRIPT" "$@" ) > "$FAUX/sortie" 2>&1
  echo $?
}
verdict() { # $1 libelle, $2 = 0 si ok
  total=$((total+1))
  if [ "$2" = 0 ]; then reussis=$((reussis+1)); echo "ok - $1"; else echo "not ok - $1"; sed 's/^/    /' "$FAUX/sortie"; echec=1; fi
}
code_est() { [ "$3" = "$2" ]; verdict "$1" $?; }                       # libelle attendu code
contient() { grep -q -- "$2" "$FAUX/sortie"; verdict "$1" $?; }        # libelle motif
absent() { ! grep -q -- "$2" "$FAUX/sortie"; verdict "$1" $?; }        # libelle motif
rien_joue() { [ ! -s "$FAUX/appliques" ]; verdict "$1" $?; }
enregistree() { grep -q "^$2$" "$FAUX/enregistrees"; verdict "$1" $?; }
non_enregistree() { ! grep -q "^$2$" "$FAUX/enregistrees"; verdict "$1" $?; }
refuse() { # libelle, motif, code ; verifie code 1 + motif + rien joue
  code_est "$1 -> code 1" 1 "$3"; contient "$1 -> motif" "$2"; rien_joue "$1 -> rien joue"
}

MIG5=202612090200; HEURE_MIG5_TOT=202612090100

# --- Dates (serveur) -------------------------------------------------------
monde; echo 202612070900 > "$FAUX/maintenant"
c=$(lancer . l3b); refuse "l3b avant la date" "REFUS l3b avant" "$c"

monde; echo $HEURE_MIG5_TOT > "$FAUX/maintenant"; l3b_faite 20261208
c=$(lancer . mig5); refuse "mig5 avant la date" "REFUS mig5 avant" "$c"

monde; echo abc > "$FAUX/maintenant"
c=$(lancer . l3b); refuse "heure serveur non numerique" "heure du serveur illisible" "$c"

# --- Version deja enregistree, concurrence ---------------------------------
monde; l3b_faite 20261207
c=$(lancer . l3b); refuse "l3b deja enregistree" "deja enregistree" "$c"

monde; echo 20261206010000 > "$FAUX/enregistrees"; echo 20261206010000 > "$FAUX/cache_version"
c=$(lancer . l3b); code_est "course (cle primaire) -> code 1" 1 "$c"; contient "course -> echec annonce" "ECHEC l3b"; rien_joue "course : rien joue"
absent "course : pas de APPLIQUEE" "APPLIQUEE"

# --- Ordre et date de L3-B lue dans la base ---------------------------------
monde; echo $MIG5 > "$FAUX/maintenant"; echo 20261208 > "$FAUX/date_l3b"
c=$(lancer . mig5); refuse "mig5 sans L3-B enregistree (date presente)" "n'est pas enregistree" "$c"

monde; echo $MIG5 > "$FAUX/maintenant"; echo 20261206010000 > "$FAUX/enregistrees"
c=$(lancer . mig5); refuse "date de L3-B illisible" "illisible" "$c"
c=$(lancer . --forcer-date mig5); refuse "date de L3-B illisible, meme avec --forcer-date" "illisible" "$c"

monde; echo $MIG5 > "$FAUX/maintenant"; l3b_faite 20261209
c=$(lancer . mig5); refuse "mig5 le meme jour que L3-B" "aujourd'hui" "$c"
c=$(lancer . --forcer-date mig5); refuse "meme jour, meme avec --forcer-date" "aujourd'hui" "$c"

monde; echo $MIG5 > "$FAUX/maintenant"; l3b_faite 20261209
mkdir -p "$t/home/.attabl-jour-j"; echo 20261201 > "$t/home/.attabl-jour-j/l3b-applique-utc"
c=$(lancer . mig5); refuse "un marqueur local ancien ne prime pas sur la base" "aujourd'hui" "$c"

monde; echo $MIG5 > "$FAUX/maintenant"; l3b_faite 20261208; echo 0 > "$FAUX/col_name"
c=$(lancer . mig5); refuse "colonne name absente" "colonne name absente" "$c"

# --- Depot -----------------------------------------------------------------
monde
c=$(lancer sub l3b); refuse "hors racine" "depuis la racine" "$c"

monde; echo 3 > "$FAUX/retard"
c=$(lancer . l3b); refuse "branche en retard" "en retard sur origin/main" "$c"

monde; echo " M supabase/migrations-differees/A_DATER_roles_lot3_b_fin_interim.sql" > "$FAUX/status_sortie"
c=$(lancer . l3b); refuse "fichier modifie ou non suivi" "arbre doit etre propre" "$c"

monde; echo 1 > "$FAUX/diff_code"
c=$(lancer . l3b); refuse "commit local sur les migrations" "differe de origin/main" "$c"

monde; echo "select 99;" > "$FAUX/repo/supabase/migrations/20261206010000_roles_lot3_b.sql"
c=$(lancer . l3b); refuse "deux fichiers qui different" "existent et different" "$c"

monde; cp "$FAUX/repo/supabase/migrations-differees/A_DATER_roles_lot3_b_fin_interim.sql" "$FAUX/repo/supabase/migrations/20261206010000_roles_lot3_b.sql"
c=$(lancer . l3b); code_est "deux fichiers identiques -> applique" 0 "$c"
grep -q "supabase/migrations/20261206010000" "$FAUX/appliques"; verdict "le fichier fusionne est celui lu" $?

monde; rm -f "$FAUX/repo/supabase/migrations-differees/A_DATER_roles_lot3_b_fin_interim.sql"
c=$(lancer . l3b); refuse "fichier introuvable" "introuvable" "$c"

# --- Base visee : production seulement -----------------------------------------
monde "postgresql://postgres:${MDP}@127.0.0.1:54322/postgres"
c=$(lancer . l3b); refuse "base locale" "ne vise la production" "$c"

monde "postgresql://postgres:${MDP}@db.autreprojetabcdefghij.supabase.co:5432/postgres"
c=$(lancer . l3b); refuse "autre projet Supabase" "ne vise la production" "$c"

PUB="https://autreprojetabcdefghij.supabase.co" monde
c=$(lancer . l3b); refuse "NEXT_PUBLIC_SUPABASE_URL d'un autre projet" "ne designe pas la production" "$c"
unset PUB

monde "postgresql://postgres.${REF}:${MDP}@aws-0-eu.pooler.supabase.com:5432/postgres"
c=$(lancer . l3b); code_est "pooler en mode session (5432) de la prod -> accepte" 0 "$c"

monde "postgresql://postgres.${REF}:${MDP}@localhost:5432/postgres"
c=$(lancer . l3b); refuse "localhost avec la reference dans l'utilisateur" "ne vise la production" "$c"

for q in "hostaddr=127.0.0.1" "hostaddr=10.0.0.5&sslmode=disable" "hostaddr=1.2.3.4;rm" "host=127.0.0.1" "service=x" "options=-c%20x" "target_session_attrs=any" "connect_timeout=abc" "application_name=a%20b" "sslmode=require&hostaddr=127.0.0.1"; do
  monde "postgresql://postgres:${MDP}@db.${REF}.supabase.co:5432/postgres?$q"
  c=$(lancer . l3b); refuse "URL avec ?$q" "adresse de base illisible" "$c"
done
monde "postgresql://postgres:${MDP}@127.0.0.1,db.${REF}.supabase.co:5432/postgres"
c=$(lancer . l3b); refuse "liste d'hotes dans l'URL" "adresse de base illisible" "$c"
monde "postgresql://postgres.${REF}:${MDP}@evil.example.com:5432/postgres"
c=$(lancer . l3b); refuse "hote quelconque avec la reference dans l'utilisateur" "ne vise la production" "$c"
monde "postgresql://postgres.${REF}:${MDP}@db.${REF}.supabase.co:5432/postgres"
c=$(lancer . l3b); refuse "hote direct avec un utilisateur de pooler" "ne vise la production" "$c"
monde "postgresql://postgres:${MDP}@aws-0-eu.pooler.supabase.com:5432/postgres"
c=$(lancer . l3b); refuse "pooler avec l'utilisateur postgres sans reference" "ne vise la production" "$c"
monde "postgresql://postgres.${REF}:${MDP}@aws-x-eu.pooler.supabase.com:5432/postgres"
c=$(lancer . l3b); refuse "hote pooler hors du motif aws-N-region" "ne vise la production" "$c"
monde "postgresql://postgres:${MDP}@db.${REF}.supabase.co:5432/autrebase"
c=$(lancer . l3b); refuse "base autre que postgres" "adresse de base illisible" "$c"
for v in PGSERVICE PGSERVICEFILE PGHOST PGHOSTADDR; do
  monde; c=$( cd "$FAUX/repo" && env "$v=quelquechose" HOME="$t/home" PATH="$t/bin:$PATH" bash "$SCRIPT" l3b > "$FAUX/sortie" 2>&1; echo $? )
  refuse "$v dans l'environnement" "$v est defini" "$c"
done
monde; c=$( cd "$FAUX/repo" && env PGOPTIONS=-cevil PGPASSFILE=/evil PGSYSCONFDIR=/evil HOME="$t/home" PATH="$t/bin:$PATH" bash "$SCRIPT" l3b > "$FAUX/sortie" 2>&1; echo $? )
code_est "autres variables PG* ignorees -> applique" 0 "$c"
! grep -q -E "PGOPTIONS=-cevil|PGPASSFILE=/evil|PGSYSCONFDIR=/evil" "$FAUX/env.log"; verdict "variables PG* retirees avant psql" $?
monde "postgresql://postgres:${MDP}@db.${REF}.supabase.co:5432/postgres?sslmode=require&connect_timeout=10&application_name=jour-j"
c=$(lancer . l3b); code_est "parametres autorises (temoin positif) -> applique" 0 "$c"
grep -q "PGCONNECT_TIMEOUT=10 PGAPPNAME=jour-j" "$FAUX/env.log"; verdict "connect_timeout et application_name transmis" $?
for m in disable allow prefer; do
  monde "postgresql://postgres:${MDP}@db.${REF}.supabase.co:5432/postgres?sslmode=$m"
  c=$(lancer . l3b); refuse "sslmode=$m" "sslmode inferieur a require" "$c"
done
monde "postgresql://postgres:${MDP}@db.${REF}.supabase.co:5432/postgres?sslmode=verify-full"
c=$(lancer . l3b); code_est "sslmode=verify-full (temoin positif) -> applique" 0 "$c"
monde; c=$(lancer . l3b); code_est "sans sslmode : require par defaut (temoin positif)" 0 "$c"

monde; touch "$FAUX/connexion_echoue"
c=$(lancer . l3b); refuse "base injoignable" "ECHEC connexion" "$c"; contient "message sur le 6543 et DATABASE_URL" "JAMAIS utilise"; contient "message du serveur affiche" "connexion refusee (simulee)"

# --- Pooler -----------------------------------------------------------------
monde "postgresql://postgres.${REF}:${MDP}@aws-0-eu.pooler.supabase.com:6543/postgres"
c=$(lancer . l3b); refuse "l3b sur pooler 6543" "pooler en mode transaction" "$c"
monde "postgresql://postgres.${REF}:${MDP}@aws-0-eu.pooler.supabase.com:6543/postgres"; echo $MIG5 > "$FAUX/maintenant"; l3b_faite 20261208
c=$(lancer . mig5); refuse "mig5 sur pooler 6543" "pooler en mode transaction" "$c"
monde "postgresql://postgres:${MDP}@db.${REF}.supabase.co:6543/postgres"
c=$(lancer . l3b); refuse "6543 sur un hote non pooler" "pooler en mode transaction" "$c"
monde "postgresql://postgres.${REF}:${MDP}@aws-0-eu.pooler.supabase.com:5433/postgres"
c=$(lancer . l3b); refuse "pooler sur un autre port" "pooler en mode transaction" "$c"

# --- Sauvegarde -------------------------------------------------------------
monde; echo 10 > "$FAUX/ntables"
c=$(lancer . l3b); refuse "sauvegarde suspecte" "SAUVEGARDE SUSPECTE" "$c"

monde; touch "$FAUX/pgdump_echoue"
c=$(lancer . l3b); refuse "pg_dump en erreur" "ECHEC SAUVEGARDE" "$c"; contient "stderr de pg_dump affiche" "erreur simulee"

monde; echo "pg_dump (PostgreSQL) 16.13" > "$FAUX/pgdump_version"
c=$(lancer . l3b); refuse "pg_dump plus ancien que le serveur" "aucun pg_dump de version 17" "$c"; contient "message de version clair" "brew install postgresql@17"

monde; touch "$FAUX/sans_marqueur"
c=$(lancer . l3b); refuse "sauvegarde sans marqueur de fin" "INCOMPLETE" "$c"

# --- Pre-vol ----------------------------------------------------------------
monde; echo $MIG5 > "$FAUX/maintenant"; l3b_faite 20261208
{ preflight_complet | sed 's/^md5 f1 | abc | abc$/md5 f1 | abc | def/'; } > "$FAUX/preflight_sortie"
c=$(lancer . mig5); refuse "pre-vol en ecart" "ECHEC PRE-VOL" "$c"

monde; echo $MIG5 > "$FAUX/maintenant"; l3b_faite 20261208; : > "$FAUX/preflight_sortie"
c=$(lancer . mig5); refuse "pre-vol vide" "PRE-VOL incomplet" "$c"

monde; echo $MIG5 > "$FAUX/maintenant"; l3b_faite 20261208; printf '%s\n' BEGIN ROLLBACK > "$FAUX/preflight_sortie"
c=$(lancer . mig5); refuse "pre-vol limite a BEGIN/ROLLBACK" "PRE-VOL incomplet" "$c"

monde; echo $MIG5 > "$FAUX/maintenant"; l3b_faite 20261208; rm -f "$FAUX/repo/supabase/migrations-differees/preflight-mig5.sql"
c=$(lancer . mig5); refuse "pre-vol supprime et absent de l'historique" "pre-vol introuvable" "$c"
echo abc123 > "$FAUX/log_hash"; preflight_complet > "$FAUX/preflight_histo"
c=$(lancer . mig5); code_est "pre-vol relu dans l'historique apres la PR jour J -> applique" 0 "$c"; contient "pre-vol historique OK" "PRE-VOL OK"

# --- Application et verifications -------------------------------------------
monde; echo "e8b2de97ab06ad6bd71dd232ad93d57c" > "$FAUX/empreinte_avant"
c=$(lancer . l3b); refuse "L3-B deja applique en fait (empreinte d'apres avant l'application)" "empreinte de refuser_argent_sans_orders_pay inattendue" "$c"

monde; echo "" > "$FAUX/empreinte_avant"
c=$(lancer . l3b); refuse "empreinte d'avant illisible" "empreinte de refuser_argent_sans_orders_pay inattendue" "$c"

monde; echo "" > "$FAUX/server_version_num"
c=$(lancer . l3b); refuse "version du serveur illisible" "version du serveur illisible" "$c"

monde; touch "$FAUX/application_echoue"
c=$(lancer . l3b); code_est "echec d'application -> code 1" 1 "$c"; contient "echec annonce" "ECHEC l3b"; rien_joue "echec : rien joue"
non_enregistree "echec : version non enregistree" 20261206010000; absent "echec : pas de TERMINE" "TERMINE"

monde; echo "e8b2de97ab06ad6bd71dd232ad93d57d" > "$FAUX/verif_l3b"
c=$(lancer . l3b); code_est "verification L3-B en echec -> code 1" 1 "$c"; contient "ECHEC VERIFICATION" "ECHEC VERIFICATION"; absent "pas de TERMINE (l3b)" "TERMINE"

monde; echo $MIG5 > "$FAUX/maintenant"; l3b_faite 20261208; echo "1|0|2" > "$FAUX/verif_mig5"
c=$(lancer . mig5); code_est "colonne role encore la -> code 1" 1 "$c"; absent "pas de TERMINE (role)" "TERMINE"
echo "0|1|2" > "$FAUX/verif_mig5"; c=$(lancer . mig5); code_est "colonne token encore la -> code 1" 1 "$c"
echo "0|0|0" > "$FAUX/verif_mig5"; c=$(lancer . mig5); code_est "aucun super admin -> code 1" 1 "$c"
echo "" > "$FAUX/verif_mig5"; c=$(lancer . mig5); code_est "verification muette -> code 1" 1 "$c"

# --- proprietaire-demo (decision du 2026-12-11) ------------------------------------
monde; echo "{manager,cashier} actif=true supprime=false drapeau=false restaurant=atfood-demo-apple ferme=false proprietaires=0" > "$FAUX/etat_demo"
c=$(lancer . proprietaire-demo); refuse "demo : postes differents de {manager}" "etat de depart inattendu" "$c"; non_enregistree "demo : postes differents, rien enregistre" 20261205235000
monde; echo "{manager} actif=false supprime=false drapeau=false restaurant=atfood-demo-apple ferme=false proprietaires=0" > "$FAUX/etat_demo"
c=$(lancer . proprietaire-demo); refuse "demo : ligne inactive" "etat de depart inattendu" "$c"
monde; echo "{manager} actif=true supprime=false drapeau=false restaurant=atfood-demo-apple ferme=false proprietaires=1" > "$FAUX/etat_demo"
c=$(lancer . proprietaire-demo); refuse "demo : un proprietaire existe deja" "etat de depart inattendu" "$c"
monde; echo "{manager} actif=true supprime=false drapeau=false restaurant=atfood-demo-apple ferme=true proprietaires=0" > "$FAUX/etat_demo"
c=$(lancer . proprietaire-demo); refuse "demo : restaurant ferme" "etat de depart inattendu" "$c"
monde; echo "absente" > "$FAUX/etat_demo"
c=$(lancer . proprietaire-demo); refuse "demo : ligne absente" "etat de depart inattendu" "$c"
monde; echo "" > "$FAUX/etat_demo"
c=$(lancer . proprietaire-demo); refuse "demo : etat illisible" "etat de depart inattendu" "$c"
monde; echo 20261206020000 >> "$FAUX/enregistrees"
c=$(lancer . proprietaire-demo); refuse "demo : MIG5 deja enregistree" "AVANT mig5" "$c"
monde; echo "abc" > "$FAUX/empreinte_garde"
c=$(lancer . proprietaire-demo); refuse "demo : corps de garder_proprietaire inconnu" "corps de garder_proprietaire inattendu" "$c"
monde; echo 20261205235000 >> "$FAUX/enregistrees"
c=$(lancer . proprietaire-demo); refuse "demo : version enregistree mais corps d'avant" "historique incoherent" "$c"
monde; echo 05cf8f77d2954033bc194a6c08d48ae7 > "$FAUX/empreinte_garde"
c=$(lancer . proprietaire-demo); refuse "demo : corps d'apres sans version enregistree" "historique incoherent" "$c"
monde; rm -f "$FAUX/repo/supabase/migrations-differees/proprietaire-demo-atfood.sql"
c=$(lancer . proprietaire-demo); refuse "demo : operation introuvable" "operation introuvable" "$c"
monde; rm -f "$FAUX/repo/supabase/migrations/20261205235000_octroi_proprietaire_par_operateur.sql"
c=$(lancer . proprietaire-demo); refuse "demo : migration introuvable" "introuvable" "$c"
monde; echo 3 > "$FAUX/retard"
c=$(lancer . proprietaire-demo); refuse "demo : branche en retard" "en retard sur origin/main" "$c"
monde "postgresql://postgres:${MDP}@127.0.0.1:54322/postgres"
c=$(lancer . proprietaire-demo); refuse "demo : base locale" "ne vise la production" "$c"
monde; touch "$FAUX/pgdump_echoue"
c=$(lancer . proprietaire-demo); refuse "demo : sauvegarde en echec" "ECHEC SAUVEGARDE" "$c"
monde; touch "$FAUX/application_echoue"
c=$(lancer . proprietaire-demo); code_est "demo : echec d'application -> code 1" 1 "$c"; rien_joue "demo : echec, rien joue"
non_enregistree "demo : echec, version non enregistree" 20261205235000; absent "demo : echec, pas de TERMINE" "TERMINE"
monde; echo "05cf8f77d2954033bc194a6c08d48ae7|{manager} actif=true supprime=false|0|1" > "$FAUX/verif_demo"
c=$(lancer . proprietaire-demo); code_est "demo : verification en ecart -> code 1" 1 "$c"; contient "demo : ECHEC VERIFICATION" "ECHEC VERIFICATION"; absent "demo : pas de TERMINE" "TERMINE"
# Temoins positifs
monde
c=$(lancer . proprietaire-demo); code_est "demo sain -> applique" 0 "$c"; contient "demo appliquee" "proprietaire-demo APPLIQUEE"; contient "demo TERMINE" "jour-j: TERMINE"
enregistree "demo : version 20261205235000 enregistree" 20261205235000
grep -q -- "-q -1 -v ON_ERROR_STOP=1 -c insert into supabase_migrations.schema_migrations (version, name) values ('20261205235000'.* -f supabase/migrations/20261205235000_octroi_proprietaire_par_operateur.sql -f supabase/migrations-differees/proprietaire-demo-atfood.sql" "$FAUX/argv.log"; verdict "demo : un seul appel psql -1 : enregistrement, porte puis octroi" $?
ls "$t"/home/attabl-backup-*-donnees-roles.sql >/dev/null 2>&1; verdict "demo : sauvegarde faite avant l'ecriture" $?
monde; echo 20261205235000 >> "$FAUX/enregistrees"; echo 05cf8f77d2954033bc194a6c08d48ae7 > "$FAUX/empreinte_garde"
c=$(lancer . proprietaire-demo); code_est "demo : porte deja en place -> operation seule" 0 "$c"; contient "demo : porte deja en place annoncee" "seule l'operation"
grep -q -- "-q -1 -v ON_ERROR_STOP=1 -f supabase/migrations-differees/proprietaire-demo-atfood.sql$" "$FAUX/argv.log"; verdict "demo : operation seule, sans enregistrement ni porte" $?
monde; echo "{owner} actif=true supprime=false drapeau=false restaurant=atfood-demo-apple ferme=false proprietaires=1" > "$FAUX/etat_demo"
c=$(lancer . proprietaire-demo); code_est "demo deja faite -> code 0" 0 "$c"; contient "demo : DEJA FAIT annonce" "DEJA FAIT"; rien_joue "demo deja faite : rien joue"
! ls "$t"/home/attabl-backup-* >/dev/null 2>&1; verdict "demo deja faite : aucune sauvegarde ni ecriture" $?

# --- Temoins positifs ----------------------------------------------------------
monde
c=$(lancer . l3b); code_est "l3b sain -> applique" 0 "$c"; contient "l3b appliquee" "l3b APPLIQUEE"; contient "TERMINE" "jour-j: TERMINE"
enregistree "version L3-B enregistree" 20261206010000
grep -q -- "-q -1 -v ON_ERROR_STOP=1 -c insert into supabase_migrations.schema_migrations (version, name) values ('20261206010000'.* -f .*A_DATER_roles_lot3_b" "$FAUX/argv.log"; verdict "un seul appel psql avec -1, ON_ERROR_STOP=1, insert puis fichier" $?
! grep -qi "on conflict" "$FAUX/argv.log"; verdict "enregistrement sans ON CONFLICT" $?
! grep -q "$MDP" "$FAUX/argv.log" "$FAUX/sortie"; verdict "mot de passe absent de argv et de la sortie" $?
grep -q "PGPASSWORD=$MDP" "$FAUX/env.log"; verdict "mot de passe passe par l'environnement" $?
contient "hote affiche" "db.${REF}.supabase.co"
f=$(ls "$t"/home/attabl-backup-*-schema.sql); d=$(ls "$t"/home/attabl-backup-*-donnees-roles.sql)
droits() { stat -c %a "$1" 2>/dev/null || stat -f %Lp "$1"; }
droits_ok() { [ "$(droits "$1")$(droits "$2")" = 600600 ]; }
droits_ok "$f" "$d"; verdict "sauvegardes en 600" $?
grep -q "COPY public.admin_users" "$d" && grep -q "COPY public.invitations" "$d"; verdict "sauvegarde des donnees admin_users et invitations" $?

monde; echo $MIG5 > "$FAUX/maintenant"; l3b_faite 20261208
c=$(lancer . mig5); code_est "mig5 sain -> applique" 0 "$c"; contient "pre-vol ok" "PRE-VOL OK"; contient "mig5 appliquee" "mig5 APPLIQUEE"; contient "TERMINE mig5" "jour-j: TERMINE"
enregistree "version MIG5 enregistree" 20261206020000

monde; echo 202612070900 > "$FAUX/maintenant"
c=$(lancer . --forcer-date l3b); code_est "--forcer-date saute le seuil de date" 0 "$c"

if [ "$echec" = 0 ]; then echo "roles-jour-j: $reussis/$total passed"; else echo "roles-jour-j: FAILED ($reussis/$total)"; exit 1; fi
