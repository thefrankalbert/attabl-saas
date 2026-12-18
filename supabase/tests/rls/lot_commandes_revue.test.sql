-- Lot "commandes et argent", corrections des audits de la PR #531 : temoins
-- positifs ET negatifs des regles ajoutees ou durcies.
--   record_tender : montant <= 0, auteur d'un autre restaurant, cle d'une autre
--   commande, reponse reduite pour un membre (aucune fuite d'etat), moyen
--   dominant (egalite -> le plus recent), moyen historique hors liste non ecrit.
--   encaisser_commande : delegue a record_tender (pourboire + solde, une ligne).
--   record_refund : refuse sans l'autorite argent ; refuse sur une commande offerte.
--   cancel_comp : super administrateur aal2 / aal1, gerant avec facteur en aal1,
--   reouverture de la session de table.
--   commande a valider : aucun changement de statut avant validation (sauf annulation).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(42);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values
  ('e7000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'caisse-rv@test.local', 'x', now(), now()),
  ('e7000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'chef-rv@test.local', 'x', now(), now()),
  ('e7000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'gerant-rv@test.local', 'x', now(), now()),
  ('e7000000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'gerant-mfa-rv@test.local', 'x', now(), now()),
  ('e7000000-0000-4000-8000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sa-rv@test.local', 'x', now(), now()),
  ('e7000000-0000-4000-8000-000000000006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ancien-rv@test.local', 'x', now(), now());

insert into public.tenants (id, slug, name, is_active, subscription_plan, subscription_status, currency)
values ('e7a00000-0000-4000-8000-00000000000a', 'rv-a', 'RV A', true, 'pro', 'active', 'XOF'),
       ('e7a00000-0000-4000-8000-00000000000b', 'rv-b', 'RV B', true, 'pro', 'active', 'XOF');

set local request.jwt.claim.role = 'service_role';
insert into public.admin_users (id, tenant_id, user_id, email, postes, is_active, is_super_admin)
values
  ('e7b00000-0000-4000-8000-000000000001', 'e7a00000-0000-4000-8000-00000000000a', 'e7000000-0000-4000-8000-000000000001', 'caisse-rv@test.local', '{cashier}', true, false),
  ('e7b00000-0000-4000-8000-000000000002', 'e7a00000-0000-4000-8000-00000000000a', 'e7000000-0000-4000-8000-000000000002', 'chef-rv@test.local', '{chef}', true, false),
  ('e7b00000-0000-4000-8000-000000000003', 'e7a00000-0000-4000-8000-00000000000a', 'e7000000-0000-4000-8000-000000000003', 'gerant-rv@test.local', '{manager}', true, false),
  ('e7b00000-0000-4000-8000-000000000004', 'e7a00000-0000-4000-8000-00000000000a', 'e7000000-0000-4000-8000-000000000004', 'gerant-mfa-rv@test.local', '{manager}', true, false),
  ('e7b00000-0000-4000-8000-000000000005', 'e7a00000-0000-4000-8000-00000000000b', 'e7000000-0000-4000-8000-000000000005', 'sa-rv@test.local', '{}', true, true),
  -- Ancien membre de A (desactive), pour l'auteur inactif.
  ('e7b00000-0000-4000-8000-000000000007', 'e7a00000-0000-4000-8000-00000000000a', 'e7000000-0000-4000-8000-000000000006', 'ancien-rv@test.local', '{cashier}', false, false),
  -- Membre de B, pour l'auteur d'un autre restaurant.
  ('e7b00000-0000-4000-8000-000000000006', 'e7a00000-0000-4000-8000-00000000000b', 'e7000000-0000-4000-8000-000000000002', 'chef-rv@test.local', '{chef}', true, false);
set local request.jwt.claim.role = '';

insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
values ('e7c00000-0000-4000-8000-000000000004', 'e7000000-0000-4000-8000-000000000004', 'tel', 'totp', 'verified', now(), now()),
       ('e7c00000-0000-4000-8000-000000000005', 'e7000000-0000-4000-8000-000000000005', 'tel', 'totp', 'verified', now(), now());

insert into public.table_sessions (id, tenant_id, table_number, status, closed_at)
values ('e7d00000-0000-4000-8000-000000000001', 'e7a00000-0000-4000-8000-00000000000a', 'T9', 'closed', now());

insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status,
                           tip_amount, service_type, table_number, session_id,
                           is_comp, comp_reason, comp_amount, comped_at, awaiting_validation)
values
  ('e7e00000-0000-4000-8000-000000000001', 'e7a00000-0000-4000-8000-00000000000a', 'RV-1', 6000, 6000, 'served', 'pending', 0, 'takeaway', null, null, false, null, null, null, false),
  ('e7e00000-0000-4000-8000-000000000002', 'e7a00000-0000-4000-8000-00000000000a', 'RV-2', 6000, 6000, 'served', 'pending', 0, 'takeaway', null, null, false, null, null, null, false),
  ('e7e00000-0000-4000-8000-000000000003', 'e7a00000-0000-4000-8000-00000000000a', 'RV-3', 5000, 5000, 'served', 'pending', 0, 'takeaway', null, null, false, null, null, null, false),
  -- Offerte aujourd'hui, a la table T9 dont la session est fermee.
  ('e7e00000-0000-4000-8000-000000000004', 'e7a00000-0000-4000-8000-00000000000a', 'RV-4', 5000, 5000, 'served', 'comp', 0, 'dine_in', 'T9', 'e7d00000-0000-4000-8000-000000000001', true, 'Erreur', 5000, now(), false),
  ('e7e00000-0000-4000-8000-000000000005', 'e7a00000-0000-4000-8000-00000000000a', 'RV-5', 5000, 5000, 'served', 'comp', 0, 'takeaway', null, null, true, 'Fidele', 5000, now(), false),
  -- A valider.
  ('e7e00000-0000-4000-8000-000000000006', 'e7a00000-0000-4000-8000-00000000000a', 'RV-6', 5000, 5000, 'pending', 'pending', 0, 'takeaway', null, null, false, null, null, null, true),
  ('e7e00000-0000-4000-8000-000000000007', 'e7a00000-0000-4000-8000-00000000000a', 'RV-7', 5000, 5000, 'pending', 'pending', 0, 'takeaway', null, null, false, null, null, null, true),
  -- Recalcul seul : registre solde mais statut reste partial (cas historique)...
  ('e7e00000-0000-4000-8000-00000000000a', 'e7a00000-0000-4000-8000-00000000000a', 'RV-10', 3000, 3000, 'served', 'partial', 0, 'takeaway', null, null, false, null, null, null, false),
  -- ... et solde encore du (temoin : aucune ligne inseree).
  ('e7e00000-0000-4000-8000-00000000000b', 'e7a00000-0000-4000-8000-00000000000a', 'RV-11', 3000, 3000, 'served', 'partial', 0, 'takeaway', null, null, false, null, null, null, false),
  -- Moyen historique hors liste deja au registre.
  ('e7e00000-0000-4000-8000-000000000008', 'e7a00000-0000-4000-8000-00000000000a', 'RV-8', 5000, 5000, 'served', 'pending', 0, 'takeaway', null, null, false, null, null, null, false);

-- Depuis 20261214120000 (audit L3-B2), la contrainte payments_method_check
-- refuse ce moyen. La ligne simule un enregistrement ANTERIEUR a la contrainte :
-- on la retire le temps de l'insertion puis on la remet NOT VALID, comme une
-- base qui aurait garde une ligne historique (rollback final).
alter table public.payments drop constraint payments_method_check;
insert into public.payments (tenant_id, order_id, amount, method, status, created_at, reference)
values ('e7a00000-0000-4000-8000-00000000000a', 'e7e00000-0000-4000-8000-000000000008', 4000, 'cheque', 'completed', now() - interval '1 minute', 'CHQ-0008'),
       ('e7a00000-0000-4000-8000-00000000000a', 'e7e00000-0000-4000-8000-00000000000a', 3000, 'cash', 'completed', now(), null),
       ('e7a00000-0000-4000-8000-00000000000a', 'e7e00000-0000-4000-8000-00000000000b', 1000, 'cash', 'completed', now(), null);
alter table public.payments add constraint payments_method_check
  check (method in ('cash', 'card', 'wave', 'orange_money', 'moov_money', 'mtn_momo', 'free_money')) not valid;

-- ---------------------------------------------------------------------------
-- record_tender
-- ---------------------------------------------------------------------------
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';

select throws_ok(
  $$ select public.record_tender('e7e00000-0000-4000-8000-000000000001', 'e7a00000-0000-4000-8000-00000000000a', 0, 'cash', null, 'e7b00000-0000-4000-8000-000000000001') $$,
  '22023', 'Le montant doit etre superieur a zero', 'montant nul refuse');
select throws_ok(
  $$ select public.record_tender('e7e00000-0000-4000-8000-000000000001', 'e7a00000-0000-4000-8000-00000000000a', -5, 'cash', null, 'e7b00000-0000-4000-8000-000000000001') $$,
  '22023', 'Le montant doit etre superieur a zero', 'montant negatif refuse');
select throws_ok(
  $$ select public.record_tender('e7e00000-0000-4000-8000-000000000001', 'e7a00000-0000-4000-8000-00000000000a', 1000, 'cash', null, 'e7b00000-0000-4000-8000-000000000006') $$,
  '22023', 'Auteur inconnu pour ce restaurant', 'auteur d un autre restaurant refuse');
select throws_ok(
  $$ select public.record_tender('e7e00000-0000-4000-8000-000000000001', 'e7a00000-0000-4000-8000-00000000000a', 1000, 'cash', null, 'e7b00000-0000-4000-8000-000000000007') $$,
  '22023', 'Auteur inconnu pour ce restaurant', 'auteur desactive refuse');
select lives_ok(
  $$ select public.record_tender('e7e00000-0000-4000-8000-000000000001', 'e7a00000-0000-4000-8000-00000000000a', 1000, 'cash', 'e7f00000-0000-4000-8000-000000000001', 'e7b00000-0000-4000-8000-000000000001') $$,
  'temoin: auteur du restaurant accepte');
select throws_ok(
  $$ select public.record_tender('e7e00000-0000-4000-8000-000000000002', 'e7a00000-0000-4000-8000-00000000000a', 1000, 'cash', 'e7f00000-0000-4000-8000-000000000001', 'e7b00000-0000-4000-8000-000000000001') $$,
  '23505', null, 'cle deja utilisee sur une autre commande: conflit, pas un rejeu');

-- Moyen dominant: carte 3000 puis especes 3000 (egalite) -> le plus recent (especes).
select public.record_tender('e7e00000-0000-4000-8000-000000000002', 'e7a00000-0000-4000-8000-00000000000a', 3000, 'card', null, 'e7b00000-0000-4000-8000-000000000001', p_reference => 'TPE-E7-0002');
update public.payments set created_at = now() - interval '1 minute'
 where order_id = 'e7e00000-0000-4000-8000-000000000002';
select is(
  public.record_tender('e7e00000-0000-4000-8000-000000000002', 'e7a00000-0000-4000-8000-00000000000a', 3000, 'cash', null, 'e7b00000-0000-4000-8000-000000000001') ->> 'payment_status',
  'paid', 'seconde moitie encaissee');
reset role;
select is((select payment_method::text from public.orders where id = 'e7e00000-0000-4000-8000-000000000002'),
  'cash', 'egalite de montants: le moyen du versement le plus recent');

-- Moyen historique hors liste: jamais inscrit sur la commande (contrainte).
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select is(
  public.record_tender('e7e00000-0000-4000-8000-000000000008', 'e7a00000-0000-4000-8000-00000000000a', null, 'card', null, 'e7b00000-0000-4000-8000-000000000001', p_reference => 'TPE-E7-0008') ->> 'payment_status',
  'paid', 'solde encaisse par carte apres un cheque historique');
reset role;
select is((select payment_method::text from public.orders where id = 'e7e00000-0000-4000-8000-000000000008'),
  'card', 'le cheque (4000, hors liste) l emportait en net mais n est pas inscrit: carte');

-- Reponse reduite pour un membre connecte (point 9).
set local role authenticated;
set local request.jwt.claims = '{"sub":"e7000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(
  (select array_agg(k order by k) from jsonb_object_keys(
     public.record_tender('e7e00000-0000-4000-8000-000000000003', 'e7a00000-0000-4000-8000-00000000000a', 1000, 'cash', 'e7f00000-0000-4000-8000-000000000003')) k),
  array['inserted', 'payment_id'],
  'membre: seulement inserted et payment_id, aucun etat de la commande');
select is(
  (select array_agg(k order by k) from jsonb_object_keys(
     public.record_tender('e7e00000-0000-4000-8000-000000000003', 'e7a00000-0000-4000-8000-00000000000a', 1000, 'cash', 'e7f00000-0000-4000-8000-000000000003')) k),
  array['inserted', 'payment_id'],
  'membre, rejeu: meme reponse reduite');
reset role;
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select ok(
  public.record_tender('e7e00000-0000-4000-8000-000000000003', 'e7a00000-0000-4000-8000-00000000000a', 1000, 'cash', 'e7f00000-0000-4000-8000-000000000003', 'e7b00000-0000-4000-8000-000000000001') ? 'payment_status',
  'temoin: le role service (route caisse, deja controlee) recoit l etat');
reset role;

-- ---------------------------------------------------------------------------
-- Recalcul seul (reparation des commandes historiques)
-- ---------------------------------------------------------------------------
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select is(
  public.recalculer_reglement_commande('e7e00000-0000-4000-8000-00000000000a', 'e7a00000-0000-4000-8000-00000000000a') ->> 'payment_status',
  'paid', 'registre solde, statut reste partial: le recalcul le passe a paid');
select is(
  public.recalculer_reglement_commande('e7e00000-0000-4000-8000-00000000000b', 'e7a00000-0000-4000-8000-00000000000a') ->> 'payment_status',
  'partial', 'temoin: solde encore du, la commande reste partial');
reset role;
select is((select count(*)::int from public.payments where order_id in ('e7e00000-0000-4000-8000-00000000000a', 'e7e00000-0000-4000-8000-00000000000b')),
  2, 'recalcul seul: AUCUNE ligne inseree, meme avec un solde du');
set local role authenticated;
set local request.jwt.claims = '{"sub":"e7000000-0000-4000-8000-000000000003","role":"authenticated"}';
select throws_ok(
  $$ select public.recalculer_reglement_commande('e7e00000-0000-4000-8000-00000000000b', 'e7a00000-0000-4000-8000-00000000000a') $$,
  '42501', null, 'recalcul seul refuse a un membre connecte (role service seulement)');
reset role;
select ok(not has_function_privilege('authenticated', 'public.recalculer_reglement_commande(uuid,uuid)', 'EXECUTE'),
  'droits: authenticated ne peut pas appeler le recalcul seul');
select ok(not has_function_privilege('anon', 'public.recalculer_reglement_commande(uuid,uuid)', 'EXECUTE'),
  'droits: anon ne peut pas appeler le recalcul seul');
select ok(has_function_privilege('service_role', 'public.recalculer_reglement_commande(uuid,uuid)', 'EXECUTE'),
  'temoin droits: service_role peut appeler le recalcul seul');
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select throws_ok(
  $$ select public.recalculer_reglement_commande('e7e00000-0000-4000-8000-00000000000b', 'e7a00000-0000-4000-8000-00000000000b') $$,
  'P0002', null, 'recalcul seul: commande de A appelee avec le restaurant B -> introuvable');
reset role;

-- ---------------------------------------------------------------------------
-- encaisser_commande delegue a record_tender
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"e7000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(
  public.encaisser_commande('e7e00000-0000-4000-8000-000000000003', 'e7a00000-0000-4000-8000-00000000000a', 'cash', 500, 'e7f00000-0000-4000-8000-000000000033') ->> 'paid',
  'false', 'commande deja payee en partie: encaisser le total ne la touche pas');
reset role;
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status, tip_amount, service_type, display_currency)
values ('e7e00000-0000-4000-8000-000000000009', 'e7a00000-0000-4000-8000-00000000000a', 'RV-9', 5000, 5000, 'served', 'pending', 0, 'takeaway', 'XOF');
set local role authenticated;
set local request.jwt.claims = '{"sub":"e7000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(
  public.encaisser_commande('e7e00000-0000-4000-8000-000000000009', 'e7a00000-0000-4000-8000-00000000000a', 'cash', 500, 'e7f00000-0000-4000-8000-000000000009') ->> 'paid',
  'true', 'encaisser le total: pourboire et solde en une fois');
