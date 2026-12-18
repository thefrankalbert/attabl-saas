#!/usr/bin/env bash
# Tests de CONCURRENCE du registre de stock (programme STOCK, lot C).
#
# POURQUOI PAS DANS LE pgTAP. Un fichier pgTAP tourne dans UNE session : il ne
# peut pas faire se croiser deux transactions. Ici pgbench lance 16 clients en
# parallele sur une vraie base jetable ou le schema est charge.
#
#   STOCK_CONCURRENCE_TEST_DB_URL=postgresql://...@127.0.0.1:<port>/<base> \
#     bash scripts/__tests__/stock-concurrence.test.sh
#
# Sans la variable, le test est saute (la boucle des tests de scripts de la CI
# n'a pas de base). La CI pgTAP le lance apres scripts/run-pgtap.sh, sur la
# base qu'il vient de construire (.github/workflows/pgtap.yml). Refuse toute
# base qui n'est pas sur 127.0.0.1 ou localhost.
#
# Scenarios (16 clients, 3 secondes chacun) :
#   C1  rejeux concurrents de la vente des MEMES 40 commandes (hors ligne,
#       double clic) : chaque commande deduite une seule fois ;
#   C2  receptions et pertes concurrentes sur les memes produits, melangees a
#       des tentatives de modifier ou supprimer un mouvement : stock = somme
#       des mouvements, 0 tentative reussie ;
#   C3  rejeux concurrents de l'annulation des memes commandes : recredit une
#       seule fois, stock revenu exactement au niveau d'avant les ventes.
# Fin : le restaurant de test est supprime (cascade autorisee, restaurant
# disparu) et rien ne reste.
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1

URL="${STOCK_CONCURRENCE_TEST_DB_URL:-}"
if [ -z "$URL" ]; then
  echo "stock-concurrence: saute (STOCK_CONCURRENCE_TEST_DB_URL absente)"
  exit 0
fi
case "$URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "stock-concurrence: REFUS base non locale"; exit 1 ;;
esac
for d in /opt/homebrew/opt/postgresql@17/bin /usr/lib/postgresql/17/bin; do
  [ -x "$d/pgbench" ] && export PATH="$d:$PATH" && break
done
command -v pgbench >/dev/null || { echo "stock-concurrence: ERROR pgbench introuvable"; exit 1; }

T=fb000000-0000-4000-8000-00000000000a
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
OK=0
KO=0
q() { psql "$URL" -X -q -A -t -v ON_ERROR_STOP=1 -c "$1"; }
verifier() { # nom, attendu, obtenu
  if [ "$2" = "$3" ]; then echo "ok - $1"; OK=$((OK + 1))
  else echo "not ok - $1 (attendu $2, obtenu $3)"; KO=$((KO + 1)); fi
}
bench() { # fichier de script
  # Les fonctions du registre exigent le role de service dans les claims (comme l'API serveur).
  PGOPTIONS='-c request.jwt.claims={"role":"service_role"}' pgbench "$URL" -n -c 16 -j 4 -T 3 -f "$1" >"$TMP/bench.log" 2>&1 \
    || { echo "stock-concurrence: ERROR pgbench"; tail -5 "$TMP/bench.log"; exit 1; }
}

# --- Jeu de test : 1 restaurant, 3 produits, 1 plat (3 produits), 40 commandes de 2 plats.
psql "$URL" -X -q -v ON_ERROR_STOP=1 >/dev/null <<SQL || { echo "stock-concurrence: ERROR jeu de test"; exit 1; }
delete from public.tenants where id = '$T';
insert into public.tenants (id, slug, name, is_active, subscription_plan, subscription_status)
values ('$T', 'stock-concurrence', 'Concurrence', true, 'business', 'active');
insert into public.ingredients (id, tenant_id, name, unit, current_stock)
select ('fb100000-0000-4000-8000-00000000000' || n)::uuid, '$T', 'Produit ' || n, 'kg', 0 from generate_series(1, 3) n;
insert into public.categories (id, tenant_id, name) values ('fb200000-0000-4000-8000-000000000001', '$T', 'Plats');
insert into public.menu_items (id, tenant_id, category_id, name, price)
values ('fb300000-0000-4000-8000-000000000001', '$T', 'fb200000-0000-4000-8000-000000000001', 'Plat', 1000);
insert into public.recipes (tenant_id, menu_item_id, ingredient_id, quantity_needed)
select '$T', 'fb300000-0000-4000-8000-000000000001', ('fb100000-0000-4000-8000-00000000000' || n)::uuid, 0.125 * n
  from generate_series(1, 3) n;
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status)
select ('fb400000-0000-4000-8000-' || lpad(o::text, 12, '0'))::uuid, '$T', 'C-' || o, 2000, 2000, 'pending', 'pending'
  from generate_series(1, 40) o;
insert into public.order_items (order_id, menu_item_id, quantity, price_at_order, item_name, tenant_id)
select ('fb400000-0000-4000-8000-' || lpad(o::text, 12, '0'))::uuid, 'fb300000-0000-4000-8000-000000000001', 2, 1000, 'Plat', '$T'
  from generate_series(1, 40) o;
