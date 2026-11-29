-- Lot 2 (L2-B) : ce que chaque poste LIT des six tables d'argent, ligne a ligne.
--
-- POURQUOI CE TEST EXISTE. L2-B remplace la lecture "tout membre lit tout" de
-- orders, order_items, payments, order_notes, coupon_redemptions et
-- house_accounts par trois niveaux (conception-lot2 B.1, C.2) : argent (L1),
-- caisse de la journee de service (L1c), salle (L2) ; la cuisine (L3) ne lit
-- plus rien. Une politique qui se trompe d'une branche ne se voit que par un
-- nombre de lignes exact sous le jeton de chaque poste. Ce fichier compte, pour
-- les 11 postes et les deux serveurs, les lignes visibles des six tables, puis
-- nomme les lignes la ou la frontiere est fine (caisse, serveurs).
--
-- TEMOINS. Chaque refus a sa contrepartie : le proprietaire lit ce que la
-- cuisine ne lit pas ; le caissier lit la note non soldee d'il y a 2 jours mais
-- pas la commande soldee du meme jour ; S1 lit sa table, S2 non. Les bornes de
-- la journee sont prouvees par une paire de commandes (une seconde avant, une
-- seconde apres) dont une seule est lue, dans deux fuseaux et pour deux heures
-- de bascule ; l'attendu est calcule par une formule independante de
-- private.journees_caisse(). Les quatre debuts attendus sont distincts (une
-- heure entre les fuseaux, six entre les heures) : reussir les quatre paires a
-- deux secondes pres n'est possible que si le fuseau ET l'heure sont lus.
--
-- Jeu commun : supabase/tests/lot2_jeu_commun.sql (en-tete = tous les ids).
-- Execution : scripts/run-pgtap.sh, depuis la racine du depot.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
\ir ../appliquer_lot2_b.sql
\ir ../lot2_jeu_commun.sql

select plan(31);

-- Compte des six tables sous le jeton courant, sans aucun filtre : une ligne
-- d'un autre restaurant ferait monter le nombre.
\set comptes '(select format(''orders=%s lignes=%s paiements=%s notes=%s remises=%s ardoises=%s'', (select count(*) from public.orders), (select count(*) from public.order_items), (select count(*) from public.payments), (select count(*) from public.order_notes), (select count(*) from public.coupon_redemptions), (select count(*) from public.house_accounts)))'

-- Debut de journee attendu, calcule SANS private.journees_caisse() : date
-- locale du jour, reculee d'un jour si l'heure locale n'a pas encore atteint
-- l'heure de bascule.
create function pg_temp.debut_attendu(p_tz text, p_heure int) returns timestamptz
language sql stable as $$
  select (((now() at time zone p_tz)::date
           - case when extract(hour from now() at time zone p_tz) < p_heure then 1 else 0 end)
          + make_interval(hours => p_heure)) at time zone p_tz;
$$;

set local role authenticated;

-- ===========================================================================
-- 1. Les six tables, poste par poste (restaurant A)
-- ===========================================================================
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000101"}';
select is(:comptes, 'orders=8 lignes=8 paiements=4 notes=2 remises=1 ardoises=1',
  'L1 proprietaire : tout le restaurant A');
select is((select count(*) from public.orders where tenant_id = 'c2000000-0000-4000-8000-00000000000b'), 0::bigint,
  'L1 proprietaire de A : aucune commande de B');

set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000102"}';
select is(:comptes, 'orders=8 lignes=8 paiements=4 notes=2 remises=1 ardoises=1',
  'L1 gerant : tout le restaurant A');

set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000103"}';
select is(:comptes, 'orders=0 lignes=0 paiements=0 notes=0 remises=0 ardoises=0',
  'L3 chef : rien, notes comprises');

set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000104"}';
select is(:comptes, 'orders=0 lignes=0 paiements=0 notes=0 remises=0 ardoises=0',
  'L3 cuisinier : rien, notes comprises');

set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000105"}';
select is(:comptes, 'orders=0 lignes=0 paiements=0 notes=0 remises=0 ardoises=0',
  'L3 fabrication : rien, notes comprises');

