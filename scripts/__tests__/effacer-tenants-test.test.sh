#!/usr/bin/env bash
# scripts/effacer-tenants-test.sh contre un VRAI banc local : l'image Postgres de
# Supabase de la sauvegarde nocturne, sur un port 55xxx libre, chargee avec
# supabase/schema.sql et les migrations posterieures, puis des restaurants
# semences. Le banc et ses fichiers sont detruits a la fin.
# L'API Storage est imitee par un faux curl (copie et suppression dans la table
# storage.objects du banc). Docker, psql 17 et jq sont requis.
#
# Temoin positif : les deux restaurants vises disparaissent (base et fichiers),
# les autres restaurants gardent toutes leurs lignes et leurs fichiers.
# Temoins negatifs : cible protegee refusee ; production refusee hors banc et
# --banc-test refuse hors banc ; ligne d'un autre restaurant liee refusee ;
# transaction annulee si un autre restaurant perdait une ligne.
# Sortie, derniere ligne : ^effacer-tenants-test: N/N passed | FAILED
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1
RACINE="$PWD"; SCRIPT="$RACINE/scripts/effacer-tenants-test.sh"
for d in /opt/homebrew/opt/postgresql@17/bin /usr/lib/postgresql/17/bin; do [ -x "$d/psql" ] && PATH="$d:$PATH"; done
for o in docker psql jq; do command -v "$o" >/dev/null || { echo "effacer-tenants-test: ERROR $o introuvable"; exit 1; }; done
docker info >/dev/null 2>&1 || { echo "effacer-tenants-test: ERROR Docker n'est pas demarre"; exit 1; }
[ ! -e "$RACINE/out" ] || { echo "effacer-tenants-test: ERROR $RACINE/out existe (utilise par la restauration)"; exit 1; }

t=$(mktemp -d); NOM="effacer-tenants-banc-$$"
fin() { docker rm -f "$NOM" >/dev/null 2>&1; rm -rf "$t"; }
trap fin EXIT
PORT=""
for p in $(seq 55800 55899); do lsof -ti ":$p" >/dev/null 2>&1 || { PORT=$p; break; }; done
[ -n "$PORT" ] || { echo "effacer-tenants-test: ERROR aucun port libre 55800-55899"; exit 1; }
IMG="$(sed -n 's/^ *image: *\(supabase\/postgres:[^ ]*@sha256:[0-9a-f]*\) *$/\1/p' .github/workflows/sauvegarde.yml | head -1)"
MDP="banc$$"
export EFFACER_BANC_URL="postgresql://supabase_admin:$MDP@127.0.0.1:$PORT/postgres"
export EFFACER_BANC_STORAGE="http://127.0.0.1:55999" EFFACER_BANC_CLE="cle-banc-$$-secrete"
U="$EFFACER_BANC_URL"

echo "# banc sur le port $PORT ($IMG)"
docker run -d --name "$NOM" -p "127.0.0.1:$PORT:5432" -e POSTGRES_PASSWORD="$MDP" "$IMG" >/dev/null || { echo "effacer-tenants-test: ERROR docker run"; exit 1; }
for _ in $(seq 90); do docker exec "$NOM" pg_isready -U postgres -h localhost >/dev/null 2>&1 && psql "$U" -X -At -c "select 1" >/dev/null 2>&1 && break; sleep 2; done
# L'image seule n'a pas auth.jwt() (posee par le service d'authentification) : le
# journal des commandes supprimees la lit. Meme role que dans supabase/tests/bootstrap.sql.
psql "$U" -X -q -v ON_ERROR_STOP=1 -c "create or replace function auth.jwt() returns jsonb language sql stable as \$f\$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) \$f\$; grant execute on function auth.jwt() to public" \
  || { echo "effacer-tenants-test: ERROR auth.jwt"; exit 1; }
