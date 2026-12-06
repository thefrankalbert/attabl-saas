#!/usr/bin/env bash
# scripts/roles-jour-j.sh doit REFUSER dans chaque cas dangereux et n'appliquer
# que dans le cas sain (temoin positif). Aucune base : psql, pg_dump et git sont
# remplaces par des faux qui lisent un petit etat dans un dossier temporaire.
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1
SCRIPT="$PWD/scripts/roles-jour-j.sh"
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT
echec=0; total=0; reussis=0
MDP="x$(printf 'k%s' 9)Z"   # faux mot de passe construit, jamais en clair dans un fichier de test

mkdir -p "$t/bin"
cat > "$t/bin/psql" <<'SH'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$FAUX/argv.log"
printf 'PGPASSWORD=%s PGPORT=%s\n' "${PGPASSWORD:-}" "${PGPORT:-}" >> "$FAUX/env.log"
sql=""; fichier=""
while [ $# -gt 0 ]; do
  case "$1" in -c) sql="$2"; shift ;; -f) fichier="$2"; shift ;; esac
  shift
done
if [ -n "$fichier" ]; then
  case "$fichier" in
    *preflight*) cat "$FAUX/preflight_sortie"; exit 0 ;;
    *) echo "$fichier" >> "$FAUX/appliques"; [ -e "$FAUX/application_echoue" ] && exit 1; exit 0 ;;
  esac
fi
case "$sql" in
  "select 1") echo 1 ;;
  *pg_xact_commit_timestamp*) cat "$FAUX/date_commit_l3b" 2>/dev/null || true ;;
  *"count(*) from supabase_migrations.schema_migrations where version="*)
    v=$(printf '%s' "$sql" | sed -n "s/.*version='\([0-9]*\)'.*/\1/p")
    grep -c "^$v$" "$FAUX/enregistrees" 2>/dev/null || true ;;
  insert*) v=$(printf '%s' "$sql" | sed -n "s/.*values ('\([0-9]*\)').*/\1/p"); echo "$v" >> "$FAUX/enregistrees" ;;
  *) echo "verif" ;;
esac
exit 0
SH
cat > "$t/bin/pg_dump" <<'SH'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$FAUX/argv.log"
while [ $# -gt 0 ]; do [ "$1" = "-f" ] && out="$2"; shift; done
: > "$out"; i=0
while [ "$i" -lt "$(cat "$FAUX/ntables")" ]; do echo "CREATE TABLE t$i ();" >> "$out"; i=$((i+1)); done
SH
cat > "$t/bin/git" <<'SH'
#!/usr/bin/env bash
case "$1" in
  rev-parse) echo "$FAUX/repo" ;;
  fetch) exit 0 ;;
  rev-list) cat "$FAUX/retard" ;;
esac
SH
chmod +x "$t/bin/"*

URL_DIRECTE="postgresql://postgres:${MDP}@db.exemple.supabase.co:5432/postgres"

# Prepare un monde ; $1 = URL de base (facultatif)
monde() {
  export FAUX="$t/etat"; rm -rf "${FAUX:?}" "${t:?}/home"
  mkdir -p "$FAUX/repo/supabase/migrations-differees" "$FAUX/repo/sub" "$t/home/.attabl-jour-j"
  : > "$FAUX/argv.log"; : > "$FAUX/env.log"; : > "$FAUX/appliques"; : > "$FAUX/enregistrees"
  echo 60 > "$FAUX/ntables"; echo 0 > "$FAUX/retard"
  echo "select 1;" > "$FAUX/repo/supabase/migrations-differees/A_DATER_roles_lot3_b_fin_interim.sql"
  echo "select 2;" > "$FAUX/repo/supabase/migrations-differees/A_DATER_retrait_admin_et_colonne_role.sql"
  echo "select 3;" > "$FAUX/repo/supabase/migrations-differees/preflight-mig5.sql"
  printf '%s\n' 'md5 f | abc | abc' 'super_admin | 0 | 0' 'info | 3 | information' > "$FAUX/preflight_sortie"
  printf 'DATABASE_URL=%s\n' "${1:-$URL_DIRECTE}" > "$FAUX/repo/.env.local"
}
# L3-B deja appliquee le jour $1 (UTC)
l3b_faite() { echo 20261206010000 >> "$FAUX/enregistrees"; echo "$1" > "$t/home/.attabl-jour-j/l3b-applique-utc"; }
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
rien_joue() { [ ! -s "$FAUX/appliques" ]; verdict "$1" $?; }
enregistree() { grep -q "^$2$" "$FAUX/enregistrees"; verdict "$1" $?; }