set request.jwt.claims = '{"role":"service_role"}';
select public.adjust_ingredient_stock_tx('$T', ('fb100000-0000-4000-8000-00000000000' || n)::uuid, 1000, 'manual_add')
  from generate_series(1, 3) n;
drop table if exists public.zz_stock_concurrence_interdit;
create table public.zz_stock_concurrence_interdit (n int);
SQL

stock() { q "select string_agg(current_stock::text, ',' order by id) from public.ingredients where tenant_id = '$T'"; }
ecarts() { q "select count(*) from public.ingredients i where i.tenant_id = '$T'
  and i.current_stock <> (select coalesce(sum(quantity), 0) from public.stock_movements sm where sm.ingredient_id = i.id)"; }
AVANT="$(stock)"

# --- C1 : rejeux concurrents des ventes
cat >"$TMP/c1.sql" <<SQL
\set o random(1, 40)
select public.destock_order(('fb400000-0000-4000-8000-' || lpad(:o::text, 12, '0'))::uuid, '$T');
SQL
bench "$TMP/c1.sql"
# Rejeu final sequentiel : chaque commande passe au moins une fois.
q "select count(public.destock_order(('fb400000-0000-4000-8000-' || lpad(o::text, 12, '0'))::uuid, '$T')) from generate_series(1, 40) o" >/dev/null
verifier "C1: 40 commandes x 3 produits = 120 sorties, aucune en double" 120 \
  "$(q "select count(*) from public.stock_movements where tenant_id = '$T' and movement_type = 'order_destock'")"
verifier "C1: chaque produit baisse d'exactement 40 x 2 x sa recette" "990.000,980.000,970.000" "$(stock)"
verifier "C1: stock = somme des mouvements" 0 "$(ecarts)"

# --- C2 : receptions, pertes et tentatives interdites melangees
cat >"$TMP/c2.sql" <<SQL
\set p random(1, 3)
\set k random(1, 3)
\if :k = 1
select public.adjust_ingredient_stock_tx('$T', ('fb100000-0000-4000-8000-00000000000' || :p)::uuid, 1.5, 'manual_add');
\elif :k = 2
select public.record_loss_tx('$T', ('fb100000-0000-4000-8000-00000000000' || :p)::uuid, 0.5, 'breakage');
\else
do \$\$ begin
  update public.stock_movements set quantity = quantity + 1
   where id = (select id from public.stock_movements where tenant_id = '$T' order by random() limit 1);
  insert into public.zz_stock_concurrence_interdit values (1);
exception when insufficient_privilege then null; end \$\$;
\endif
SQL
bench "$TMP/c2.sql"
verifier "C2: stock = somme des mouvements apres receptions et pertes concurrentes" 0 "$(ecarts)"
verifier "C2: aucune modification de mouvement n'a reussi" 0 "$(q "select count(*) from public.zz_stock_concurrence_interdit")"
ATTENDU_C2="$(q "select string_agg((1000 - 80 * 0.125 * n + coalesce((select sum(quantity) from public.stock_movements sm
  where sm.ingredient_id = ('fb100000-0000-4000-8000-00000000000' || n)::uuid and sm.movement_type in ('manual_add', 'loss')), 0) - 1000)::numeric(10,3)::text, ',' order by n)
  from generate_series(1, 3) n")"
verifier "C2: stock = depart - ventes + receptions - pertes" "$ATTENDU_C2" "$(stock)"
STOCK_C2="$(stock)"

# --- C3 : rejeux concurrents des annulations
cat >"$TMP/c3.sql" <<SQL
\set o random(1, 40)
select public.restock_order(('fb400000-0000-4000-8000-' || lpad(:o::text, 12, '0'))::uuid, '$T');
SQL
bench "$TMP/c3.sql"
q "select count(public.restock_order(('fb400000-0000-4000-8000-' || lpad(o::text, 12, '0'))::uuid, '$T')) from generate_series(1, 40) o" >/dev/null
verifier "C3: 120 remises en stock, aucune en double" 120 \
  "$(q "select count(*) from public.stock_movements where tenant_id = '$T' and movement_type = 'order_restock'")"
verifier "C3: stock = stock de C2 + exactement ce que les ventes avaient pris" \
  "$(q "select string_agg((split_part('$STOCK_C2', ',', n)::numeric + 80 * 0.125 * n)::numeric(10,3)::text, ',' order by n) from generate_series(1, 3) n")" "$(stock)"
verifier "C3: stock = somme des mouvements" 0 "$(ecarts)"

# --- Nettoyage : le restaurant part avec son registre (cascade autorisee).
q "drop table public.zz_stock_concurrence_interdit; delete from public.tenants where id = '$T'" >/dev/null 2>"$TMP/fin.err"
verifier "fin: le restaurant de test et son registre sont supprimes" 0 \
  "$(q "select count(*) from public.stock_movements where tenant_id = '$T'")"
[ -n "$AVANT" ] || KO=$((KO + 1))

if [ "$KO" -gt 0 ]; then echo "stock-concurrence: $KO failed"; exit 1; fi
echo "stock-concurrence: $OK/$OK passed"