psql "$U" -X -q -f supabase/schema.sql >/dev/null 2>"$t/schema.err"
SNAP="$(sed -n 's/^-- SCHEMA_SNAPSHOT_MIGRATION=\([0-9]*\).*/\1/p' supabase/schema.sql | head -1)"
for f in supabase/migrations/*.sql; do
  v="$(basename "$f" | cut -d_ -f1)"
  if [ "$((10#$v))" -gt "$((10#$SNAP))" ]; then
    psql "$U" -X -q -v ON_ERROR_STOP=1 --single-transaction -f "$f" >/dev/null 2>"$t/m.err" \
      || { echo "effacer-tenants-test: ERROR migration $f"; tail -3 "$t/m.err"; exit 1; }
  fi
done
[ "$(psql "$U" -X -At -c "select count(*) from pg_trigger where tgname = 'garder_proprietaire_trg'")" = 1 ] \
  || { echo "effacer-tenants-test: ERROR schema incomplet sur le banc"; tail -5 "$t/schema.err"; exit 1; }

L=11111111-1111-1111-1111-111111111111; M=22222222-2222-2222-2222-222222222222
A=33333333-3333-3333-3333-333333333333; T=55555555-5555-5555-5555-555555555555
semer() {
  psql "$U" -X -q -v ON_ERROR_STOP=1 >/dev/null 2>"$t/seed.err" <<SQL || { echo "effacer-tenants-test: ERROR semences"; grep -v WARNING "$t/seed.err"; exit 1; }
-- Pas de TRUNCATE ... CASCADE : il atteindrait le registre de stock, que le
-- lot C rend non vidable. On supprime les restaurants (la cascade d'un
-- restaurant supprime est permise), commandes d'abord (cles RESTRICT vers les
-- plats), puis le journal de plateforme que la cascade laisse a tenant_id NULL.
delete from public.order_items;
delete from public.orders;
delete from public.tenants;
delete from public.platform_audit_log;
delete from auth.users where email like '%@banc.test';
create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text not null, name text not null, created_at timestamptz not null default now());
truncate storage.objects;
insert into public.tenants (id, slug, name) values
 ('$L','lepicurien','L Epicurien'), ('$M','mon-etablissement-2','Mon etablissement 2'),
 ('$A','atfood-demo-apple','Atfood demo'), ('44444444-4444-4444-4444-444444444444','__platform','Plateforme'),
 ('$T','temoin','Temoin');
insert into auth.users (id, email) values ('99999999-9999-9999-9999-999999999999','temoin@banc.test'), ('77777777-7777-7777-7777-777777777777','demo@banc.test');
insert into public.admin_users (tenant_id, user_id, email, postes, is_active)
 values ('$T','99999999-9999-9999-9999-999999999999','temoin@banc.test','{owner}',true),
        ('$A','77777777-7777-7777-7777-777777777777','demo@banc.test','{owner}',true);
insert into public.venues (id, tenant_id, slug, name) values
 ('a1111111-0000-0000-0000-000000000001','$L','salle','Salle'), ('a5555555-0000-0000-0000-000000000001','$T','salle','Salle');
insert into public.zones (id, tenant_id, venue_id, name, prefix) values
 ('b1111111-0000-0000-0000-000000000001','$L','a1111111-0000-0000-0000-000000000001','Terrasse','T'),
 ('b5555555-0000-0000-0000-000000000001','$T','a5555555-0000-0000-0000-000000000001','Terrasse','T');
insert into public.tables (tenant_id, zone_id, table_number, display_name) values
 ('$L','b1111111-0000-0000-0000-000000000001','T1','Table 1');
insert into public.categories (id, tenant_id, name) values
 ('c1111111-0000-0000-0000-000000000001','$L','Plats'), ('c5555555-0000-0000-0000-000000000001','$T','Plats'),
 ('c3333333-0000-0000-0000-000000000001','$A','Plats');
insert into public.menu_items (id, tenant_id, category_id, name, price, image_url) values
 ('d1111111-0000-0000-0000-000000000001','$L','c1111111-0000-0000-0000-000000000001','Poulet',5000,'https://x.supabase.co/storage/v1/object/public/menu-items/lepicurien/poulet.jpg'),
 ('d5555555-0000-0000-0000-000000000001','$T','c5555555-0000-0000-0000-000000000001','Riz',2000,'https://x.supabase.co/storage/v1/object/public/menu-items/$T/riz.jpg');
insert into public.orders (id, tenant_id, order_number, total, subtotal) values
 ('e1111111-0000-0000-0000-000000000001','$L','A-1',5000,5000), ('e1111111-0000-0000-0000-000000000002','$L','A-2',5000,5000),
 ('e5555555-0000-0000-0000-000000000001','$T','B-1',2000,2000);
insert into public.order_items (tenant_id, order_id, order_kitchen_id, menu_item_id, item_name, price_at_order)
 select o.tenant_id, o.id, gen_random_uuid(), m.id, 'plat', o.total
   from public.orders o join public.menu_items m on m.tenant_id = o.tenant_id;
insert into public.payments (tenant_id, order_id, amount, method, currency)
 select tenant_id, id, total, 'cash', 'XOF' from public.orders;
insert into public.platform_audit_log (action, target_type, tenant_id) values ('essai','tenant','$L');
-- Stock (lot C) : produit, recette et registre chez un restaurant vise et chez le temoin.
update public.tenants set subscription_plan = 'business', subscription_status = 'active' where id in ('$L','$T');
insert into public.ingredients (id, tenant_id, name, unit, current_stock) values
 ('f1111111-0000-0000-0000-000000000001','$L','Riz','kg',3), ('f5555555-0000-0000-0000-000000000001','$T','Riz','kg',2);
insert into public.recipes (tenant_id, menu_item_id, ingredient_id, quantity_needed) values
 ('$L','d1111111-0000-0000-0000-000000000001','f1111111-0000-0000-0000-000000000001',1),
 ('$T','d5555555-0000-0000-0000-000000000001','f5555555-0000-0000-0000-000000000001',1);
insert into public.stock_movements (tenant_id, ingredient_id, movement_type, quantity) values
 ('$L','f1111111-0000-0000-0000-000000000001','opening',3), ('$T','f5555555-0000-0000-0000-000000000001','opening',2);
-- journal en ajout seul, sans cle vers tenants : sa ligne doit rester (residu annonce)
insert into public.account_deletion_log (user_id, role, tenant_id, channel) values ('99999999-9999-9999-9999-999999999999','staff','$L','web');
insert into storage.objects (bucket_id, name) values
 ('menu-items','lepicurien/poulet.jpg'), ('menu-items','$L/a.jpg'), ('logos','$L/logo.png'),
 ('menu-items','$T/riz.jpg'), ('menu-items','lepicurien-bis/x.jpg');
SQL
}
# Photo des AUTRES restaurants : la meme requete que le script (requetes.sql).
photo_autres() {
  psql "$U" -X -At -v ids="{$L,$M}" -v dossiers="{$L,$M,lepicurien,mon-etablissement-2}" >"$1" 2>&1 <<'SQL'
\ir scripts/effacer-tenants-test/requetes.sql
select tab, loc, n from (:photo) p where not (loc = any(:'ids'::text[])) and tab <> 'platform_audit_log' order by 1, 2;
SQL
}

mkdir -p "$t/bin"
cat > "$t/bin/curl" <<'SH'
#!/usr/bin/env bash
# Faux curl : imite l'API Storage du banc (GET copie, DELETE efface dans storage.objects).
printf '%s\n' "$*" >> "$FAUX/curl.log"
config="$(cat)"
printf '%s\n' "$config" | grep -q '^header = "Authorization: Bearer ' || { echo "cle absente de l'entree standard" >&2; exit 22; }
out=""; methode=GET; corps=""; url=""
while [ $# -gt 0 ]; do
  case "$1" in
    -o) out="$2"; shift ;; -X) methode="$2"; shift ;; --data-binary) corps="$2"; shift ;;
    -H|-K|--retry) shift ;; http*) url="$1" ;;
  esac; shift
done
chemin="${url#*/storage/v1/object/}"
[ "$methode" = DELETE ] && [ -e "$FAUX/refus_delete" ] && { echo "curl: (22) The requested URL returned error: 500" >&2; exit 22; }
if [ "$methode" = GET ]; then echo "contenu $chemin" > "$out"; exit 0; fi
printf '%s' "$corps" | jq -c '.prefixes' > "$FAUX/noms.json"
psql "$EFFACER_BANC_URL" -X -At -v b="$chemin" -v n="$(cat "$FAUX/noms.json")" <<'SQL'
with d as (delete from storage.objects where bucket_id = :'b' and name in (select jsonb_array_elements_text(:'n'::jsonb)) returning name)
select coalesce(jsonb_agg(jsonb_build_object('name', name)), '[]') from d;
SQL
SH
chmod +x "$t/bin/curl"

