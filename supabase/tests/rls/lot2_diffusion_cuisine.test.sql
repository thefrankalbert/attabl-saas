-- Diffusion privee de la cuisine `kitchen:<restaurant>` (conception-lot2 C.4,
-- F.1) : un message est REELLEMENT ecrit, sans montant ni orders.id, lisible
-- par la seule cuisine du restaurant, et une panne ne bloque jamais une
-- commande.
--
-- POURQUOI CE TEST EXISTE. Apres L2-B, l'ecran cuisine ne peut plus s'abonner
-- aux changements de `orders` (il ne lit plus la table). Il ecoute un canal
-- prive alimente par le declencheur diffuser_commande_cuisine. Une diffusion
-- muette (L3) laisserait l'ecran sans mise a jour, sans erreur nulle part ;
-- une charge utile trop riche rouvrirait les montants ou orders.id ; une
-- politique trop large ouvrirait le canal de A a B.
--
-- Le banc porte realtime.messages, realtime.send et realtime.topic() a
-- l'identique de Supabase (bootstrap.sql). realtime.send pose lui-meme
-- `realtime.topic` dans la transaction : chaque lecture sous politique pose
-- donc le sujet juste avant.
--
-- Cas : insertion et changement de statut ecrivent un message ; charge utile
-- {op, source, id = kitchen_id, status, zone} ; politique : cuisinier de A oui,
-- cuisinier de B non, caissier de A non ; supprimer 50 lignes n'ecrit rien
-- (N10) alors que supprimer la COMMANDE ecrit un message ; realtime.send qui
-- leve : la commande passe, aucun message, et le compteur non transactionnel
-- prouve que l'envoi a bien ete tente puis rattrape (l'avertissement lui-meme
-- ne peut pas etre capture en SQL).
--
-- Execution: scripts/run-pgtap.sh, ou psql "$LOCAL_DB" -f ce fichier depuis la
-- racine du depot.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
\ir ../lot2_jeu_commun.sql

select plan(19);

create temp table lot2_ids as select o.id::text as id from public.orders o;
grant select on lot2_ids to authenticated;

-- ===========================================================================
-- 1. Insertion et changement de statut : un message chacun
-- ===========================================================================
delete from realtime.messages;
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status)
values ('c2000000-0000-4000-8000-000000000341', 'c2000000-0000-4000-8000-00000000000a', 'L2-41', 12500, 12500, 'pending', 'pending');
insert into lot2_ids values ('c2000000-0000-4000-8000-000000000341');

select is((select count(*) from realtime.messages m
            where m.topic = 'kitchen:c2000000-0000-4000-8000-00000000000a'
              and m.private is true and m.extension = 'broadcast' and m.event = 'change'
              and m.payload ->> 'op' = 'INSERT' and m.payload ->> 'source' = 'orders'
              and m.payload ->> 'id' = (select kitchen_id::text from public.orders where id = 'c2000000-0000-4000-8000-000000000341')),
          1::bigint, 'insertion d''une commande : un message prive est ecrit sur kitchen:<A>, id = kitchen_id');

delete from realtime.messages;
update public.orders set status = 'preparing' where id = 'c2000000-0000-4000-8000-000000000341';
select is((select count(*) from realtime.messages m
            where m.topic = 'kitchen:c2000000-0000-4000-8000-00000000000a'
              and m.payload ->> 'op' = 'UPDATE' and m.payload ->> 'status' = 'preparing'),
          1::bigint, 'changement de statut : un message est ecrit avec le nouveau statut');

insert into public.order_items (id, order_id, menu_item_id, quantity, price_at_order, item_name)
values ('c2000000-0000-4000-8000-000000000441', 'c2000000-0000-4000-8000-000000000341',
        'c2000000-0000-4000-8000-000000000611', 2, 6250, 'Riz gras');
select is((select count(*) from realtime.messages m
            where m.topic = 'kitchen:c2000000-0000-4000-8000-00000000000a'
              and m.payload ->> 'source' = 'order_items' and m.payload ->> 'op' = 'INSERT'),
          1::bigint, 'ajout d''une ligne : un message est ecrit (source order_items)');

-- ===========================================================================
-- 2. Charge utile : ni montant ni orders.id
-- ===========================================================================
select is((select count(*) from realtime.messages m
            where m.topic like 'kitchen:%'
              and exists (select 1 from lot2_ids i where strpos(m.payload::text, i.id) > 0)),
          0::bigint, 'charge utile : aucun orders.id dans un message de cuisine');
select is((select count(*) from realtime.messages m, jsonb_object_keys(m.payload) k
            where m.topic like 'kitchen:%' and k not in ('op', 'source', 'id', 'status', 'zone')),
          0::bigint, 'charge utile : seulement op, source, id, status, zone (aucun montant)');
-- Valeurs comparees une a une (jsonb_each_text) : chercher '6250' dans tout
-- payload::text echouait des qu'un uuid aleatoire contenait ces chiffres.
select is((select count(*) from realtime.messages m, jsonb_each_text(m.payload) v
            where m.topic like 'kitchen:%' and v.value in ('12500', '6250')),
          0::bigint, 'charge utile : ni le total (12500) ni le prix de ligne (6250)');