select is(
  public.encaisser_commande('e7e00000-0000-4000-8000-000000000009', 'e7a00000-0000-4000-8000-00000000000a', 'cash', 500, 'e7f00000-0000-4000-8000-000000000009') ->> 'paid',
  'false', 'rejeu de la meme cle: rien de plus');
reset role;
select is((select tip_amount || '/' || payment_status from public.orders where id = 'e7e00000-0000-4000-8000-000000000009'),
  '500/paid', 'pourboire ajoute une seule fois, commande soldee');
select is((select sum(amount)::int from public.payments where order_id = 'e7e00000-0000-4000-8000-000000000009'),
  5500, 'une seule ligne au registre: total + pourboire');

-- ---------------------------------------------------------------------------
-- record_refund
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"e7000000-0000-4000-8000-000000000002","role":"authenticated"}';
select throws_ok(
  $$ select public.record_refund('e7e00000-0000-4000-8000-000000000009', 'e7a00000-0000-4000-8000-00000000000a', 100, 'cash') $$,
  '42501', null, 'temoin negatif: un chef (sans orders.pay ni autorite argent) ne rembourse pas');
set local request.jwt.claims = '{"sub":"e7000000-0000-4000-8000-000000000003","role":"authenticated"}';
select throws_ok(
  $$ select public.record_refund('e7e00000-0000-4000-8000-000000000005', 'e7a00000-0000-4000-8000-00000000000a', 100, 'cash') $$,
  '23514', null, 'remboursement refuse sur une commande offerte (rien d encaisse)');
