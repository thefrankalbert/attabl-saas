-- Lot 3 des roles : les gestes bornes avec le code d'un responsable (L3-A).
-- conception-lot3 E.1 (lot3_annulation, lot3_remboursement, lot3_coupon) et
-- F.5 (offrir = remise, supprimer = annuler en entier). Temoin positif ET
-- negatif pour chaque regle.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(31);

\ir ../lot2_jeu_commun.sql

-- Membres de A : 01 owner, 02 manager, 06 cashier, 08 sales, 11 waiter S1.
-- Le vendeur (08) recoit "Rembourser" en entier par reglage par personne.
update public.admin_users set permission_overrides = '{"orders.refund": true}'::jsonb
 where id = 'c2000000-0000-4000-8000-000000000208';
insert into private.codes_responsables (admin_user_id, tenant_id, code_hash)
values ('c2000000-0000-4000-8000-000000000202', 'c2000000-0000-4000-8000-00000000000a',
        extensions.crypt('482913', extensions.gen_salt('bf', 4)));

-- Commandes du test (A, 1 000, servies par S1, du jour) : 10 a 19.
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status, server_id)
select ('c2000000-0000-4000-8000-0000000003' || g)::uuid, 'c2000000-0000-4000-8000-00000000000a',
       'L3-' || g, 1000, 1000, 'pending', 'pending', 'c2000000-0000-4000-8000-000000000211'
  from generate_series(10, 19) g;
-- 15 : payee (registre solde) ; 16 : acompte de 600 en especes.
insert into public.payments (tenant_id, order_id, amount, method, status, created_by) values
  ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000315', 1000, 'cash', 'completed', 'c2000000-0000-4000-8000-000000000206'),
  ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000316', 600, 'cash', 'completed', 'c2000000-0000-4000-8000-000000000206');
update public.orders set payment_status = 'paid', paid_at = now() where id = 'c2000000-0000-4000-8000-000000000315';
update public.orders set payment_status = 'partial' where id = 'c2000000-0000-4000-8000-000000000316';

create temp table t_aut (nom text primary key, id uuid) on commit drop;
grant all on t_aut to authenticated;

-- Demande d'autorisation au nom de l'appelant (code du gerant).
create function pg_temp.aut(p_acte text, p_order uuid, p_coupon uuid, p_montant bigint) returns uuid
language sql as $$
  select (public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', p_acte,
            'c2000000-0000-4000-8000-000000000202', '482913', p_order, p_coupon, p_montant)
          ->> 'autorisation_id')::uuid $$;
grant execute on function pg_temp.aut(text, uuid, uuid, bigint) to authenticated;

-- ---------------------------------------------------------------- Annuler
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000111","role":"authenticated"}';
select throws_ok($$ update public.orders set status = 'cancelled' where id = 'c2000000-0000-4000-8000-000000000310' $$,
                 '42501', null, 'serveur borne : UPDATE direct d annulation refuse');
select throws_ok($$ select public.annuler_commande('c2000000-0000-4000-8000-000000000310', 'c2000000-0000-4000-8000-00000000000a') $$,
                 '42501', null, 'serveur borne : annuler_commande sans code refuse');
insert into t_aut values ('annuler10', pg_temp.aut('cancel', 'c2000000-0000-4000-8000-000000000310', null, null));
select throws_ok($$ select public.annuler_commande('c2000000-0000-4000-8000-000000000311', 'c2000000-0000-4000-8000-00000000000a',
                                                  (select id from t_aut where nom = 'annuler10')) $$,
                 '42501', null, 'autorisation d une autre commande : refus');
select is(public.annuler_commande('c2000000-0000-4000-8000-000000000310', 'c2000000-0000-4000-8000-00000000000a',
                                  (select id from t_aut where nom = 'annuler10')),
          true, 'serveur borne + code : annulee');
select is((select status from public.orders where id = 'c2000000-0000-4000-8000-000000000310'), 'cancelled',
          'la commande est bien annulee');
-- Caissier : l'interim du lot 1 (orders.pay) est ferme par L3-B (20261206010000).
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select throws_ok($$ update public.orders set status = 'cancelled' where id = 'c2000000-0000-4000-8000-000000000311' $$,
                 '42501', null, 'L3-B : le caissier n annule plus par orders.pay seul');
insert into t_aut values ('annuler15', pg_temp.aut('cancel', 'c2000000-0000-4000-8000-000000000315', null, null));
select is(public.annuler_commande('c2000000-0000-4000-8000-000000000315', 'c2000000-0000-4000-8000-00000000000a',
                                  (select id from t_aut where nom = 'annuler15')),
          false, 'commande payee : non annulee meme avec le code');
