-- Lot 2 (V3, W3) : la branche "non soldee" de la politique de lecture de la
-- caisse et l'index partiel idx_orders_non_soldees disent la MEME chose.
--
-- POURQUOI CE TEST EXISTE. Sans index utilisable, la liste des commandes d'un
-- poste de caisse relit tout l'historique du restaurant a chaque requete (V3).
-- PostgreSQL reecrit le texte d'une politique et celui d'un index chacun a sa
-- facon (`payment_status` est un character varying) : comparer deux textes ne
-- prouve rien. La seule preuve est le PLAN : l'optimiseur n'utilise un index
-- partiel que s'il demontre que la requete implique son predicat.
--
-- DEUX PREUVES PAR LE PLAN, chacune avec son temoin (index supprime dans la
-- transaction : il n'est plus nomme).
--   1. Attendu de la conception (F.1) : sous le jeton d'un caissier, le plan
--      de la liste des commandes nomme idx_orders_non_soldees. Donnees :
--      40 restaurants et 40 000 commandes, plus 5 000 commandes de A, presque
--      toutes anciennes et soldees, puis ANALYZE.
--      ECART MESURE le 2026-11-28 (ecarts-lot2-phase-a.md, E3) : la branche
--      caisse commence par `tenant_id = ANY (...)`, que l'optimiseur sert par
--      un index sur tenant_id seul ; les bornes de journee ne sont connues
--      qu'a l'execution et il ne choisit jamais les index de branche. Ce que
--      le test verrouille a la place : aucun parcours sequentiel de orders.
--   2. Identite des predicats : la branche "non soldee" est extraite telle que
--      la base l'a STOCKEE dans la politique (pg_policies), puis posee comme
--      filtre ; le plan nomme alors l'index partiel. Aucun texte de predicat
--      n'est recopie dans ce test.
--
-- CLASSEMENT. Chaque valeur admise par orders_payment_status_check (lue dans
-- la contrainte, pas recopiee), plus NULL : une commande ancienne de chaque
-- valeur est lue (non soldee) ou non (soldee) par le caissier.

begin;
create extension if not exists pgtap with schema extensions;
-- Fixture : les fonctions d'aide de ce test (pg_temp, storage, migrations
-- rejouees) sont creees par postgres, qui ne donne plus EXECUTE a PUBLIC par
-- defaut depuis 20261212090000 (etat de la production). Rendu le temps de la
-- transaction seulement (rollback final).
alter default privileges for role postgres grant execute on functions to public;
set local search_path = public, extensions;
\ir ../lot2_jeu_commun.sql

select plan(9);

insert into public.tenants (id, slug, name, is_active, subscription_plan, subscription_status)
select ('c2000000-0000-4000-8000-0000000009' || lpad(g::text, 2, '0'))::uuid, 'lot2-p' || g, 'P' || g,
       true, 'business', 'active'
  from generate_series(1, 40) g;
insert into public.orders (tenant_id, order_number, subtotal, total, status, payment_status, paid_at, created_at)
select ('c2000000-0000-4000-8000-0000000009' || lpad((1 + g % 40)::text, 2, '0'))::uuid, 'Q-' || g, 1000, 1000,
       'delivered', 'paid', now() - make_interval(days => 2 + g % 300), now() - make_interval(days => 2 + g % 300)
  from generate_series(1, 40000) g;
-- A : 5 000 commandes, une sur cent non soldee.
insert into public.orders (tenant_id, order_number, subtotal, total, status, payment_status, paid_at, created_at)
select 'c2000000-0000-4000-8000-00000000000a', 'P-' || g, 1000, 1000,
       case when g % 100 = 0 then 'pending' else 'delivered' end,
       case when g % 100 = 0 then 'pending' else 'paid' end,
       case when g % 100 = 0 then null else now() - make_interval(days => 2 + g % 300) end,
       now() - make_interval(days => 2 + g % 300)
  from generate_series(1, 5000) g;
analyze public.orders;

-- Plan d'une requete, sous le role courant (SECURITY INVOKER : la RLS joue).
create function pg_temp.plan(p_requete text) returns text
language plpgsql as $$
declare
  r record;
  v text := '';
begin
  for r in execute 'explain (costs off) ' || p_requete loop
    v := v || r."QUERY PLAN" || E'\n';
  end loop;
  return v;