-- Temoin : la meme recherche voit un montant quand il y en a un, et ignore
-- un uuid qui contient les memes chiffres.
select is((select count(*) from jsonb_each_text(
             '{"total": 12500, "id": "c2000000-0000-4000-8000-000062500000"}'::jsonb) v
            where v.value in ('12500', '6250')),
          1::bigint, 'temoin : la recherche voit un montant, pas un uuid qui en contient les chiffres');
-- Temoin : le canal public order:<id> (declencheur existant) porte bien
-- orders.id, la recherche saurait le voir.
select ok((select count(*) from realtime.messages m
            where exists (select 1 from lot2_ids i where strpos(m.payload::text, i.id) > 0)) >= 1,
  'temoin : la recherche trouve orders.id dans le message du canal public order:<id>');

-- ===========================================================================
-- 3. Politique cuisine_ecoute_son_restaurant
-- ===========================================================================
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000104"}';
select set_config('realtime.topic', 'kitchen:c2000000-0000-4000-8000-00000000000a', true);
select is((select count(*) from realtime.messages where topic = 'kitchen:c2000000-0000-4000-8000-00000000000a'), 2::bigint,
  'politique : le cuisinier de A lit les 2 messages de kitchen:<A> (statut, ligne)');

set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000122"}';
select set_config('realtime.topic', 'kitchen:c2000000-0000-4000-8000-00000000000a', true);
select is((select count(*) from realtime.messages where topic = 'kitchen:c2000000-0000-4000-8000-00000000000a'), 0::bigint,
  'politique : le cuisinier de B ne lit rien sur kitchen:<A>');

set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106"}';
select set_config('realtime.topic', 'kitchen:c2000000-0000-4000-8000-00000000000a', true);
select is((select count(*) from realtime.messages where topic = 'kitchen:c2000000-0000-4000-8000-00000000000a'), 0::bigint,
  'politique : le caissier de A (sans kitchen.track) ne lit rien sur kitchen:<A>');
reset role;

-- ===========================================================================
-- 4. N10 : 50 lignes supprimees, aucun message ; la commande supprimee, un
-- ===========================================================================
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status)
values ('c2000000-0000-4000-8000-000000000342', 'c2000000-0000-4000-8000-00000000000a', 'L2-42', 50000, 50000, 'pending', 'pending');
insert into public.order_items (order_id, menu_item_id, quantity, price_at_order, item_name)
select 'c2000000-0000-4000-8000-000000000342', 'c2000000-0000-4000-8000-000000000611', 1, 1000, 'Plat ' || g
  from generate_series(1, 50) g;
delete from realtime.messages;
delete from public.order_items where order_id = 'c2000000-0000-4000-8000-000000000342';
select is((select count(*) from public.order_items where order_id = 'c2000000-0000-4000-8000-000000000342'), 0::bigint,
  'N10 : les 50 lignes sont bien supprimees');
select is((select count(*) from realtime.messages where topic like 'kitchen:%'), 0::bigint,
  'N10 : supprimer 50 lignes n''ecrit aucun message');
delete from public.orders where id = 'c2000000-0000-4000-8000-000000000342';
select is((select count(*) from realtime.messages m
            where m.topic = 'kitchen:c2000000-0000-4000-8000-00000000000a'
              and m.payload ->> 'op' = 'DELETE' and m.payload ->> 'source' = 'orders'),
          1::bigint, 'temoin N10 : supprimer la COMMANDE ecrit un message');

-- ===========================================================================
-- 5. Panne de diffusion : la commande passe quand meme
-- ===========================================================================
create temp sequence lot2_envois;
grant usage on sequence lot2_envois to public;
create or replace function realtime.send(payload jsonb, event text, topic text, private boolean default true)
returns void language plpgsql as $f$
begin
  perform nextval('pg_temp.lot2_envois');   -- non transactionnel : survit au rattrapage
  raise exception 'panne simulee de realtime.send';
end;
$f$;
delete from realtime.messages;

select lives_ok(
  $$insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status)
    values ('c2000000-0000-4000-8000-000000000343', 'c2000000-0000-4000-8000-00000000000a', 'L2-43', 1000, 1000, 'pending', 'pending')$$,
  'panne de realtime.send : l''insertion de la commande passe (exception rattrapee, avertissement emis)');
select is((select count(*) from public.orders where id = 'c2000000-0000-4000-8000-000000000343'), 1::bigint,
  'panne de realtime.send : la commande existe');
select ok((select last_value >= 1 from pg_temp.lot2_envois),
  'panne de realtime.send : l''envoi a bien ete tente puis rattrape (compteur non transactionnel)');
select is((select count(*) from realtime.messages where topic like 'kitchen:%'), 0::bigint,
  'panne de realtime.send : aucun message de cuisine ecrit');
-- Un geste de cuisine par la vue passe lui aussi. L'identifiant de cuisine est
-- lu AVANT de prendre le jeton : une fois L2-B appliquee, le cuisinier ne lit
-- plus orders.
select kitchen_id as k343 from public.orders where id = 'c2000000-0000-4000-8000-000000000343' \gset
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000104"}';
update public.kitchen_orders set status = 'preparing' where id = :'k343';
reset role;
select is((select status from public.orders where id = 'c2000000-0000-4000-8000-000000000343'), 'preparing',
  'panne de realtime.send : le cuisinier fait avancer la commande par la vue');

select * from finish();
rollback;