-- Argent en caisse (acompte) : il faut rembourser en entier, pas un code d'annulation.
insert into t_aut values ('annuler16', pg_temp.aut('cancel', 'c2000000-0000-4000-8000-000000000316', null, null));
set constraints trg_annulation_exige_registre_rembourse immediate;
select throws_ok($$ select public.annuler_commande('c2000000-0000-4000-8000-000000000316', 'c2000000-0000-4000-8000-00000000000a',
                                                  (select id from t_aut where nom = 'annuler16')) $$,
                 '42501', null, 'acompte en caisse : le caissier n annule pas, meme avec un code');
-- Depuis L3-B (20261206010000), annuler exige aussi "Annuler" en entier (ou un
-- code) : le vendeur le recoit le temps de ce temoin.
reset role;
update public.admin_users set permission_overrides = '{"orders.refund": true, "orders.cancel": true}'::jsonb
 where id = 'c2000000-0000-4000-8000-000000000208';
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000108","role":"authenticated"}';
select lives_ok($$ select public.annuler_commande('c2000000-0000-4000-8000-000000000316', 'c2000000-0000-4000-8000-00000000000a') $$,
                'temoin : acompte en caisse, Rembourser et Annuler en entier (vente par reglage) : annulee');
reset role;
update public.admin_users set permission_overrides = '{"orders.refund": true}'::jsonb
 where id = 'c2000000-0000-4000-8000-000000000208';
set local role authenticated;
set constraints trg_annulation_exige_registre_rembourse deferred;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000102","role":"authenticated"}';
select is(public.annuler_commande('c2000000-0000-4000-8000-000000000312', 'c2000000-0000-4000-8000-00000000000a'),
          true, 'gerant : annule sans code');

-- ----------------------------------------------------------------- Offrir
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select throws_ok($$ select public.offrir_commande('c2000000-0000-4000-8000-000000000313', 'c2000000-0000-4000-8000-00000000000a', 'client fidele') $$,
                 '42501', null, 'caissier borne : offrir sans code refuse');
select throws_ok($$ update public.orders set payment_status = 'comp', is_comp = true, comp_reason = 'x',
                    comp_amount = 1000, comped_at = now() where id = 'c2000000-0000-4000-8000-000000000313' $$,
                 '42501', null, 'caissier borne : offert par UPDATE direct refuse');
insert into t_aut values ('coupon', pg_temp.aut('discount', null, 'c2000000-0000-4000-8000-000000000641', null));
select throws_ok($$ select public.offrir_commande('c2000000-0000-4000-8000-000000000313', 'c2000000-0000-4000-8000-00000000000a', 'client fidele',
                                                 (select id from t_aut where nom = 'coupon')) $$,
                 '42501', null, 'autorisation de coupon : n offre pas une commande');
insert into t_aut values ('offrir13', pg_temp.aut('discount', 'c2000000-0000-4000-8000-000000000313', null, null));
select is(public.offrir_commande('c2000000-0000-4000-8000-000000000313', 'c2000000-0000-4000-8000-00000000000a', 'client fidele',
                                 (select id from t_aut where nom = 'offrir13')),
          true, 'caissier borne + code : offerte');
reset role;
select results_eq($$ select payment_status::text, comp_amount::bigint, comped_by from public.orders
                      where id = 'c2000000-0000-4000-8000-000000000313' $$,
                  $$ values ('comp'::text, 1000::bigint, 'c2000000-0000-4000-8000-000000000206'::uuid) $$,
                  'offert : statut, montant et auteur (la ligne du caissier)');
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000111","role":"authenticated"}';
insert into t_aut values ('offrir14', pg_temp.aut('discount', 'c2000000-0000-4000-8000-000000000314', null, null));
select is(public.offrir_commande('c2000000-0000-4000-8000-000000000314', 'c2000000-0000-4000-8000-00000000000a', 'erreur cuisine',
                                 (select id from t_aut where nom = 'offrir14')),
          true, 'serveur (encaisser borne) + code : offerte');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000102","role":"authenticated"}';
select is(public.offrir_commande('c2000000-0000-4000-8000-000000000317', 'c2000000-0000-4000-8000-00000000000a', 'anniversaire'),
          true, 'gerant : offre sans code');

-- ------------------------------------------------------------- Rembourser
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select throws_ok($$ select public.record_refund('c2000000-0000-4000-8000-000000000315', 'c2000000-0000-4000-8000-00000000000a', 300, 'cash') $$,
                 '42501', null, 'caissier borne : rembourser sans code refuse');
