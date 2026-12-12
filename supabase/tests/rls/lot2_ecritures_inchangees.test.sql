-- Lot 2 (L2-B) : fermer les LECTURES ne doit casser aucune ECRITURE de la salle
-- ni de la caisse.
--
-- POURQUOI CE TEST EXISTE. PostgreSQL exige qu'un UPDATE voie la ligne avant
-- ET apres (politique SELECT appliquee a l'ancienne et a la nouvelle ligne,
-- conception section 0 point 7). Une politique de lecture trop etroite casse
-- donc des gestes sans toucher a aucune politique d'ecriture : encaisser une
-- note de la veille, l'annuler, la servir. Ces gestes sont rejoues ici sur une
-- commande non soldee de la veille ET sur une commande creee dix minutes avant
-- le debut de la journee de service, sous le jeton reel du caissier. Chaque
-- succes est relu en superutilisateur ; chaque ligne doit rester lisible du
-- caissier apres coup. Encaisser et annuler posent caisse_at (c'est ce qui
-- garde la ligne annulee visible), servir ne le pose pas (la ligne reste
-- visible parce que non soldee).
--
-- Commandes ajoutees : servies par S2, pour que la regle "sans serveur sur 24
-- heures" (decision 2) n'ouvre rien au caissier par un autre chemin.
--   41 42 43 : creees la veille (debut - 1 jour + 2 h)
--   44 45 46 : creees dix minutes avant le debut de la journee
--   41 44 encaissees, 42 45 annulees, 43 46 servies.
--
-- TEMOINS. S1 ne modifie pas la commande de S2, S2 la modifie ; le chef ne
-- modifie plus orders directement (0 ligne), le meme UPDATE passe pour le
-- caissier. Le dernier cas (UPDATE du chef SANS filtre) a trouve un defaut,
-- corrige dans L2-B : sans WHERE la politique SELECT n'intervient pas, et la
-- politique UPDATE de orders admettait encore kitchen.track (UPDATE 8 mesure).
-- L2-B retire kitchen.track de cette politique ; la cuisine ecrit par la vue.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
\ir ../lot2_jeu_commun.sql

select plan(30);

insert into public.orders (id, tenant_id, order_number, subtotal, total, tip_amount, status, payment_status, server_id, created_at)
select ('c2000000-0000-4000-8000-0000000003' || x.n)::uuid, 'c2000000-0000-4000-8000-00000000000a',
       'L2-' || x.n, 1000, 1000, 0, 'pending', 'pending', 'c2000000-0000-4000-8000-000000000212', x.cree
  from (values ('41', (select debut from lot2_ref) - interval '1 day' + interval '2 hours'),
               ('42', (select debut from lot2_ref) - interval '1 day' + interval '2 hours'),
               ('43', (select debut from lot2_ref) - interval '1 day' + interval '2 hours'),
               ('44', (select debut from lot2_ref) - interval '10 minutes'),
               ('45', (select debut from lot2_ref) - interval '10 minutes'),
               ('46', (select debut from lot2_ref) - interval '10 minutes')) as x(n, cree);