OK_L3B=202612080100; OK_MIG5=202612090200

monde; export ROLES_JOUR_J_MAINTENANT=202612070900
c=$(lancer . l3b); code_est "l3b avant la date -> refuse" 1 "$c"; contient "motif date" "REFUS l3b avant"; rien_joue "l3b avant date : rien joue"

monde; export ROLES_JOUR_J_MAINTENANT=202612090100
c=$(lancer . mig5); code_est "mig5 avant la date -> refuse" 1 "$c"; contient "motif date mig5" "REFUS mig5 avant"

monde; export ROLES_JOUR_J_MAINTENANT=$OK_L3B; l3b_faite 20261208
c=$(lancer . l3b); code_est "l3b deja enregistree -> refuse" 1 "$c"; contient "motif deja" "deja enregistree"; rien_joue "deja enregistree : rien joue"

monde; export ROLES_JOUR_J_MAINTENANT=$OK_L3B; echo 10 > "$FAUX/ntables"
c=$(lancer . l3b); code_est "sauvegarde suspecte -> refuse" 1 "$c"; contient "motif sauvegarde" "SAUVEGARDE SUSPECTE"; rien_joue "sauvegarde suspecte : rien joue"

monde "postgresql://postgres:${MDP}@aws-0-eu.pooler.supabase.com:6543/postgres"; export ROLES_JOUR_J_MAINTENANT=$OK_MIG5; l3b_faite 20261208
c=$(lancer . mig5); code_est "mig5 sur pooler 6543 -> refuse" 1 "$c"; contient "motif pooler" "connexion DIRECTE"; rien_joue "pooler : rien joue"

monde; export ROLES_JOUR_J_MAINTENANT=$OK_L3B
c=$(lancer sub l3b); code_est "hors racine -> refuse" 1 "$c"; contient "motif racine" "depuis la racine"

monde; export ROLES_JOUR_J_MAINTENANT=$OK_L3B; echo 3 > "$FAUX/retard"
c=$(lancer . l3b); code_est "branche en retard -> refuse" 1 "$c"; contient "motif retard" "en retard sur origin/main"

monde; export ROLES_JOUR_J_MAINTENANT=$OK_MIG5
c=$(lancer . mig5); code_est "mig5 sans L3-B -> refuse" 1 "$c"; contient "motif ordre" "L3-B"; rien_joue "sans L3-B : rien joue"

monde; export ROLES_JOUR_J_MAINTENANT=$OK_MIG5; l3b_faite 20261209
c=$(lancer . mig5); code_est "mig5 le meme jour que L3-B -> refuse" 1 "$c"; contient "motif meme jour" "aujourd'hui"; rien_joue "meme jour : rien joue"

monde; export ROLES_JOUR_J_MAINTENANT=$OK_MIG5; l3b_faite 20261208
printf '%s\n' 'md5 f | abc | def' > "$FAUX/preflight_sortie"
c=$(lancer . mig5); code_est "pre-vol en ecart -> refuse" 1 "$c"; contient "motif pre-vol" "ECHEC PRE-VOL"; rien_joue "pre-vol en ecart : rien joue"

# Temoins positifs
monde; export ROLES_JOUR_J_MAINTENANT=$OK_L3B
c=$(lancer . l3b); code_est "l3b sain -> applique" 0 "$c"; contient "l3b appliquee" "l3b APPLIQUEE"
enregistree "version L3-B enregistree" 20261206010000
! grep -q "$MDP" "$FAUX/argv.log" "$FAUX/sortie"; verdict "mot de passe absent de argv et de la sortie" $?
grep -q "PGPASSWORD=$MDP" "$FAUX/env.log"; verdict "mot de passe passe par l'environnement" $?
contient "hote affiche" "db.exemple.supabase.co"

monde; export ROLES_JOUR_J_MAINTENANT=$OK_MIG5; l3b_faite 20261208
c=$(lancer . mig5); code_est "mig5 sain -> applique" 0 "$c"; contient "pre-vol ok" "PRE-VOL OK"; contient "mig5 appliquee" "mig5 APPLIQUEE"
enregistree "version MIG5 enregistree" 20261206020000

monde; export ROLES_JOUR_J_MAINTENANT=202612070900
c=$(lancer . --forcer-date l3b); code_est "--forcer-date saute le verrou de date" 0 "$c"

unset ROLES_JOUR_J_MAINTENANT
if [ "$echec" = 0 ]; then echo "roles-jour-j: $reussis/$total passed"; else echo "roles-jour-j: FAILED ($reussis/$total)"; exit 1; fi