echec=0; total=0; reussis=0
export FAUX="$t/etat"; mkdir -p "$FAUX" "$t/home"
lancer() { # arguments du script ; sortie dans $FAUX/sortie
  : > "$FAUX/curl.log"
  ( HOME="$t/home" PATH="$t/bin:$PATH" bash "$SCRIPT" "$@" ) > "$FAUX/sortie" 2>&1
  echo $?
}
verdict() {
  total=$((total+1))
  if [ "$2" = 0 ]; then reussis=$((reussis+1)); echo "ok - $1"; else echo "not ok - $1"; tail -25 "$FAUX/sortie" | sed 's/^/    /'; echec=1; fi
}
code_est() { if [ "$3" = "$2" ]; then verdict "$1" 0; else verdict "$1" 1; fi; }
egal() { code_est "$1" "$2" "$3"; }  # libelle attendu lu
contient() { grep -q -- "$2" "$FAUX/sortie"; verdict "$1" $?; }
absent() { ! grep -q -- "$2" "$FAUX/sortie"; verdict "$1" $?; }
compte() { psql "$U" -X -At -c "$1"; }
rien_efface() {
  [ "$(compte "select count(*) from public.tenants")" = 5 ] && [ "$(compte "select count(*) from storage.objects")" = 5 ] \
    && [ "$(compte "select count(*) from public.orders")" = 3 ]
  verdict "$1 -> rien efface (base et fichiers)" $?
}

