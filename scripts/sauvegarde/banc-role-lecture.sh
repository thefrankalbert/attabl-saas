#!/usr/bin/env bash
# Preuve rejouable du role sauvegarde_lecture sur une base JETABLE.
# Conteneur supabase/postgres 17.6.1.081 (--memory 1g), instantane du schema de
# prod (supabase/schema.sql + migrations posterieures), donnees de test,
# migration executee EN TANT QUE postgres (non superutilisateur), mot de passe
# pose par verifieur SCRAM (generer-mot-de-passe-role.py), puis : pg_dump postgres
# contre role, restauration, veille, temoins negatifs et positifs, surveillance.
# Chaque verdict est [OK] ou [ECHEC] ; code de sortie 1 au moindre ECHEC.
# Aucune connexion a la production. Le conteneur est supprime a la fin (trap).
# Le mot de passe genere n'est jamais affiche.
# Usage: bash scripts/sauvegarde/banc-role-lecture.sh [chemin du depot]
set -uo pipefail
ICI="$(cd "$(dirname "$0")" && pwd)"  # scripts/sauvegarde
DEPOT="${1:-$(cd "$ICI/../.." && pwd)}"
IMAGE=public.ecr.aws/supabase/postgres:17.6.1.081
NOM="role-lecture-test-$$"
OUT="$(mktemp -d)"
rm -rf "$OUT"; mkdir -p "$OUT"; chmod 777 "$OUT"
trap 'docker rm -f "$NOM" >/dev/null 2>&1; rm -rf "$OUT"' EXIT
ECHECS=0; VERDICTS=0
verdict() { # libelle regex_attendue valeur_obtenue
  VERDICTS=$((VERDICTS + 1))
  if printf '%s' "$3" | grep -qE -- "$2"; then echo "  [OK] $1: $3"
  else echo "  [ECHEC] $1: $3 (attendu /$2/)"; ECHECS=$((ECHECS + 1)); fi
}

PORT=""
for p in $(seq 57491 57499); do
  lsof -iTCP:"$p" -sTCP:LISTEN >/dev/null 2>&1 || { PORT=$p; break; }
done
[ -n "$PORT" ] || { echo "aucun port libre 57491-57499"; exit 1; }
docker run -d --name "$NOM" --memory 1g -p "127.0.0.1:$PORT:5432" \
  -e POSTGRES_PASSWORD=postgres \
  -v "$DEPOT:/depot:ro" -v "$DEPOT:/ici-depot:ro" -v "$OUT:/out" \
  "$IMAGE" >/dev/null || exit 1
# 127.0.0.1 est en "trust" dans le pg_hba de l'image : on passe par l'IP du
# conteneur (172.16/12, scram-sha-256) pour que le mot de passe soit verifie.
IPC=""
MDP_LECTURE=""
q() { # q ROLE BASE [args psql]
  local role=$1 base=$2; shift 2
  local mdp=postgres
  [ "$role" = sauvegarde_lecture ] && mdp=$MDP_LECTURE
  docker exec -i -e PGPASSWORD="$mdp" "$NOM" psql -w -h "$IPC" -U "$role" -d "$base" -X -At "$@"
}
for _ in $(seq 1 90); do
  IPC=$(docker exec "$NOM" hostname -i 2>/dev/null | awk '{print $1}')
  [ -n "$IPC" ] && [ "$(q supabase_admin postgres -c "select count(*) from pg_roles where rolname='authenticated'" 2>/dev/null)" = 1 ] && break
  sleep 2
done
sleep 5
echo "== base prete (port $PORT, IP $IPC)"