end;
$$;

-- Branche "non soldee" telle que la base l'a stockee dans la politique.
create temp table branche on commit drop as
select substring(qual from '\(\(\(payment_status IS NULL\).*?''cancelled''::text\)\)') as texte
  from pg_policies
 where schemaname = 'public' and tablename = 'orders' and policyname = 'Admins can view own tenant orders';

select isnt((select texte from branche), null,
  'la branche non soldee est bien presente dans la politique stockee');

\set liste_caisse 'select id, order_number, total, status, payment_status from public.orders where tenant_id = ''c2000000-0000-4000-8000-00000000000a'''

set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106"}';
select doesnt_match(pg_temp.plan(:'liste_caisse'), 'Seq Scan on orders',
  'plan de la liste des commandes sous le jeton du caissier : aucun parcours sequentiel de orders');
select matches(pg_temp.plan(:'liste_caisse'), 'Index',
  'temoin : ce plan passe bien par un index');
reset role;

set local enable_seqscan = off;
select matches(pg_temp.plan('select id from public.orders where tenant_id = ''c2000000-0000-4000-8000-00000000000a'' and '
                            || (select texte from branche)),
  'idx_orders_non_soldees',
  'identite : la branche stockee, posee en filtre, est servie par idx_orders_non_soldees');
reset enable_seqscan;

-- Temoin : l'index supprime, il n'est plus nomme nulle part.
drop index public.idx_orders_non_soldees;
set local enable_seqscan = off;
select doesnt_match(pg_temp.plan('select id from public.orders where tenant_id = ''c2000000-0000-4000-8000-00000000000a'' and '
                                 || (select texte from branche)),
  'idx_orders_non_soldees',
  'temoin : index supprime, la branche stockee n''est plus servie par lui');
reset enable_seqscan;

-- ===========================================================================
-- Classement de chaque valeur de payment_status, plus NULL
-- ===========================================================================
-- La liste vient de la contrainte : une valeur ajoutee un jour fait echouer
-- ce test tant qu'elle n'est pas classee ici.
select set_eq(
  $$select (regexp_matches(pg_get_constraintdef(oid), '''([a-z_]+)''::character varying', 'g'))[1]
      from pg_constraint where conname = 'orders_payment_status_check'$$,
  array['pending', 'paid', 'partial', 'refunded', 'comp'],
  'orders_payment_status_check admet exactement pending, paid, partial, refunded, comp');

-- Une commande par valeur, creee il y a 10 jours, sans serveur, livree ; les
-- soldees ont un paid_at aussi ancien. Ni la journee, ni paid_at, ni la marque
-- ne peuvent l'ouvrir : seule la branche non soldee decide.
insert into public.orders (tenant_id, order_number, subtotal, total, status, payment_status, paid_at, created_at)
select 'c2000000-0000-4000-8000-00000000000a', 'PS-' || coalesce(x.v, 'null'), 1000, 1000, 'delivered', x.v,
       case when x.v in ('paid', 'refunded', 'comp') then (select debut from lot2_ref) - interval '10 days' end,
       (select debut from lot2_ref) - interval '10 days'
  from (values ('pending'), ('paid'), ('partial'), ('refunded'), ('comp'), (null)) as x(v);

set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106"}';
select set_eq($$select order_number from public.orders where order_number like 'PS-%'$$,
  array['PS-pending', 'PS-partial', 'PS-null'],
  'caissier : lit les anciennes non soldees (pending, partial, NULL), pas paid, refunded, comp');
-- Temoin : une non soldee ANNULEE sort de la branche.
reset role;
insert into public.orders (tenant_id, order_number, subtotal, total, status, payment_status, created_at)
values ('c2000000-0000-4000-8000-00000000000a', 'PS-annulee', 1000, 1000, 'cancelled', 'pending',
        (select debut from lot2_ref) - interval '10 days');
set local role authenticated;
select is((select count(*) from public.orders where order_number = 'PS-annulee'), 0::bigint,
  'caissier : une ancienne pending mais annulee n''est pas lue');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000101"}';
select is((select count(*) from public.orders where order_number like 'PS-%'), 7::bigint,
  'temoin : le proprietaire lit les sept commandes de classement');

select * from finish();
rollback;