# --- Negatifs : cible protegee --------------------------------------------------
semer
c=$(EFFACER_BANC_CIBLES="lepicurien atfood-demo-apple" lancer --banc-test effacer)
code_est "cible atfood-demo-apple -> code 1" 1 "$c"; contient "cible atfood-demo-apple -> motif" "REFUS slug protege"; rien_efface "cible atfood-demo-apple"
c=$(EFFACER_BANC_CIBLES="__platform mon-etablissement-2" lancer --banc-test inventaire)
code_est "cible __platform (meme en inventaire) -> code 1" 1 "$c"; contient "cible __platform -> motif" "REFUS slug protege"
c=$(EFFACER_BANC_CIBLES="lepicurien inconnu" lancer --banc-test effacer)
code_est "slug inexistant -> code 1" 1 "$c"; contient "slug inexistant -> motif" "ne designent pas exactement deux"; rien_efface "slug inexistant"

# --- Negatifs : la production n'est atteignable qu'hors banc, et seulement elle ---
c=$(EFFACER_BANC_URL="postgresql://postgres:x@db.nqufpobuozrzwpeijkxt.supabase.co:5432/postgres" lancer --banc-test effacer)
code_est "--banc-test vers la prod -> code 1" 1 "$c"; contient "--banc-test vers la prod -> motif" "banc local seulement"
c=$(EFFACER_BANC_URL="postgresql://supabase_admin:$MDP@127.0.0.1:5432/postgres" lancer --banc-test effacer)
code_est "--banc-test hors port 55xxx -> code 1" 1 "$c"; contient "--banc-test hors port 55xxx -> motif" "banc local seulement"
c=$(EFFACER_BANC_STORAGE="https://nqufpobuozrzwpeijkxt.supabase.co" lancer --banc-test effacer)
code_est "--banc-test avec le Storage de la prod -> code 1" 1 "$c"; contient "Storage de la prod -> motif" "banc local seulement"
# Hors banc : un vrai depot git (copie) dont .env.local vise le banc local.
d="$t/depot"; mkdir -p "$d/scripts" "$d/.github/workflows"
cp -R scripts/effacer-tenants-test.sh scripts/effacer-tenants-test scripts/sauvegarde "$d/scripts/"
cp .github/workflows/sauvegarde.yml "$d/.github/workflows/"
( cd "$d" && git init -q -b main && git add -A && git -c core.hooksPath=/dev/null -c user.email=t@t -c user.name=t commit -qm init >/dev/null 2>&1 \
  && git clone -q --bare . "$t/origine.git" && git remote add origin "$t/origine.git" && git fetch -q origin ) || { echo "effacer-tenants-test: ERROR depot"; exit 1; }