-- Depuis L3-B (20261206010000), annuler n'est plus ouvert par `orders.pay` seul :
-- le proprietaire donne "Annuler" en entier au caissier, pour que la section 2
-- teste bien la journee de service (et non la validation d'un responsable).
update public.admin_users set permission_overrides = '{"orders.cancel": true}'::jsonb
 where id = 'c2000000-0000-4000-8000-000000000206';

set local role authenticated;

-- ===========================================================================
-- 1. Serveur : servir et prendre en charge ; pas la commande d'un collegue
-- ===========================================================================
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000111"}';
update public.orders set status = 'served' where id = 'c2000000-0000-4000-8000-000000000303';
update public.orders set server_id = 'c2000000-0000-4000-8000-000000000211' where id = 'c2000000-0000-4000-8000-000000000303';
update public.orders set status = 'served' where id = 'c2000000-0000-4000-8000-000000000302';
select is((select count(*) from public.orders where id = 'c2000000-0000-4000-8000-000000000303'), 1::bigint,
  'S1 : la commande prise en charge reste lisible');

reset role;
select is((select status from public.orders where id = 'c2000000-0000-4000-8000-000000000303'), 'served',
  'S1 sert la commande sans serveur du jour');
select is((select server_id from public.orders where id = 'c2000000-0000-4000-8000-000000000303'),
  'c2000000-0000-4000-8000-000000000211'::uuid, 'S1 prend en charge la commande (server_id)');
select is((select status from public.orders where id = 'c2000000-0000-4000-8000-000000000302'), 'pending',
  'S1 ne modifie PAS la commande de S2 (0 ligne touchee)');
set local role authenticated;

set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000112"}';
update public.orders set status = 'served' where id = 'c2000000-0000-4000-8000-000000000302';
reset role;
select is((select status from public.orders where id = 'c2000000-0000-4000-8000-000000000302'), 'served',
  'temoin : S2 modifie sa propre commande avec la meme requete');
set local role authenticated;

-- ===========================================================================
-- 2. Caissier : encaisser, annuler, servir une note d'avant la journee
-- ===========================================================================
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106"}';
select set_eq($$select right(id::text, 2) from public.orders where order_number in ('L2-41','L2-42','L2-43','L2-44','L2-45','L2-46')$$,
  array['41', '42', '43', '44', '45', '46'],
  'avant : le caissier lit les six notes non soldees d''avant la journee');

select is(public.encaisser_commande('c2000000-0000-4000-8000-000000000341', 'c2000000-0000-4000-8000-00000000000a', 'cash', 0) ->> 'paid',
  'true', 'le caissier encaisse la note de la veille');
select is(public.encaisser_commande('c2000000-0000-4000-8000-000000000344', 'c2000000-0000-4000-8000-00000000000a', 'cash', 0) ->> 'paid',
  'true', 'le caissier encaisse la note creee dix minutes avant la journee');
select lives_ok($$update public.orders set status = 'cancelled' where id in ('c2000000-0000-4000-8000-000000000342', 'c2000000-0000-4000-8000-000000000345')$$,
  'le caissier annule les deux notes sans erreur (la nouvelle ligne reste lisible)');
select lives_ok($$update public.orders set status = 'served' where id in ('c2000000-0000-4000-8000-000000000343', 'c2000000-0000-4000-8000-000000000346')$$,
  'le caissier sert les deux notes sans erreur');

select set_eq($$select right(id::text, 2) from public.orders where order_number in ('L2-41','L2-42','L2-43','L2-44','L2-45','L2-46')$$,
  array['41', '42', '43', '44', '45', '46'],
  'apres : les six lignes restent lisibles du caissier');
select is((select count(*) from public.payments where order_id in ('c2000000-0000-4000-8000-000000000341', 'c2000000-0000-4000-8000-000000000344')),
  2::bigint, 'apres : les deux encaissements sont lisibles du caissier');

reset role;
select is((select payment_status::text from public.orders where id = 'c2000000-0000-4000-8000-000000000341'), 'paid',
  'veille encaissee : payment_status = paid');
select isnt((select caisse_at from public.orders where id = 'c2000000-0000-4000-8000-000000000341'), null,
  'veille encaissee : caisse_at pose');
select is((select status from public.orders where id = 'c2000000-0000-4000-8000-000000000342'), 'cancelled',
  'veille annulee : status = cancelled');
select isnt((select caisse_at from public.orders where id = 'c2000000-0000-4000-8000-000000000342'), null,
  'veille annulee : caisse_at pose');
select is((select status from public.orders where id = 'c2000000-0000-4000-8000-000000000343'), 'served',
  'veille servie : status = served');
select is((select caisse_at from public.orders where id = 'c2000000-0000-4000-8000-000000000343'), null,
  'veille servie : caisse_at reste nul');
select is((select payment_status::text from public.orders where id = 'c2000000-0000-4000-8000-000000000344'), 'paid',
  'dix minutes avant, encaissee : payment_status = paid');
select isnt((select caisse_at from public.orders where id = 'c2000000-0000-4000-8000-000000000344'), null,
  'dix minutes avant, encaissee : caisse_at pose');
select is((select status from public.orders where id = 'c2000000-0000-4000-8000-000000000345'), 'cancelled',
  'dix minutes avant, annulee : status = cancelled');
select isnt((select caisse_at from public.orders where id = 'c2000000-0000-4000-8000-000000000345'), null,
  'dix minutes avant, annulee : caisse_at pose');
select is((select status from public.orders where id = 'c2000000-0000-4000-8000-000000000346'), 'served',
  'dix minutes avant, servie : status = served');
select is((select caisse_at from public.orders where id = 'c2000000-0000-4000-8000-000000000346'), null,
  'dix minutes avant, servie : caisse_at reste nul');
-- Ce qui garde chaque ligne visible : la commande servie l'est parce que non
-- soldee, pas par la marque.
select is((select count(*) from public.orders
            where id in ('c2000000-0000-4000-8000-000000000343', 'c2000000-0000-4000-8000-000000000346')
              and payment_status = 'pending' and status <> 'cancelled'), 2::bigint,
  'servies : elles restent non soldees, d''ou leur visibilite');
set local role authenticated;

-- ===========================================================================
-- 3. Le chef ne modifie plus orders directement ; le caissier oui (temoin)
-- ===========================================================================
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000103"}';
select lives_ok($$update public.orders set status = 'served' where id = 'c2000000-0000-4000-8000-000000000301'$$,
  'chef : la requete ne leve rien (refus silencieux de la RLS)');
reset role;
select is((select status from public.orders where id = 'c2000000-0000-4000-8000-000000000301'), 'pending',
  'chef : 0 ligne touchee, la commande n''a pas change');
set local role authenticated;

set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106"}';
update public.orders set status = 'served' where id = 'c2000000-0000-4000-8000-000000000301';
reset role;
select is((select status from public.orders where id = 'c2000000-0000-4000-8000-000000000301'), 'served',
  'temoin : la meme requete passe pour le caissier');
select is((select caisse_at from public.orders where id = 'c2000000-0000-4000-8000-000000000301'), null,
  'temoin : servir une commande du jour ne pose pas caisse_at non plus');

-- Meme geste SANS filtre. Sans WHERE ni RETURNING, PostgreSQL n'applique pas la
-- politique SELECT a un UPDATE : seule la politique UPDATE juge, et L2-B en a
-- retire kitchen.track. Attendu de la conception (F.1, "le chef ne modifie
-- plus orders directement") : aucune commande ne change.
create temp table avant_chef on commit drop as
select id, served_at from public.orders where tenant_id = 'c2000000-0000-4000-8000-00000000000a';
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000103"}';
-- served_at : colonne de suivi permise sans orders.pay (pas de garde qui leve).
update public.orders set served_at = now() - interval '1 minute';
reset role;
select is((select count(*) from public.orders o join avant_chef a on a.id = o.id where o.served_at is distinct from a.served_at),
  0::bigint, 'chef : un UPDATE sans filtre ne modifie aucune commande non plus');

select * from finish();
rollback;