-- Caisse : du jour 01 02 03 05, non soldee ancienne 07 ; PAS 04 06 08 (soldees
-- anciennes). Paiements : 01 (du jour), 02 (le sien, ancien) ; PAS 04 (ancien,
-- d'un collegue) ni 03.
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106"}';
select is(:comptes, 'orders=5 lignes=5 paiements=2 notes=1 remises=0 ardoises=1',
  'L1c caissier : nombres exacts');
select set_eq($$select right(id::text, 2) from public.orders$$,
  array['01', '02', '03', '05', '07'],
  'L1c caissier : commandes du jour et non soldee ancienne, pas les soldees anciennes 04, 06, 08');
select set_eq($$select right(id::text, 2) from public.payments$$,
  array['01', '02'],
  'L1c caissier : paiement du jour et son propre paiement ancien, pas celui du collegue (04)');

set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000107"}';
select is(:comptes, 'orders=5 lignes=5 paiements=2 notes=1 remises=0 ardoises=1',
  'L1c reception : nombres exacts');
select set_eq($$select right(id::text, 2) from public.payments$$,
  array['01', '04'],
  'L1c reception : paiement du jour et son propre paiement ancien (04), pas celui du caissier (02)');

set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000108"}';
select is(:comptes, 'orders=5 lignes=5 paiements=1 notes=1 remises=0 ardoises=1',
  'L1c vente : journee et non soldees, seul paiement du jour');

set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000109"}';
select is(:comptes, 'orders=5 lignes=5 paiements=1 notes=1 remises=0 ardoises=1',
  'L1c barman : journee et non soldees, seul paiement du jour');

set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000110"}';
select is(:comptes, 'orders=5 lignes=5 paiements=1 notes=1 remises=0 ardoises=1',
  'L1c equipier : journee et non soldees, seul paiement du jour');

-- Serveurs : S1 = ses commandes (01, 08), la sans serveur du jour (03), celle de
-- sa table (05) ; S2 = les siennes (02, 05, 06, 07) et la sans serveur du jour.
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000111"}';
select is(:comptes, 'orders=4 lignes=4 paiements=2 notes=1 remises=0 ardoises=0',
  'L2 serveur S1 : nombres exacts');
select set_eq($$select right(id::text, 2) from public.orders$$,
  array['01', '03', '05', '08'],
  'L2 S1 : les siennes, la sans serveur du jour, celle de sa table ; pas 02, 06, 07 de S2');

set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000112"}';
select is(:comptes, 'orders=5 lignes=5 paiements=2 notes=1 remises=0 ardoises=0',
  'L2 serveur S2 : nombres exacts');
select set_eq($$select right(id::text, 2) from public.orders$$,
  array['02', '03', '05', '06', '07'],
  'L2 S2 : les siennes de toute date, la sans serveur du jour ; pas 01 ni 08 de S1');

-- ===========================================================================
-- 2. Remboursements saisis aujourd'hui par le gerant (N3, W4)
-- ===========================================================================
-- R1 et R2 : soldees il y a deux jours, sans serveur, encaissees par la
-- reception (un collegue du caissier).
reset role;
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status, paid_at, created_at)
select ('c2000000-0000-4000-8000-0000000003' || x.n)::uuid, 'c2000000-0000-4000-8000-00000000000a',
       'L2-R' || x.n, 1000, 1000, 'delivered', 'paid',
       (select debut from lot2_ref) - interval '2 days' + interval '1 hour',
       (select debut from lot2_ref) - interval '2 days'
  from (values ('71'), ('72')) as x(n);
insert into public.payments (tenant_id, order_id, amount, method, status, created_by, created_at)
select 'c2000000-0000-4000-8000-00000000000a', ('c2000000-0000-4000-8000-0000000003' || x.n)::uuid,
       1000, 'cash', 'completed', 'c2000000-0000-4000-8000-000000000207',
       (select debut from lot2_ref) - interval '2 days' + interval '1 hour'
  from (values ('71'), ('72')) as x(n);
set local role authenticated;

-- Le gerant rembourse R1 EN ENTIER (registre puis statut, comme
-- payment.queries.ts) et R2 en PARTIE (le statut reste 'paid').
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000102"}';
insert into public.payments (tenant_id, order_id, amount, method, status)
values ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000371', 1000, 'cash', 'refunded'),
       ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000372', 300, 'cash', 'refunded');
update public.orders set payment_status = 'refunded' where id = 'c2000000-0000-4000-8000-000000000371';

reset role;
select isnt((select caisse_at from public.orders where id = 'c2000000-0000-4000-8000-000000000371'), null,
  'remboursement total : le changement de payment_status sous le jeton du gerant pose caisse_at');
select is((select caisse_at from public.orders where id = 'c2000000-0000-4000-8000-000000000372'), null,
  'remboursement partiel : la commande reste payee, caisse_at reste nul');
set local role authenticated;

set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106"}';
select is((select count(*) from public.payments
            where order_id = 'c2000000-0000-4000-8000-000000000371' and status = 'refunded'), 1::bigint,
  'remboursement total du jour : la ligne de remboursement est lue par le caissier');
select is((select count(*) from public.orders where id = 'c2000000-0000-4000-8000-000000000371'), 1::bigint,
  'remboursement total du jour : la commande soldee il y a deux jours est lue (caisse_at du jour)');
select is((select count(*) from public.payments
            where order_id = 'c2000000-0000-4000-8000-000000000372' and status = 'refunded'), 1::bigint,
  'remboursement partiel du jour : la ligne de remboursement est lue par le caissier');
select is((select count(*) from public.orders where id = 'c2000000-0000-4000-8000-000000000372'), 0::bigint,
  'remboursement partiel du jour : la commande, restee payee, n''est PAS lue');
