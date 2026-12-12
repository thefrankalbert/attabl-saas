-- Une ecriture "aveugle" ne rouvre pas l'historique a un poste de caisse
-- (lot 2, decision 5 ; ecart E17 de ecarts-lot2-phase-a.md).
--
-- POURQUOI CE TEST EXISTE. PostgreSQL n'applique la politique SELECT a un UPDATE
-- que si la requete lit une colonne. `update orders set paid_at = now()`, sans
-- WHERE ni RETURNING, n'est juge que par la politique UPDATE. Si celle-ci
-- laissait passer les commandes que l'appelant ne LIT pas, un poste de caisse
-- changerait le paiement d'anciennes commandes soldees : elles entreraient dans
-- sa fenetre du jour (non soldees, ou marquees `caisse_at`) et il lirait tout
-- l'historique, que la decision 5 reserve a `reports.money`.
--
-- DEUX GARDES, chacune avec son temoin.
--   1. Politique UPDATE de orders (L2-B) : la ligne doit etre lisible par
--      l'appelant (`private.commande_lisible`).
--   2. Declencheur de la marque (L2-A) : `caisse_at` n'est pose que si
--      l'appelant lisait deja la commande.
--
-- QUI. Le caissier par defaut est deja arrete par les gardes d'argent du lot 1
-- (une commande reglee ne se deregle pas sans l'autorite sur l'argent). Le cas
-- reel est la personne a qui le proprietaire a donne les quatre droits
-- d'argent SANS `reports.money` : membre 08 (vente) regle ainsi dans ce test.
--
-- TEMOINS. Garde 1 retiree : la meme ecriture deregle les trois anciennes
-- commandes soldees (04, 06, 08) et il les lit. Garde 1 retiree et garde 2
-- gardee : un remboursement aveugle ne pose pas la marque sur elles ; garde 2
-- retiree aussi : la marque est posee et il les lit.
--
-- Execution: scripts/run-pgtap.sh, ou psql "$LOCAL_DB" -f ce fichier depuis la
-- racine du depot.

begin;
create extension if not exists pgtap with schema extensions;
-- Fixture : les fonctions d'aide de ce test (pg_temp, storage, migrations
-- rejouees) sont creees par postgres, qui ne donne plus EXECUTE a PUBLIC par
-- defaut depuis 20261212090000 (etat de la production). Rendu le temps de la
-- transaction seulement (rollback final).
alter default privileges for role postgres grant execute on functions to public;
set local search_path = public, extensions;
\ir ../lot2_jeu_commun.sql

select plan(13);

update public.admin_users
   set permission_overrides = '{"orders.refund": true, "orders.cancel": true, "orders.discount": true}'::jsonb
 where id = 'c2000000-0000-4000-8000-000000000208';

-- Les trois anciennes commandes soldees du jeu commun.
create temp table lot2_anciennes on commit drop as
select id, payment_status, paid_at from public.orders
 where id in ('c2000000-0000-4000-8000-000000000304', 'c2000000-0000-4000-8000-000000000306',
              'c2000000-0000-4000-8000-000000000308');
grant select on lot2_anciennes to authenticated;

-- Ce que le membre lit parmi elles, sous son jeton.
create function pg_temp.lues() returns bigint language sql as $f$
  select count(*) from public.orders o where o.id in (select id from pg_temp.lot2_anciennes);
$f$;
-- Combien ont change (paiement ou marque), vu par le superutilisateur.
create function pg_temp.changees() returns bigint language sql as $f$
  select count(*) from public.orders o join pg_temp.lot2_anciennes a on a.id = o.id
   where (o.payment_status, o.paid_at) is distinct from (a.payment_status, a.paid_at) or o.caisse_at is not null;
$f$;

set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000108"}';
select ok(public.has_tenant_money_permission('c2000000-0000-4000-8000-00000000000a')
          and not public.has_tenant_write_permission('c2000000-0000-4000-8000-00000000000a', 'reports.money'),
  'le membre a l''autorite sur l''argent, sans reports.money');
select is(pg_temp.lues(), 0::bigint, 'avant : il ne lit aucune des trois anciennes commandes soldees');

-- ===========================================================================
-- 1. Les deux gardes en place : trois ecritures aveugles, rien ne s'ouvre
-- ===========================================================================
select lives_ok($$update public.orders set payment_status = 'pending'$$,
  'ecriture aveugle "dereglee" : passe, sur les seules commandes qu''il lit');
select lives_ok($$update public.orders set payment_status = 'refunded'$$,
  'ecriture aveugle "remboursee" : passe, sur les seules commandes qu''il lit');
select is(pg_temp.lues(), 0::bigint, 'apres : il ne lit toujours aucune des trois anciennes');
reset role;
select is(pg_temp.changees(), 0::bigint,
  'apres : ni le paiement ni la marque des trois anciennes n''ont bouge');
select ok((select count(*) from public.orders where tenant_id = 'c2000000-0000-4000-8000-00000000000a'
            and payment_status = 'refunded') > 0,
  'temoin : l''ecriture a bien eu lieu sur les commandes qu''il lit');

-- ===========================================================================
-- 2. Temoin de la garde 2 : politique sans la condition de lecture, declencheur intact
-- ===========================================================================
savepoint sans_garde_1;
drop policy "Order managers can update own tenant orders" on public.orders;
create policy "Order managers can update own tenant orders" on public.orders for update
  using (public.has_tenant_write_permission(tenant_id, 'orders.take'))
  with check (public.has_tenant_write_permission(tenant_id, 'orders.take'));

set local role authenticated;
select lives_ok($$update public.orders set payment_status = 'refunded'$$,
  'garde 1 retiree : le remboursement aveugle atteint cette fois les anciennes commandes');
reset role;
select is((select count(*) from public.orders o join pg_temp.lot2_anciennes a on a.id = o.id
            where o.payment_status = 'refunded' and o.caisse_at is null), 3::bigint,
  'garde 2 seule : les trois anciennes sont remboursees mais la marque n''est PAS posee');
set local role authenticated;
select is(pg_temp.lues(), 0::bigint, 'garde 2 seule : il ne les lit toujours pas');
reset role;
rollback to savepoint sans_garde_1;

-- ===========================================================================
-- 3. Temoin des deux gardes : sans elles, l'historique s'ouvre
-- ===========================================================================
drop policy "Order managers can update own tenant orders" on public.orders;
create policy "Order managers can update own tenant orders" on public.orders for update
  using (public.has_tenant_write_permission(tenant_id, 'orders.take'))
  with check (public.has_tenant_write_permission(tenant_id, 'orders.take'));
create or replace function public.marquer_geste_caisse() returns trigger
language plpgsql set search_path = '' as $function$
begin
  if current_user = 'authenticated' then
    if (new.payment_status, new.paid_at) is distinct from (old.payment_status, old.paid_at)
       or (new.status = 'cancelled' and old.status is distinct from 'cancelled') then
      new.caisse_at := now();
    else
      new.caisse_at := old.caisse_at;
    end if;
  end if;
  return new;
end;
$function$;

set local role authenticated;
select lives_ok($$update public.orders set payment_status = 'refunded'$$,
  'sans les gardes : le remboursement aveugle passe');
select is(pg_temp.lues(), 3::bigint,
  'temoin : sans les gardes, il lit les trois anciennes commandes (la fuite que les gardes ferment)');
reset role;
select is((select count(*) from public.orders o join pg_temp.lot2_anciennes a on a.id = o.id
            where o.caisse_at is not null), 3::bigint,
  'temoin : sans les gardes, la marque est posee sur les trois');

select * from finish();
rollback;