select is((select payment_status from public.orders where id = 'e7e00000-0000-4000-8000-000000000005'),
  'comp', 'la commande offerte reste offerte');

-- ---------------------------------------------------------------------------
-- cancel_comp : double authentification et super administrateur
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"e7000000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}';
select throws_ok(
  $$ select public.cancel_comp('e7e00000-0000-4000-8000-000000000005', 'e7a00000-0000-4000-8000-00000000000a', 'Erreur de bouton') $$,
  '42501', null, 'gerant avec facteur verifie mais jeton aal1: refuse');
set local request.jwt.claims = '{"sub":"e7000000-0000-4000-8000-000000000005","role":"authenticated","aal":"aal1"}';
select throws_ok(
  $$ select public.cancel_comp('e7e00000-0000-4000-8000-000000000005', 'e7a00000-0000-4000-8000-00000000000a', 'Erreur de bouton') $$,
  '42501', null, 'super administrateur en aal1: refuse');
-- Code TOTP recent : exige pour une ecriture de super administrateur (20261214200000).
select set_config('request.jwt.claims', jsonb_build_object('sub','e7000000-0000-4000-8000-000000000005','role','authenticated','aal','aal2','email','sa-rv@test.local','amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',floor(extract(epoch from now()))::bigint)))::text, true);
select is(
  public.cancel_comp('e7e00000-0000-4000-8000-000000000005', 'e7a00000-0000-4000-8000-00000000000a', 'Erreur de bouton') ->> 'cancelled',
  'true', 'temoin: super administrateur en aal2 annule (auteur trace)');