echo "== 1. schema de prod (instantane en supabase_admin, migrations posterieures en postgres)"
q supabase_admin postgres -q -f /depot/supabase/schema.sql >/dev/null 2>"$OUT/schema.err"
grep ERROR "$OUT/schema.err" | grep -v 'schema "public" already exists' | sed 's/^psql:[^ ]* //' | sort | uniq -c
SNAP=$(sed -n 's/^-- SCHEMA_SNAPSHOT_MIGRATION=\([0-9]*\).*/\1/p' "$DEPOT/supabase/schema.sql" | head -1)
for f in "$DEPOT"/supabase/migrations/*.sql; do
  v=$(basename "$f" | cut -d_ -f1)
  if [ "$((10#$v))" -gt "$((10#$SNAP))" ]; then
    r=$(q postgres postgres -q -v ON_ERROR_STOP=1 --single-transaction -f "/depot/supabase/migrations/$(basename "$f")" >/dev/null 2>&1 && echo OK || echo ECHEC)
    verdict "migration $(basename "$f")" '^OK$' "$r"
  fi
done
verdict "tables public sous RLS / total" '^[0-9]+/[0-9]+$' "$(q postgres postgres -c "select count(*) filter (where rowsecurity)||'/'||count(*) from pg_tables where schemaname='public'")"
echo "  politiques RLS public: $(q postgres postgres -c "select count(*) from pg_policies where schemaname='public'")"

echo "== 2. extensions et donnees de test"
q supabase_admin postgres -q -c "create extension if not exists pg_cron" -c "create extension if not exists pg_net" \
  -c "create extension if not exists pgsodium" -c "create extension if not exists dblink with schema extensions" 2>&1 | grep -i error
q postgres postgres -q -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
insert into auth.users (id, instance_id, aud, email, encrypted_password, created_at, updated_at)
values ('11111111-1111-1111-1111-111111111111','00000000-0000-0000-0000-000000000000','authenticated','temoin1@test.local','x',now(),now()),
       ('22222222-2222-2222-2222-222222222222','00000000-0000-0000-0000-000000000000','authenticated','temoin2@test.local','x',now(),now());
insert into public.cron_heartbeats (job, schedule, last_run_at, last_status, last_duration_ms) values
 ('freeze-expired-trials','0 2 * * *',now(),'ok',10), ('reconcile-payments','0 3 * * *',now(),'ok',10),
 ('trial-idle-emails','0 9 * * *',now(),'ok',10), ('reminders','* * * * *',now(),'ok',10),
 ('mobile-money','0 * * * *',now(),'ok',10);
insert into public.tenants (slug, name) values ('temoin-a','Temoin A'), ('temoin-b','Temoin B');
select vault.create_secret('valeur-secrete-de-test','temoin_vault');
select cron.schedule('temoin-cron','0 0 1 1 *','select 1');
SQL
echo "  extensions: $(q postgres postgres -c "select string_agg(extname, ',' order by extname) from pg_extension")"
echo "  rangees: auth.users=$(q postgres postgres -c 'select count(*) from auth.users') cron_heartbeats=$(q postgres postgres -c 'select count(*) from public.cron_heartbeats') tenants=$(q postgres postgres -c 'select count(*) from public.tenants') vault.secrets=$(q postgres postgres -c 'select count(*) from vault.secrets') cron.job=$(q postgres postgres -c 'select count(*) from cron.job')"

echo "== 3. migration executee par postgres (non superutilisateur)"
verdict "postgres superutilisateur" '^f$' "$(q postgres postgres -c "select rolsuper from pg_roles where rolname=current_user")"
verdict "migration" '^OK$' "$(if q postgres postgres -v ON_ERROR_STOP=1 --single-transaction -f /ici-depot/supabase/migrations/20261219120000_role_sauvegarde_lecture.sql >"$OUT/migration.log" 2>&1; then echo OK; else cat "$OUT/migration.log"; echo ECHEC; fi)"
verdict "rejeu de la migration" '^OK$' "$(q postgres postgres -v ON_ERROR_STOP=1 --single-transaction -f /ici-depot/supabase/migrations/20261219120000_role_sauvegarde_lecture.sql >/dev/null 2>&1 && echo OK || echo ECHEC)"
verdict "attributs" '^super=false bypassrls=true createrole=false createdb=false replication=false login=false connlimit=3$' \
  "$(q postgres postgres -c "select 'super='||rolsuper||' bypassrls='||rolbypassrls||' createrole='||rolcreaterole||' createdb='||rolcreatedb||' replication='||rolreplication||' login='||rolcanlogin||' connlimit='||rolconnlimit from pg_roles where rolname='sauvegarde_lecture'")"
verdict "appartenance (role inherit admin)" '^pg_read_all_data true false$' \
  "$(q postgres postgres -c "select r.rolname||' '||m.inherit_option||' '||m.admin_option from pg_auth_members m join pg_roles r on r.oid=m.roleid where m.member='sauvegarde_lecture'::regrole")"

echo "== 3b. mot de passe pose par verifieur SCRAM (generer-mot-de-passe-role.py), jamais en clair"
GEN=$(python3 "$ICI/generer-mot-de-passe-role.py" aws-1-eu-west-1.pooler.supabase.com)
SQL_MDP=$(printf '%s\n' "$GEN" | sed -n 1p); MDP_LECTURE=$(printf '%s\n' "$GEN" | sed -n 2p)
verdict "ligne SQL produite" "^ALTER ROLE sauvegarde_lecture WITH LOGIN PASSWORD 'SCRAM-SHA-256\\\$4096:" "$(printf '%s' "$SQL_MDP" | cut -c1-70)"
verdict "mot de passe: 40 caracteres alphanumeriques" '^40 ok$' "$(printf '%s' "$MDP_LECTURE" | awk '{ print length($0), ($0 ~ /^[A-Za-z0-9]+$/ ? "ok" : "ko") }')"
URL_LECTURE=$(printf '%s\n' "$GEN" | sed -n 3p)
verdict "ligne 3: URL complete, sans retouche" '^ok$' "$([ "$URL_LECTURE" = "postgresql://sauvegarde_lecture.nqufpobuozrzwpeijkxt:$MDP_LECTURE@aws-1-eu-west-1.pooler.supabase.com:5432/postgres" ] && echo ok || echo ko)"
verdict "temoin: sans hote, le generateur refuse" '^refus$' "$(python3 "$ICI/generer-mot-de-passe-role.py" >/dev/null 2>&1 && echo accepte || echo refus)"
verdict "temoin: hote hors pooler Supabase refuse" '^refus$' "$(python3 "$ICI/generer-mot-de-passe-role.py" evil.example.com >/dev/null 2>&1 && echo accepte || echo refus)"
verdict "temoin: hote suivi d un saut de ligne refuse" '^refus$' "$(python3 "$ICI/generer-mot-de-passe-role.py" $'x.pooler.supabase.com\n' >/dev/null 2>&1 && echo accepte || echo refus)"
verdict "pose par postgres dans une session type editeur SQL" '^OK$' "$(printf '%s\n' "$SQL_MDP" | q postgres postgres -q -v ON_ERROR_STOP=1 >/dev/null 2>&1 && echo OK || echo ECHEC)"
verdict "connexion avec le mot de passe (scram, IP conteneur)" '^sauvegarde_lecture$' "$(q sauvegarde_lecture postgres -c 'select current_user' 2>&1)"
verdict "temoin negatif: mauvais mot de passe refuse" 'password authentication failed' "$(docker exec -e PGPASSWORD=mauvais "$NOM" psql -h "$IPC" -U sauvegarde_lecture -d postgres -X -Atc 'select 1' 2>&1 | head -1)"
verdict "journal Postgres: mot de passe en clair" '^0$' "$(docker logs "$NOM" 2>&1 | grep -cF -- "$MDP_LECTURE")"
verdict "journal Postgres: verifieur SCRAM journalise (log_statement=ddl)" '^[1-9]' "$(docker logs "$NOM" 2>&1 | grep -c "ALTER ROLE sauvegarde_lecture WITH LOGIN PASSWORD 'SCRAM-SHA-256")"
verdict "pg_stat_statements: mot de passe en clair" '^0$' "$(q postgres postgres -c "select count(*) from extensions.pg_stat_statements where strpos(query, '$MDP_LECTURE') > 0")"
# Temoin positif du temoin: un ALTER ROLE en clair EST journalise (ce que la procedure interdit).
MARQUEUR="marqueurclair$$x$RANDOM"
q postgres postgres -q -c "create role temoin_clair nologin" -c "alter role temoin_clair password '$MARQUEUR'" >/dev/null 2>&1
verdict "temoin: un mot de passe en clair finit dans le journal" '^[1-9]' "$(docker logs "$NOM" 2>&1 | grep -cF -- "$MARQUEUR")"
verdict "temoin: et dans pg_stat_statements" '^[1-9]' "$(q postgres postgres -c "select count(*) from extensions.pg_stat_statements where strpos(query, '$MARQUEUR') > 0")"
verdict "rejeu de la migration apres LOGIN: LOGIN conserve" '^t$' "$(q postgres postgres -v ON_ERROR_STOP=1 -q -f /ici-depot/supabase/migrations/20261219120000_role_sauvegarde_lecture.sql >/dev/null 2>&1; q postgres postgres -c "select rolcanlogin from pg_roles where rolname='sauvegarde_lecture'")"

dump_role() { # dump_role FICHIER : pg_dump -Fc en sauvegarde_lecture ; ecrit le code
  local mdp="$MDP_LECTURE"
  docker exec -e PGPASSWORD="$mdp" "$NOM" pg_dump -h "$IPC" -U sauvegarde_lecture -d postgres --format=custom --file="/out/$1" 2>"$OUT/$1.err"; echo $?
}
echo "== 4. pg_dump -Fc postgres contre sauvegarde_lecture (pg_dump $(docker exec "$NOM" pg_dump --version | awk '{print $3}'))"
verdict "pg_dump postgres" '^0$' "$(docker exec -e PGPASSWORD=postgres "$NOM" pg_dump -h "$IPC" -U postgres -d postgres --format=custom --file=/out/postgres.dump 2>"$OUT/postgres.dump.err"; echo $?)"
verdict "pg_dump sauvegarde_lecture (temoin positif)" '^0$' "$(dump_role lecture.dump)"
for d in postgres lecture; do
  docker exec "$NOM" pg_restore -l "/out/$d.dump" | grep -v '^;' | sed -E 's/^[0-9]+; [0-9]+ [0-9]+ //' | sort > "$OUT/toc-$d.txt"
  docker exec "$NOM" pg_restore --data-only --file=- "/out/$d.dump" | (. "$DEPOT/scripts/sauvegarde/lib.sh"; comptages_depuis_copy) > "$OUT/comptes-$d.txt"
done
echo "  objets dans la liste: postgres=$(wc -l < "$OUT/toc-postgres.txt" | tr -d ' ') lecture=$(wc -l < "$OUT/toc-lecture.txt" | tr -d ' ')"
verdict "differences de liste d'objets" '^0$' "$(diff "$OUT/toc-postgres.txt" "$OUT/toc-lecture.txt" | grep -c '^[<>]')"
for t in '^SCHEMA - auth ' '^SCHEMA - storage ' '^SCHEMA ' '^EXTENSION ' '^FUNCTION ' '^POLICY ' '^ACL ' '^TRIGGER ' '^TABLE DATA auth ' '^TABLE DATA public ' '^TABLE DATA vault ' '^TABLE DATA cron '; do
  echo "    '$t': postgres=$(grep -c -- "$t" "$OUT/toc-postgres.txt") lecture=$(grep -c -- "$t" "$OUT/toc-lecture.txt")"
done
echo "  tables avec donnees: $(wc -l < "$OUT/comptes-lecture.txt" | tr -d ' '), rangees: postgres=$(awk '{s+=$2} END {print s}' "$OUT/comptes-postgres.txt") lecture=$(awk '{s+=$2} END {print s}' "$OUT/comptes-lecture.txt")"
verdict "differences de comptages par table (lib.sh)" '^0$' "$(diff "$OUT/comptes-postgres.txt" "$OUT/comptes-lecture.txt" | grep -c '^[<>]')"

echo "== 5. restauration du dump du role dans une seconde base (logique de restaurer-et-verifier.sh)"
q supabase_admin postgres -q -c "create database restauration"
cp "$OUT/comptes-lecture.txt" "$OUT/attendu.txt"
echo "rls.politiques_public $(docker exec "$NOM" pg_restore -l /out/lecture.dump | grep -c ' POLICY public ')" >> "$OUT/attendu.txt"
q supabase_admin restauration -q -c "drop schema if exists auth cascade" 2>/dev/null
docker exec -e PGPASSWORD=postgres "$NOM" pg_restore --no-owner -h "$IPC" -U supabase_admin -d restauration /out/lecture.dump >"$OUT/restauration.log" 2>&1
: > "$OUT/obtenu.txt"
while read -r table _; do
  [ "$table" = rls.politiques_public ] && continue
  # </dev/null : sinon docker exec -i mange la suite de attendu.txt.
  echo "$table $(q supabase_admin restauration -c "select count(*) from $table" </dev/null 2>/dev/null || echo absente)" >> "$OUT/obtenu.txt"
done < "$OUT/attendu.txt"
echo "rls.politiques_public $(q supabase_admin restauration -c "select count(*) from pg_policies where schemaname='public'")" >> "$OUT/obtenu.txt"
(. "$DEPOT/scripts/sauvegarde/lib.sh"; comparer_comptages "$OUT/attendu.txt" "$OUT/obtenu.txt") > "$OUT/ecarts.txt"
cat "$OUT/ecarts.txt" | sed 's/^/    /'
# pg_cron ne s'installe que dans la base "postgres" (cron.database_name) : dans
# la base "restauration", cron.* ne peut pas revenir. En CI la cible est la base postgres.
verdict "ecarts hors schema cron" '^0$' "$(grep -vc '^ECART: cron\.' "$OUT/ecarts.txt")"
verdict "cause des ecarts cron" 'can only create extension in database postgres' "$(grep -m1 -o 'can only create extension in database postgres' "$OUT/restauration.log")"
echo "  restaures: $(grep -vc absente "$OUT/obtenu.txt") sur $(wc -l < "$OUT/obtenu.txt" | tr -d ' ') lignes de controle (dont politiques RLS: $(awk '$1=="rls.politiques_public"{print $2}' "$OUT/obtenu.txt"))"

echo "== 6. veille des taches (veiller-taches.sh tel quel) en sauvegarde_lecture"
URL_LECTURE="postgresql://sauvegarde_lecture:$MDP_LECTURE@$IPC:5432/postgres"
verdict "veille, passages frais" 'veille-taches: OK' "$(docker exec -e BACKUP_DB_URL="$URL_LECTURE" -e VEILLE_SANS_ALERTE=1 "$NOM" bash /depot/scripts/sauvegarde/veiller-taches.sh 2>&1 | tail -1)"
q postgres postgres -q -c "update public.cron_heartbeats set last_run_at = now() - interval '5 days' where job='trial-idle-emails'"
verdict "temoin: passage vieux de 5 jours" 'trial-idle-emails : dernier passage.*veille-taches: ALERTE' "$(docker exec -e BACKUP_DB_URL="$URL_LECTURE" -e VEILLE_SANS_ALERTE=1 "$NOM" bash /depot/scripts/sauvegarde/veiller-taches.sh 2>&1 | grep -E 'trial-idle|veille-taches:' | tr '\n' ' ')"
q postgres postgres -q -c "update public.cron_heartbeats set last_run_at = now() where job='trial-idle-emails'"

essai() { # essai SQL : premiere ligne ERROR, sinon derniere ligne
  local r
  r=$(printf '%s\n' "$1" | q sauvegarde_lecture postgres -v ON_ERROR_STOP=1 2>&1)
  printf '%s' "$r" | grep -m1 'ERROR' || printf '%s' "$r" | tail -1
}
OFF="set default_transaction_read_only=off;"
REFUS='permission denied|must be owner|read-only transaction'
echo "== 7. ce que le role NE PEUT PAS faire (donnees applicatives, DDL)"
q postgres postgres -q -c "create or replace function public.temoin_ecriture_secdef() returns void language sql security definer set search_path = '' as \$\$ insert into public.cron_heartbeats(job, schedule, last_run_at, last_status, last_duration_ms) values ('intrus','x',now(),'ok',0) on conflict (job) do nothing \$\$"
verdict "INSERT (filet read_only actif)" 'read-only transaction' "$(essai "insert into public.cron_heartbeats values ('x','x',now(),'ok',0);")"
verdict "INSERT cron_heartbeats" "$REFUS" "$(essai "$OFF insert into public.cron_heartbeats values ('x','x',now(),'ok',0);")"
verdict "UPDATE tenants" "$REFUS" "$(essai "$OFF update public.tenants set name='pirate';")"
verdict "DELETE auth.users" "$REFUS" "$(essai "$OFF delete from auth.users;")"
verdict "TRUNCATE tenants" "$REFUS" "$(essai "$OFF truncate public.tenants;")"
verdict "SELECT ... FOR UPDATE" "$REFUS" "$(essai "$OFF select 1 from public.tenants for update;")"
verdict "LOCK ACCESS EXCLUSIVE" "$REFUS" "$(essai "$OFF begin; lock table public.tenants in access exclusive mode;")"
verdict "CREATE TABLE public" "$REFUS" "$(essai "$OFF create table public.intrus(i int);")"
verdict "CREATE TABLE extensions" "$REFUS" "$(essai "$OFF create table extensions.intrus(i int);")"
verdict "CREATE SCHEMA" "$REFUS" "$(essai "$OFF create schema intrus;")"
verdict "ALTER TABLE tenants" "$REFUS" "$(essai "$OFF alter table public.tenants add column intrus int;")"
verdict "ALTER ROLE ... SUPERUSER" "$REFUS" "$(essai "$OFF alter role sauvegarde_lecture superuser;")"
verdict "ALTER ROLE ... CONNECTION LIMIT" "$REFUS" "$(essai "$OFF alter role sauvegarde_lecture connection limit 50;")"
verdict "SET ROLE postgres" "$REFUS" "$(essai "set role postgres;")"
verdict "COPY FROM PROGRAM" "$REFUS" "$(essai "$OFF copy public.tenants(slug,name) from program 'id';")"
verdict "pg_read_file" "$REFUS" "$(essai "select pg_read_file('/etc/passwd');")"
verdict "nextval d'une sequence" "$REFUS" "$(essai "$OFF select nextval(c.oid) from pg_class c where relkind='S' limit 1;")"
verdict "SECDEF ecrivant cree par postgres" "$REFUS" "$(essai "$OFF select public.temoin_ecriture_secdef();")"
verdict "vault.create_secret" "$REFUS" "$(essai "$OFF select vault.create_secret('x','intrus');")"
verdict "vault.decrypted_secrets" "$REFUS" "$(essai "select count(decrypted_secret) from vault.decrypted_secrets;")"
verdict "rangees applicatives inchangees" '^5 2 2$' "$(q postgres postgres -c "select (select count(*) from public.cron_heartbeats)||' '||(select count(*) from public.tenants where name like 'Temoin%')||' '||(select count(*) from auth.users)")"
echo "  lectures attendues: auth.users=$(essai 'select count(*) from auth.users;') tenants(RLS)=$(essai 'select count(*) from public.tenants;') vault.secrets(chiffre)=$(essai 'select count(*) from vault.secrets;') cron.job=$(essai 'select count(*) from cron.job;')"

echo "== 8. surveillance (surveillance.sql, executee par le role) : etat sain"
verdict "surveillance avant" '^objets_larges=0 jobs_cron_du_role=0 reglages_role=default_transaction_read_only=on$' "$(q sauvegarde_lecture postgres -f /ici-depot/scripts/sauvegarde/surveillance-role-lecture.sql 2>&1)"

echo "== 9. ce que le role PEUT faire hors donnees applicatives (mesure)"
verdict "objet large (lo_from_bytea)" '^[0-9]+$' "$(essai "$OFF select lo_from_bytea(0, 'x'::bytea);")"
verdict "table temporaire + INSERT" '^INSERT 0 1$' "$(essai "$OFF create temp table t(i int); insert into t values (1);")"
verdict "NOTIFY" '^NOTIFY$' "$(essai "notify pgrst, 'reload schema';")"
verdict "cron.schedule (tache persistante)" '^[0-9]+$' "$(essai "$OFF select cron.schedule('intrus', '0 0 1 1 *', 'select 1');")"
verdict "net.http_get (requete sortante en file)" '^[0-9]+$' "$(essai "$OFF select net.http_get('http://example.invalid/');")"
verdict "pgsodium.create_key (ecrit pgsodium.key)" '^\(' "$(essai "$OFF select pgsodium.create_key();" | cut -c1-40)"
verdict "dblink_connect executable" '^t$' "$(q postgres postgres -c "select has_function_privilege('sauvegarde_lecture', 'extensions.dblink_connect(text)', 'EXECUTE')")"
verdict "ALTER ROLE SET sur lui-meme (persistant)" '^ALTER ROLE$' "$(essai "$OFF alter role sauvegarde_lecture set default_transaction_read_only = off;")"
AUTRE=$(python3 "$ICI/generer-mot-de-passe-role.py" aws-1-eu-west-1.pooler.supabase.com | sed -n 1p | sed -E "s/^ALTER ROLE sauvegarde_lecture WITH LOGIN PASSWORD (.*);$/\1/")
verdict "changer son propre mot de passe" '^ALTER ROLE$' "$(essai "$OFF alter role sauvegarde_lecture password $AUTRE;")"
printf '%s\n' "$SQL_MDP" | q postgres postgres -q >/dev/null 2>&1   # remet le bon mot de passe
verdict "surveillance apres (detecte objet large, tache cron, filet retire)" '^objets_larges=[1-9][0-9]* jobs_cron_du_role=1 reglages_role=default_transaction_read_only=off$' "$(q sauvegarde_lecture postgres -f /ici-depot/scripts/sauvegarde/surveillance-role-lecture.sql 2>&1)"
echo "-- tentatives de REVOKE par postgres (seul role disponible en prod):"
q postgres postgres -q -c "revoke execute on function cron.schedule(text,text,text) from public" >/dev/null 2>&1
verdict "REVOKE cron.schedule FROM PUBLIC par postgres: sans effet" '^t$' "$(q postgres postgres -c "select has_function_privilege('sauvegarde_lecture','cron.schedule(text,text,text)','EXECUTE')")"
verdict "REVOKE net.http_get FROM PUBLIC par postgres: refuse" 'no privileges could be revoked' "$(q postgres postgres -c "revoke execute on function net.http_get(text,jsonb,jsonb,integer) from public" 2>&1)"
echo "-- fonctions SECURITY DEFINER executables par le role, par schema: $(q postgres postgres -c "select string_agg(n||'='||c, ' ') from (select n.nspname n, count(*) c from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.prosecdef and has_function_privilege('sauvegarde_lecture', p.oid, 'EXECUTE') and n.nspname not in ('pg_catalog','information_schema') group by 1 order by 1) s")"
q postgres postgres -c "select n.nspname||'.'||p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.prosecdef and has_function_privilege('sauvegarde_lecture', p.oid, 'EXECUTE') and n.nspname not in ('pg_catalog','information_schema') order by 1" > "$OUT/secdef-executables.txt"
# Remise en etat: supabase_admin retire ce que le role a pose, la migration remet le filet.
q supabase_admin postgres -q -c "delete from cron.job where username='sauvegarde_lecture'" -c "select lo_unlink(oid) from pg_largeobject_metadata" >/dev/null
q postgres postgres -q -f /ici-depot/supabase/migrations/20261219120000_role_sauvegarde_lecture.sql >/dev/null 2>&1
verdict "surveillance apres remise en etat" '^objets_larges=0 jobs_cron_du_role=0 reglages_role=default_transaction_read_only=on$' "$(q sauvegarde_lecture postgres -f /ici-depot/scripts/sauvegarde/surveillance-role-lecture.sql 2>&1)"

echo "== 10. objets futurs: tables creees APRES la migration, sous RLS, par un autre proprietaire"
q supabase_admin postgres -q -c "create table auth.objet_futur(i int); insert into auth.objet_futur values (1),(2); alter table auth.objet_futur enable row level security; alter table auth.objet_futur owner to supabase_auth_admin"
q postgres postgres -q -c "create table public.objet_futur(i int); insert into public.objet_futur values (1); alter table public.objet_futur enable row level security"
verdict "lecture auth.objet_futur / public.objet_futur" '^2 1$' "$(essai 'select count(*) from auth.objet_futur;') $(essai 'select count(*) from public.objet_futur;')"
verdict "pg_dump apres objets futurs" '^0$' "$(dump_role lecture2.dump)"
verdict "objets futurs dans le dump" '^2$' "$(docker exec "$NOM" pg_restore -l /out/lecture2.dump | grep -c 'TABLE DATA .* objet_futur')"

echo "== 11. objets larges d'un autre proprietaire (pg_read_all_data ne les couvre pas)"
q postgres postgres -q -c "select lo_from_bytea(0, 'objet large de postgres'::bytea)" >/dev/null
verdict "pg_dump postgres avec objet large" '^0$' "$(docker exec -e PGPASSWORD=postgres "$NOM" pg_dump -h "$IPC" -U postgres -d postgres --format=custom --file=/out/lo-postgres.dump 2>/dev/null; echo $?)"
verdict "pg_dump du role avec objet large: echec bruyant" '^1 .*permission denied for large object' "$(dump_role lo.dump) $(grep -m1 -o 'permission denied for large object [0-9]*' "$OUT/lo.dump.err")"
q supabase_admin postgres -q -c "select lo_unlink(oid) from pg_largeobject_metadata" >/dev/null
verdict "pg_dump du role une fois l'objet large retire" '^0$' "$(dump_role lo2.dump)"

echo "== 12. temoin negatif: le meme role SANS BYPASSRLS"
q postgres postgres -q -c "alter role sauvegarde_lecture nobypassrls"
verdict "pg_dump sans BYPASSRLS echoue" '^1 query would be affected by row-level security' "$(dump_role sans-bypass.dump) $(grep -m1 -o 'query would be affected by row-level security policy for table "[^"]*"' "$OUT/sans-bypass.dump.err")"
q postgres postgres -q -c "alter role sauvegarde_lecture bypassrls"

echo "== bilan: $VERDICTS verdicts, $ECHECS echec(s)"
[ "$ECHECS" -eq 0 ] && echo "banc: OK" || echo "banc: ECHEC"
[ "$ECHECS" -eq 0 ]