insert into t_aut values ('rembourser', pg_temp.aut('refund', 'c2000000-0000-4000-8000-000000000315', null, 300));
select throws_ok($$ select public.record_refund('c2000000-0000-4000-8000-000000000315', 'c2000000-0000-4000-8000-00000000000a', 301, 'cash',
                                               null, null, (select id from t_aut where nom = 'rembourser')) $$,
                 '42501', null, 'au-dessus du plafond valide : refus');
select lives_ok($$ select public.record_refund('c2000000-0000-4000-8000-000000000315', 'c2000000-0000-4000-8000-00000000000a', 300, 'cash',
                                              null, null, (select id from t_aut where nom = 'rembourser')) $$,
                'caissier borne + code : rembourse');
reset role;
select results_eq($$ select o.payment_status::text, o.caisse_at is not null,
                            (select count(*)::int from public.payments p where p.order_id = o.id and p.status = 'refunded')
                       from public.orders o where o.id = 'c2000000-0000-4000-8000-000000000315' $$,
                  -- Note soldee remboursee en partie : reste paid (20261213090000, M5).
                  $$ values ('paid'::text, true, 1) $$,
                  'remboursement : ligne au registre, statut recalcule et marque de caisse dans la transaction');
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select throws_ok($$ insert into public.payments (tenant_id, order_id, amount, method, status)
                    values ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000315', 100, 'cash', 'refunded') $$,
                 '42501', null, 'insertion directe d un remboursement par le caissier : refusee');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000108","role":"authenticated"}';
select lives_ok($$ select public.record_refund('c2000000-0000-4000-8000-000000000315', 'c2000000-0000-4000-8000-00000000000a', 100, 'cash') $$,
                'Rembourser en entier seul (sans les quatre droits) : rembourse sans code (F.11 point 2)');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000111","role":"authenticated"}';
select throws_ok($$ select public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'refund',
                     'c2000000-0000-4000-8000-000000000202', '482913', 'c2000000-0000-4000-8000-000000000315', null, 100) $$,
                 '42501', null, 'serveur : rembourser reste Non, meme avec un code');

-- ----------------------------------------------------------------- Coupon
select ok(not has_function_privilege('authenticated', 'public.claim_coupon_usage(uuid)', 'EXECUTE'),
          'coupon : reservation jamais sous jeton d employe (route de caisse seule)');
reset role;
insert into public.coupons (id, tenant_id, code, discount_type, discount_value)
values ('c2000000-0000-4000-8000-000000000642', 'c2000000-0000-4000-8000-00000000000a', 'AUTRE', 'fixed', 50);
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select throws_ok($$ select public.utiliser_autorisation((select id from t_aut where nom = 'coupon'), 'discount',
                     'c2000000-0000-4000-8000-00000000000a', null, 'c2000000-0000-4000-8000-000000000642') $$,
                 '42501', null, 'autorisation pour un AUTRE coupon : refusee');
select lives_ok($$ select public.utiliser_autorisation((select id from t_aut where nom = 'coupon'), 'discount',
                    'c2000000-0000-4000-8000-00000000000a', null, 'c2000000-0000-4000-8000-000000000641') $$,
                'temoin : autorisation du bon coupon : consommee');

-- -------------------------------------------- Supprimer une commande impayee
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
delete from public.orders where id = 'c2000000-0000-4000-8000-000000000318';
reset role;
select ok(exists (select 1 from public.orders where id = 'c2000000-0000-4000-8000-000000000318'),
          'caissier (annuler borne) : suppression sans effet');
update public.admin_users set permission_overrides = '{"orders.cancel": true}'::jsonb
 where id = 'c2000000-0000-4000-8000-000000000207';
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000107","role":"authenticated"}';
delete from public.orders where id = 'c2000000-0000-4000-8000-000000000318';
reset role;
select ok(not exists (select 1 from public.orders where id = 'c2000000-0000-4000-8000-000000000318'),
          'Annuler en entier (reception par reglage) : supprime, sans les quatre droits');
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000107","role":"authenticated"}';
delete from public.orders where id = 'c2000000-0000-4000-8000-000000000316';
reset role;
select ok(exists (select 1 from public.orders where id = 'c2000000-0000-4000-8000-000000000316'),
          'temoin : une commande avec un paiement ne se supprime pas');

-- --------------------------------------------------------------- Journal
select ok((select count(*) from public.audit_log where action = 'manager_override_used'
             and user_id in ('c2000000-0000-4000-8000-000000000106', 'c2000000-0000-4000-8000-000000000111')
             and metadata ->> 'approbateur_nom' = 'Membre 2') >= 4,
          'chaque usage ecrit manager_override_used, employe en auteur, responsable nomme');

select * from finish();
rollback;