select is((select count(*) from public.payments
            where order_id = 'c2000000-0000-4000-8000-000000000372' and status = 'completed'), 0::bigint,
  'remboursement partiel : l''encaissement d''il y a deux jours (d''un autre) reste invisible');

-- ===========================================================================
-- 3. Bornes de la journee de service : une seconde avant, une seconde apres
-- ===========================================================================
-- Restaurant B, caissier 23. Pour chaque cas, une commande SOLDEE (paid_at
-- ancien : seule la branche created_at peut l'ouvrir) creee une seconde avant
-- le debut attendu, une autre une seconde apres. Elles portent le serveur 21
-- (proprietaire de B) : sans serveur, la branche salle (orders.take, 24 heures,
-- decision 2) ouvrirait aussi la commande "avant". Les cas sont nommes par le
-- prefixe de leur numero, chaque assertion ne lit que le sien.
reset role;
update public.tenants set timezone = 'Africa/Douala', service_day_start_hour = 0
 where id = 'c2000000-0000-4000-8000-00000000000b';
insert into public.orders (tenant_id, order_number, subtotal, total, status, payment_status, paid_at, server_id, created_at)
select 'c2000000-0000-4000-8000-00000000000b', 'BORNE-D0-' || x.cote, 1000, 1000, 'delivered', 'paid',
       now() - interval '30 days', 'c2000000-0000-4000-8000-000000000221', pg_temp.debut_attendu('Africa/Douala', 0) + x.decalage
  from (values ('avant', interval '-1 second'), ('apres', interval '1 second')) as x(cote, decalage);
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000123"}';
select set_eq($$select order_number from public.orders where order_number like 'BORNE-D0-%'$$,
  array['BORNE-D0-apres'], 'borne Africa/Douala bascule 0 h : apres lue, avant non');

reset role;
update public.tenants set service_day_start_hour = 6 where id = 'c2000000-0000-4000-8000-00000000000b';
insert into public.orders (tenant_id, order_number, subtotal, total, status, payment_status, paid_at, server_id, created_at)
select 'c2000000-0000-4000-8000-00000000000b', 'BORNE-D6-' || x.cote, 1000, 1000, 'delivered', 'paid',
       now() - interval '30 days', 'c2000000-0000-4000-8000-000000000221', pg_temp.debut_attendu('Africa/Douala', 6) + x.decalage
  from (values ('avant', interval '-1 second'), ('apres', interval '1 second')) as x(cote, decalage);
set local role authenticated;
select set_eq($$select order_number from public.orders where order_number like 'BORNE-D6-%'$$,
  array['BORNE-D6-apres'], 'borne Africa/Douala bascule 6 h : apres lue, avant non');

reset role;
update public.tenants set timezone = 'Africa/Abidjan', service_day_start_hour = 0
 where id = 'c2000000-0000-4000-8000-00000000000b';
insert into public.orders (tenant_id, order_number, subtotal, total, status, payment_status, paid_at, server_id, created_at)
select 'c2000000-0000-4000-8000-00000000000b', 'BORNE-A0-' || x.cote, 1000, 1000, 'delivered', 'paid',
       now() - interval '30 days', 'c2000000-0000-4000-8000-000000000221', pg_temp.debut_attendu('Africa/Abidjan', 0) + x.decalage
  from (values ('avant', interval '-1 second'), ('apres', interval '1 second')) as x(cote, decalage);
set local role authenticated;
select set_eq($$select order_number from public.orders where order_number like 'BORNE-A0-%'$$,
  array['BORNE-A0-apres'], 'borne Africa/Abidjan bascule 0 h : apres lue, avant non');
reset role;
update public.tenants set service_day_start_hour = 6 where id = 'c2000000-0000-4000-8000-00000000000b';
insert into public.orders (tenant_id, order_number, subtotal, total, status, payment_status, paid_at, server_id, created_at)
select 'c2000000-0000-4000-8000-00000000000b', 'BORNE-A6-' || x.cote, 1000, 1000, 'delivered', 'paid',
       now() - interval '30 days', 'c2000000-0000-4000-8000-000000000221', pg_temp.debut_attendu('Africa/Abidjan', 6) + x.decalage
  from (values ('avant', interval '-1 second'), ('apres', interval '1 second')) as x(cote, decalage);
set local role authenticated;
select set_eq($$select order_number from public.orders where order_number like 'BORNE-A6-%'$$,
  array['BORNE-A6-apres'], 'borne Africa/Abidjan bascule 6 h : apres lue, avant non');

-- Temoin du jeton : le caissier de A ne lit aucune de ces commandes de B ; le
-- proprietaire de B les lit toutes (10 bornes).
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106"}';
select is((select count(*) from public.orders where order_number like 'BORNE-%'), 0::bigint,
  'temoin : le caissier de A ne lit aucune commande de B');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000121"}';
select is((select count(*) from public.orders where order_number like 'BORNE-%'), 8::bigint,
  'temoin : le proprietaire de B (L1) lit les huit commandes de bornes, avant comme apres');

select * from finish();
rollback;