-- Reouverture de la table.
set local request.jwt.claims = '{"sub":"e7000000-0000-4000-8000-000000000003","role":"authenticated"}';
select is(
  public.cancel_comp('e7e00000-0000-4000-8000-000000000004', 'e7a00000-0000-4000-8000-00000000000a', 'Mauvaise table') ->> 'cancelled',
  'true', 'le gerant annule l offert de la table T9');
reset role;
select is(
  (select s.status from public.orders o join public.table_sessions s on s.id = o.session_id
    where o.id = 'e7e00000-0000-4000-8000-000000000004'),
  'open', 'la commande redevenue due est rattachee a une session OUVERTE de T9');

-- ---------------------------------------------------------------------------
-- Commande a valider : aucun statut avant validation
-- ---------------------------------------------------------------------------
select throws_ok(
  $$ update public.orders set status = 'preparing' where id = 'e7e00000-0000-4000-8000-000000000006' $$,
  '22023', null, 'commande a valider: "Preparer" refuse en base, tous roles');
select lives_ok(
  $$ update public.orders set status = 'cancelled' where id = 'e7e00000-0000-4000-8000-000000000007' $$,
  'temoin: refuser (annuler) une commande a valider reste possible');

-- ---------------------------------------------------------------------------
-- Drapeau de reimpression des QR : eteint par le proprietaire ou le gerant
-- ---------------------------------------------------------------------------
update public.tenants set qr_reimpression_requise = true where id = 'e7a00000-0000-4000-8000-00000000000a';
set local role authenticated;
set local request.jwt.claims = '{"sub":"e7000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}';
select throws_ok(
  $$ select public.marquer_qr_reimprimes('e7a00000-0000-4000-8000-00000000000a') $$,
  '42501', null, 'QR reimprimes: refuse a un caissier');
set local request.jwt.claims = '{"sub":"e7000000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal2"}';
select throws_ok(
  $$ select public.marquer_qr_reimprimes('e7a00000-0000-4000-8000-00000000000b') $$,
  '42501', null, 'QR reimprimes: refuse au gerant de A pour le restaurant B');
reset role;
select is((select qr_reimpression_requise from public.tenants where id = 'e7a00000-0000-4000-8000-00000000000a'),
  true, 'temoin: apres les refus, le drapeau reste allume');
set local role authenticated;
set local request.jwt.claims = '{"sub":"e7000000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal2"}';
select is(public.marquer_qr_reimprimes('e7a00000-0000-4000-8000-00000000000a'), true,
  'QR reimprimes: le gerant (facteur, aal2) eteint le drapeau');
reset role;
select is((select qr_reimpression_requise from public.tenants where id = 'e7a00000-0000-4000-8000-00000000000a'),
  false, 'QR reimprimes: drapeau eteint pour tout le restaurant');
select ok(not has_function_privilege('anon', 'public.marquer_qr_reimprimes(uuid)', 'EXECUTE'),
  'droits: anon ne peut pas eteindre le drapeau');

select * from finish();
rollback;