hors_banc() { # $1 = contenu de .env.local
  printf '%s\n' "$1" > "$d/.env.local"
  ( cd "$d" && HOME="$t/home" PATH="$t/bin:$PATH" bash scripts/effacer-tenants-test.sh effacer ) > "$FAUX/sortie" 2>&1; echo $?
}
c=$(hors_banc "NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:$PORT
SUPABASE_SERVICE_ROLE_KEY=sb_secret_banc
DATABASE_URL=$EFFACER_BANC_URL")
code_est "hors banc, NEXT_PUBLIC_SUPABASE_URL locale -> code 1" 1 "$c"; contient "NEXT_PUBLIC_SUPABASE_URL locale -> motif" "ne designe pas la production"; rien_efface "hors banc 1"
c=$(hors_banc "NEXT_PUBLIC_SUPABASE_URL=https://nqufpobuozrzwpeijkxt.supabase.co
SUPABASE_SERVICE_ROLE_KEY=sb_secret_banc
DATABASE_URL=$EFFACER_BANC_URL")
code_est "hors banc, DATABASE_URL locale -> code 1" 1 "$c"; contient "DATABASE_URL locale -> motif" "ne vise la production"; rien_efface "hors banc 2"
( cd "$d" && mkdir sub ) ; c=$( cd "$d/sub" && HOME="$t/home" bash ../scripts/effacer-tenants-test.sh effacer > "$FAUX/sortie" 2>&1; echo $? )
code_est "hors racine -> code 1" 1 "$c"; contient "hors racine -> motif" "depuis la racine"
ENV_PROD="NEXT_PUBLIC_SUPABASE_URL=https://nqufpobuozrzwpeijkxt.supabase.co
SUPABASE_SERVICE_ROLE_KEY=sb_secret_banc
DATABASE_URL=$EFFACER_BANC_URL"
echo "# modifie" >> "$d/scripts/effacer-tenants-test.sh"
c=$(hors_banc "$ENV_PROD")
code_est "hors banc, script modifie localement -> code 1" 1 "$c"; contient "script modifie -> motif" "l'arbre doit etre propre"
( cd "$d" && git checkout -q -- scripts/effacer-tenants-test.sh )
( cd "$d" && git -c core.hooksPath=/dev/null -c user.email=t@t -c user.name=t commit -q --allow-empty -m suite \
  && git push -q origin main && git reset -q --hard HEAD~1 ) || { echo "effacer-tenants-test: ERROR retard"; exit 1; }
c=$(hors_banc "$ENV_PROD")
code_est "hors banc, branche en retard sur origin/main -> code 1" 1 "$c"; contient "branche en retard -> motif" "en retard sur origin/main"
( cd "$d" && git reset -q --hard origin/main )
JWT_AUTRE="x.$(printf '{"role":"service_role","ref":"autreprojet00000000"}' | base64 | tr -d '=\n' | tr '/+' '_-').y"
c=$(hors_banc "NEXT_PUBLIC_SUPABASE_URL=https://nqufpobuozrzwpeijkxt.supabase.co
SUPABASE_SERVICE_ROLE_KEY=$JWT_AUTRE
DATABASE_URL=$EFFACER_BANC_URL")
code_est "hors banc, cle JWT d'un autre projet -> code 1" 1 "$c"; contient "cle JWT d'un autre projet -> motif" "n'est pas une cle service de la production"
rien_efface "hors banc 3"

# --- Negatifs : garde SQL 1 atteinte directement (le shell refuse avant) ----------
semer
sql_direct() { # $1 ids, $2 slugs
  psql "$U" -X -v ON_ERROR_STOP=1 -v ids="$1" -v slugs="$2" -v dossiers='{}' -f scripts/effacer-tenants-test/effacer.sql > "$FAUX/sortie" 2>&1; echo $?
}
c=$(sql_direct "{$L,$A}" "{lepicurien,atfood-demo-apple}")
code_est "garde SQL 1, slug protege -> erreur" 3 "$c"; contient "garde SQL 1 protege -> motif" "GARDE: slug protege"; rien_efface "garde SQL 1 protege"
c=$(sql_direct "{$L,$T}" "{lepicurien,mon-etablissement-2}")
code_est "garde SQL 1, ids et slugs discordants -> erreur" 3 "$c"; contient "garde SQL 1 discordance -> motif" "ne resolvent pas exactement"; rien_efface "garde SQL 1 discordance"

# --- Negatif : une ligne d'un autre restaurant liee a un restaurant vise ---------
semer
# Donnee corrompue simulee : un declencheur refuse normalement ce croisement, il est
# contourne ICI, sur le banc seulement, pour prouver que le script le detecte.
psql "$U" -X -q -v ON_ERROR_STOP=1 -c "set session_replication_role = replica" \
  -c "insert into public.menu_items (tenant_id, category_id, name, price) values ('$T','c1111111-0000-0000-0000-000000000001','Croise',100)" \
  || { echo "effacer-tenants-test: ERROR ligne croisee"; exit 1; }
c=$(lancer --banc-test effacer)
code_est "ligne d'un autre restaurant liee -> code 1" 1 "$c"; contient "ligne liee -> motif" "lignes d'autres restaurants sont liees"
absent "ligne liee : refus AVANT la sauvegarde" "SAUVEGARDE"

# --- Negatif : une commande d'un autre restaurant pointe un membre vise (SET NULL) --
semer
psql "$U" -X -q -v ON_ERROR_STOP=1 -c "set session_replication_role = replica" \
  -c "insert into auth.users (id, email) values ('88888888-8888-8888-8888-888888888888','membre@banc.test')" \
  -c "insert into public.admin_users (id, tenant_id, user_id, email, postes, is_active) values ('a8888888-0000-0000-0000-000000000001','$L','88888888-8888-8888-8888-888888888888','membre@banc.test','{manager}',true)" \
  -c "update public.orders set assigned_to = 'a8888888-0000-0000-0000-000000000001' where tenant_id = '$T'" \
  || { echo "effacer-tenants-test: ERROR set null croise"; exit 1; }
c=$(lancer --banc-test effacer)
code_est "commande d'un autre restaurant -> membre vise (SET NULL) -> code 1" 1 "$c"
contient "SET NULL croise -> motif" "lignes d'autres restaurants sont liees"; contient "SET NULL croise -> contrainte nommee" "orders_assigned_to_fkey"
absent "SET NULL croise : refus AVANT la sauvegarde" "SAUVEGARDE"

# --- Negatif : un autre restaurant cite un fichier vise ---------------------------
semer
psql "$U" -X -q -c "update public.menu_items set image_url = 'https://x.supabase.co/storage/v1/object/public/menu-items/lepicurien/poulet.jpg' where tenant_id = '$T'"
c=$(lancer --banc-test effacer)
code_est "fichier vise cite par un autre restaurant -> code 1" 1 "$c"
contient "fichier cite ailleurs -> motif" "citent des fichiers des restaurants vises"
absent "fichier cite ailleurs : refus AVANT la sauvegarde" "SAUVEGARDE"; rien_efface "fichier cite ailleurs"

# --- Negatif : un autre restaurant perdrait une ligne -> ROLLBACK -----------------
semer
psql "$U" -X -q <<SQL
create function public.banc_effet_cache() returns trigger language plpgsql as \$\$
begin delete from public.zones where tenant_id = '$T'; return old; end \$\$;
create trigger banc_effet_cache after delete on public.zones for each row
  when (old.tenant_id = '$L') execute function public.banc_effet_cache();
SQL
c=$(lancer --banc-test effacer)
code_est "autre restaurant ampute par un declencheur -> code 1" 1 "$c"
contient "sauvegarde verifiee avant la tentative" "SAUVEGARDE VERIFIEE par restauration complete"
contient "garde de comptage declenchee" "un autre restaurant perdrait, gagnerait ou verrait modifiees"
contient "transaction annulee annoncee" "transaction annulee"
absent "pas de TRANSACTION VALIDEE" "effacer: TRANSACTION VALIDEE"
rien_efface "rollback"
egal "zone du temoin intacte" 1 "$(compte "select count(*) from public.zones where tenant_id = '$T'")"
psql "$U" -X -q -c "drop trigger banc_effet_cache on public.zones; drop function public.banc_effet_cache()"

# --- Negatif : declencheur DIFFERE qui MODIFIE (sans effacer) un autre restaurant ---
semer
psql "$U" -X -q <<SQL
create function public.banc_modif_cachee() returns trigger language plpgsql as \$\$
begin update public.zones set name = 'Modifiee' where tenant_id = '$T'; return old; end \$\$;
create constraint trigger banc_modif_cachee after delete on public.zones deferrable initially deferred
  for each row when (old.tenant_id = '$L') execute function public.banc_modif_cachee();
SQL
c=$(lancer --banc-test effacer)
code_est "autre restaurant modifie par un declencheur differe -> code 1" 1 "$c"
contient "empreinte : modification vue" "contenu modifie"
absent "modification : pas de TRANSACTION VALIDEE" "effacer: TRANSACTION VALIDEE"
rien_efface "modification differee"
egal "zone du temoin non modifiee" Terrasse "$(compte "select name from public.zones where tenant_id = '$T'")"
psql "$U" -X -q -c "drop trigger banc_modif_cachee on public.zones; drop function public.banc_modif_cachee()"

# --- Reprise : Storage refuse apres COMMIT, puis etape fichiers --------------------
semer
touch "$FAUX/refus_delete"
c=$(lancer --banc-test effacer)
rm -f "$FAUX/refus_delete"
code_est "Storage refuse apres COMMIT -> code 1" 1 "$c"
contient "Storage refuse : base effacee annoncee" "effacer: TRANSACTION VALIDEE"
contient "Storage refuse : commande de reprise donnee" "scripts/effacer-tenants-test.sh fichiers "
egal "Storage refuse : restaurants effaces en base" 3 "$(compte "select count(*) from public.tenants")"
egal "Storage refuse : fichiers encore la" 5 "$(compte "select count(*) from storage.objects")"
LISTE_R="$(sed -n 's/.*scripts\/effacer-tenants-test.sh fichiers \(.*\.liste\)$/\1/p' "$FAUX/sortie" | tail -1)"
egal "liste des identifiants effaces ecrite en 600" 600 "$(stat -c %a "$LISTE_R.ids" 2>/dev/null || stat -f %Lp "$LISTE_R.ids")"
egal "liste des identifiants = les 2 effaces" "$L,$M" "$(sort "$LISTE_R.ids" | paste -sd, -)"
# UUID absent de la base mais hors des 2 identifiants effaces (restaurant efface plus tot) : refuse.
printf 'menu-items\t%s/vieux.jpg\n' "77777777-7777-7777-7777-777777777777" > "$t/orphelin.liste"; cp "$LISTE_R.ids" "$t/orphelin.liste.ids"
psql "$U" -X -q -c "insert into storage.objects (bucket_id, name) values ('menu-items','77777777-7777-7777-7777-777777777777/vieux.jpg')"
c=$(lancer --banc-test fichiers "$t/orphelin.liste")
code_est "fichiers : UUID absent de la base hors des 2 ids -> code 1" 1 "$c"; contient "UUID orphelin -> motif" "ni un des deux identifiants effaces"
egal "UUID orphelin : fichier non supprime" 1 "$(compte "select count(*) from storage.objects where name like '77777777-%'")"
psql "$U" -X -q -c "delete from storage.objects where name like '77777777-%'"
printf 'menu-items\t%s/a.jpg\n' "$L" > "$t/sans-ids.liste"
c=$(lancer --banc-test fichiers "$t/sans-ids.liste")
code_est "fichiers : liste sans fichier .ids -> code 1" 1 "$c"; contient "liste sans .ids -> motif" "seule une liste ecrite par l'etape effacer"
printf 'menu-items\t%s/riz.jpg\n' "$T" > "$t/vivant.liste"; printf '%s\n%s\n' "$T" "$M" > "$t/vivant.liste.ids"
c=$(lancer --banc-test fichiers "$t/vivant.liste")
code_est "fichiers : dossier d'un restaurant vivant -> code 1" 1 "$c"; contient "dossier vivant -> motif" "encore en base"
printf 'menu-items\tautre/x.jpg\n' > "$t/etranger.liste"; cp "$LISTE_R.ids" "$t/etranger.liste.ids"
c=$(lancer --banc-test fichiers "$t/etranger.liste")
code_est "fichiers : dossier etranger -> code 1" 1 "$c"; contient "dossier etranger -> motif" "ni un des deux slugs"
egal "refus fichiers : rien supprime" 5 "$(compte "select count(*) from storage.objects")"
c=$(lancer --banc-test fichiers "$LISTE_R")
code_est "fichiers : reprise -> code 0" 0 "$c"; contient "reprise terminee" "FICHIERS TERMINE"
contient "reprise : autres dossiers controles" "des autres dossiers intacts"
egal "reprise : fichiers vises effaces, autres intacts" "menu-items/$T/riz.jpg,menu-items/lepicurien-bis/x.jpg" \
  "$(compte "select string_agg(bucket_id || '/' || name, ',' order by name) from storage.objects")"
c=$(lancer --banc-test fichiers "$LISTE_R")
code_est "fichiers : relance (idempotente) -> code 0" 0 "$c"; contient "relance terminee" "FICHIERS TERMINE"

# --- Temoin positif ------------------------------------------------------------------
semer
photo_autres "$t/avant.txt"
c=$(lancer --banc-test inventaire)
code_est "inventaire -> code 0" 0 "$c"; contient "inventaire termine" "INVENTAIRE TERMINE"
contient "inventaire : blocage restrict liste" "order_items_menu_item_id_fkey"
contient "inventaire : fichiers listes" "lepicurien"
rien_efface "inventaire (lecture seule)"
c=$(lancer --banc-test effacer)
code_est "effacer -> code 0" 0 "$c"; contient "TERMINE" "effacer-tenants: TERMINE"
contient "restauration verifiee" "restauration: OK"
contient "controle 9" "controle 9 OK (__platform)"
contient "residus annonces : journal en ajout seul" "RESIDUS CONSERVES (par construction) : account_deletion_log : "
contient "residus annonces : journal de plateforme" "platform_audit_log : 1 ligne(s) passees a tenant_id NULL"
contient "verification apres commit" "effacer: verification comptes OK"
egal "les 2 restaurants vises n'existent plus" 0 "$(compte "select count(*) from public.tenants where slug in ('lepicurien','mon-etablissement-2')")"
egal "commandes de lepicurien effacees" 0 "$(compte "select count(*) from public.orders where tenant_id = '$L'")"
egal "les 3 autres restaurants sont la" "__platform,atfood-demo-apple,temoin" "$(compte "select string_agg(slug, ',' order by slug) from public.tenants")"
photo_autres "$t/apres.txt"
cmp -s "$t/avant.txt" "$t/apres.txt" && [ -s "$t/avant.txt" ]; verdict "autres restaurants : memes comptes dans chaque table" $?
egal "fichiers vises effaces par l'API, fichiers des autres intacts" "menu-items/$T/riz.jpg,menu-items/lepicurien-bis/x.jpg" \
  "$(compte "select string_agg(bucket_id || '/' || name, ',' order by name) from storage.objects")"
egal "journal de plateforme conserve (tenant_id a NULL)" 1 "$(compte "select count(*) from public.platform_audit_log where tenant_id is null and action = 'essai'")"
egal "registre de stock de lepicurien efface" 0 "$(compte "select count(*) from public.stock_movements where tenant_id = '$L'")"
egal "registre de stock du temoin intact" 1 "$(compte "select count(*) from public.stock_movements where tenant_id = '$T'")"
egal "recette du temoin intacte" 1 "$(compte "select count(*) from public.recipes where tenant_id = '$T'")"
egal "effacement du registre trace (lepicurien, 1 mouvement, voie explicite)" 1 \
  "$(compte "select count(*) from public.platform_audit_log where action = 'stock_ledger.erase_authorized' and target_id = '$L' and tenant_id is null and (metadata->>'mouvements')::int = 1 and reason = 'effacer-tenants-test'")"
egal "pas de seconde trace par la cascade" 0 "$(compte "select count(*) from public.platform_audit_log where action = 'stock_ledger.erased_with_tenant'")"
grep -q "DELETE" "$FAUX/curl.log"; verdict "suppression Storage par l'API (DELETE)" $?
! grep -q "$EFFACER_BANC_CLE" "$FAUX/curl.log" "$FAUX/sortie"; verdict "cle Storage absente de la ligne de commande et de la sortie" $?
ls "$t"/home/attabl-backup-*-avant-effacement.dump >/dev/null 2>&1; verdict "sauvegarde conservee dans HOME" $?
g=$(find "$t/home" -maxdepth 1 -name 'attabl-backup-*-fichiers' | sort | tail -1)
egal "3 fichiers copies avant suppression" 3 "$(find "$g" -type f | wc -l | tr -d ' ')"
f=$(find "$t/home" -name 'attabl-effacement-*-effacer.txt' | sort | tail -1); egal "rapport en 600" 600 "$(stat -c %a "$f" 2>/dev/null || stat -f %Lp "$f")"
if [ -e "$RACINE/out" ]; then verdict "out/ nettoye apres la restauration" 1; else verdict "out/ nettoye apres la restauration" 0; fi
c=$(lancer --banc-test effacer)
code_est "relance apres succes -> code 1" 1 "$c"; contient "relance apres succes -> motif" "ne designent pas exactement deux"
absent "relance apres succes : rien entrepris" "SAUVEGARDE"
egal "relance apres succes : autres restaurants intacts" 3 "$(compte "select count(*) from public.tenants")"

# --- Temoin negatif du controle 9 : un restaurant vivant sans proprietaire en plus ---
semer
psql "$U" -X -q -v ON_ERROR_STOP=1 -c "insert into public.tenants (id, slug, name) values ('66666666-6666-6666-6666-666666666666','sans-proprio','Sans proprio')" >/dev/null
c=$(lancer --banc-test effacer)
code_est "controle 9 different de __platform -> code non nul" 1 "$c"
contient "controle 9 different de __platform -> message d'echec" "VERIFICATION controle 9"
absent "controle 9 different de __platform -> pas de controle 9 OK" "controle 9 OK"

if [ "$echec" = 0 ]; then echo "effacer-tenants-test: $reussis/$total passed"; else echo "effacer-tenants-test: FAILED ($reussis/$total)"; exit 1; fi
