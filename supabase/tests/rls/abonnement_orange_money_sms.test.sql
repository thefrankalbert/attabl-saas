-- Abonnement Orange Money verifie par SMS (migration 20261213150000).
--
-- Ce que ce test prouve, dans la BASE :
--   - personne d'autre que service_role n'ecrit ni n'execute (droits Postgres) ;
--   - le rapprochement marche dans les DEUX ordres d'arrivee et prolonge ;
--   - seul un SMS au solde verifie, du bon payeur, au montant EXACT, s'applique
--     seul ; tout le reste part en needs_review (faux SMS, numero vole,
--     montant different) ;
--   - un numero de transaction ne sert qu'une fois, une seule declaration
--     ouverte par restaurant, un SMS ne paie jamais deux fois (refus puis
--     nouvelle declaration, paiement en plusieurs envois) ;
--   - gel pour impaye leve, litige et abonnement Stripe jamais leves ;
--   - la decision manuelle exige une raison et ecrit son journal ;
--   - le gel a J+3 epargne une declaration en cours, une seule fois.
--
-- Execution : scripts/run-pgtap.sh --local

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(84);

insert into public.tenants (id, slug, name, is_active, currency, subscription_status,
                            subscription_plan, trial_ends_at, freeze_reason,
                            subscription_current_period_end, stripe_subscription_id)
values
  ('bbbb0000-0000-0000-0000-00000000000a', 'om-essai', 'Resto Essai', true, 'XOF', 'trial',
   'starter', now() + interval '2 days', null, null, null),
  ('bbbb0000-0000-0000-0000-00000000000b', 'om-gele', 'Resto Gele', false, 'XOF', 'frozen',
   'starter', now() - interval '10 days', 'trial_expired', null, null),
  ('bbbb0000-0000-0000-0000-00000000000c', 'om-court', 'Resto Court', true, 'XOF', 'trial',
   'starter', now() + interval '5 days', null, null, null),
  ('bbbb0000-0000-0000-0000-00000000000d', 'om-retard', 'Resto Retard', true, 'XOF', 'active',
   'starter', null, null, now() - interval '4 days', null),
  ('bbbb0000-0000-0000-0000-00000000000e', 'om-attente', 'Resto Attente', true, 'XOF', 'active',
   'starter', null, null, now() - interval '4 days', null),
  ('bbbb0000-0000-0000-0000-00000000000f', 'om-litige', 'Resto Litige', false, 'XOF', 'frozen',
   'starter', null, 'dispute', null, null),
  ('bbbb0000-0000-0000-0000-000000000010', 'om-stripe', 'Resto Stripe', true, 'XOF', 'active',
   'starter', null, null, now() + interval '20 days', 'sub_vivant'),
  ('bbbb0000-0000-0000-0000-000000000011', 'om-refus', 'Resto Refus', true, 'XOF', 'active',
   'starter', null, null, now() - interval '4 days', null),
  ('bbbb0000-0000-0000-0000-000000000012', 'om-divers', 'Resto Divers', true, 'XOF', 'trial',
   'starter', now() + interval '5 days', null, null, null),
  -- Echeance changee a la main par le super administrateur (constat I4).
  ('bbbb0000-0000-0000-0000-000000000013', 'om-prolonge', 'Resto Prolonge', true, 'XOF', 'active',
   'starter', null, null, now() - interval '4 days', null),
  ('bbbb0000-0000-0000-0000-000000000014', 'om-rappel', 'Resto Rappel', true, 'XOF', 'active',
   'starter', null, null, now() + interval '2 days', null),
  -- Argent recu, en console depuis une semaine (contre-audit N2).
  ('bbbb0000-0000-0000-0000-000000000015', 'om-argent-recu', 'Resto Argent', true, 'XOF', 'active',
   'starter', null, null, now() - interval '4 days', null),
  -- SMS rejoue apres refus, redeclaration et confirmation (N3).
  ('bbbb0000-0000-0000-0000-000000000016', 'om-rejeu', 'Resto Rejeu', true, 'XOF', 'trial',
   'starter', now() + interval '5 days', null, null, null),
  -- Gel ne de la carte, sans abonnement Stripe vivant (N8).
  ('bbbb0000-0000-0000-0000-000000000017', 'om-gel-carte', 'Resto Gel Carte', false, 'XOF', 'frozen',
   'starter', null, 'subscription_deleted', null, null),
  -- Envoi symbolique de 100 FCFA declare pour bloquer le gel (contre-audit 2, R1).
  ('bbbb0000-0000-0000-0000-000000000018', 'om-symbolique', 'Resto Symbolique', true, 'XOF', 'active',
   'starter', null, null, now() - interval '4 days', null),
  -- Ancien client carte gele faute de paiement Orange Money (B2).
  ('bbbb0000-0000-0000-0000-000000000019', 'om-ex-carte', 'Resto Ex Carte', false, 'XOF', 'frozen',
   'starter', null, 'mobile_money_unpaid', null, null),
  -- Alerte "SMS non recu" puis passage a regarder (B5).
  ('bbbb0000-0000-0000-0000-00000000001b', 'om-faux-sms', 'Resto Faux SMS', true, 'XOF', 'active',
   'starter', null, null, now() - interval '4 days', null),
  ('bbbb0000-0000-0000-0000-00000000001d', 'om-telephone', 'Resto Telephone', true, 'XOF', 'trial',
   'starter', now() + interval '5 days', null, null, null),
  ('bbbb0000-0000-0000-0000-00000000001c', 'om-victime', 'Resto Victime', true, 'XOF', 'trial',
   'starter', now() + interval '5 days', null, null, null),
  ('bbbb0000-0000-0000-0000-00000000001a', 'om-alerte', 'Resto Alerte', true, 'XOF', 'trial',
   'starter', now() + interval '5 days', null, null, null);
update public.tenants set stripe_customer_id = 'cus_ancien'
 where id = 'bbbb0000-0000-0000-0000-000000000019';

-- SMS de test : solde verifie, payeur 70112233, sauf mention contraire.
create temporary table sms_fixture (ref text, amount bigint, balance text, payer text);
insert into sms_fixture values
  ('CI261211.2136.00000001', 39000, 'ok', '70112233'),
  ('CI261211.2136.00000002', 396000, 'ok', '70112233'),
  ('CI261211.2136.00000003', 30000, 'ok', '70112233'),
  ('CI261211.2136.00000010', 39000, 'mismatch', '70112233'),
  ('CI261211.2136.00000011', 39000, 'unknown', '70112233'),
  ('CI261211.2136.00000012', 39000, 'ok', '76999999'),
  ('CI261211.2136.00000013', 79000, 'ok', '70112233'),
  ('CI261211.2136.00000014', 39000, 'ok', '70112233'),
  ('CI261211.2136.00000015', 39000, 'ok', '70112233'),
  ('CI261211.2136.00000016', 20000, 'ok', '70112233'),
  ('CI261211.2136.00000017', 19000, 'ok', '70112233'),
  ('CI261211.2136.00000018', 39000, 'ok', '70112233'),
  ('CI261211.2136.00000040', 39000, 'ok', '70112233'),
  ('CI261211.2136.00000047', 39000, 'mismatch', '70112233'),
  ('CI261211.2136.00000048', 39000, 'ok', '76999999'),
  ('CI261211.2136.00000049', 39000, 'ok', '70112233'),
  ('CI261211.2136.00000041', 39000, 'mismatch', '70112233'),
  ('CI261211.2136.00000042', 39000, 'ok', '70112233'),
  ('CI261211.2136.00000043', 19000, 'mismatch', '70112233'),
  ('CI261211.2136.00000044', 100, 'ok', '70112233'),
  ('CI261211.2136.00000045', 39000, 'ok', '70112233'),
  ('CI261211.2136.00000046', 39000, 'mismatch', '70112233');
create function pg_temp.sms(p_ref text) returns void language sql as $$
  insert into public.subscription_mm_sms (device_id, operator, sender, transaction_ref, amount,
         payer_msisdn, received_at, body_redacted, balance_check)
  select 'tel-1', 'orange_money', 'OrangeMoney', ref, amount, payer, now(), 'x', balance
    from sms_fixture where ref = p_ref;
$$;
create function pg_temp.declare(p_tenant uuid, p_ref text, p_plan text, p_interval text,
                                p_amount bigint) returns jsonb language sql as $$
  select public.mm_declare(p_tenant, null, p_ref, p_plan, p_interval, p_amount, 'XOF',
                           '22670112233', now());
$$;
create function pg_temp.pay(p_ref text) returns uuid language sql as $$
  -- La declaration OUVERTE d'abord : plusieurs lignes partagent now() ici.
  select id from public.subscription_mm_payments where transaction_ref = p_ref
   order by (status in ('pending', 'needs_review')) desc, created_at desc limit 1;
$$;

-- ===========================================================================
-- Droits
-- ===========================================================================
set local role authenticated;
select throws_ok(
  $q$ insert into public.subscription_mm_payments (tenant_id, operator, transaction_ref, plan,
        billing_interval, amount, currency, payer_msisdn)
      values ('bbbb0000-0000-0000-0000-00000000000a', 'orange_money', 'CI261211.2136.00000001',
              'starter', 'monthly', 39000, 'XOF', '70112233') $q$,
  '42501', null, 'authenticated ne peut pas declarer en direct');
select throws_ok(
  $q$ select public.mm_declare('bbbb0000-0000-0000-0000-00000000000a', null, 'CI261211.2136.00000001',
        'starter', 'monthly', 39000, 'XOF', '70112233') $q$,
  '42501', null, 'authenticated ne peut pas appeler mm_declare');
select throws_ok(
  $q$ select public.mm_try_match('orange_money', 'CI261211.2136.00000001') $q$,
  '42501', null, 'authenticated ne peut pas lancer le rapprochement');
select throws_ok(
  $q$ select * from public.subscription_mm_sms $q$,
  '42501', null, 'authenticated ne lit pas les SMS');
select throws_ok(
  $q$ select decided_by, received_amount, payer_msisdn from public.subscription_mm_payments $q$,
  '42501', null, 'le restaurant ne lit ni le decideur, ni le montant recu, ni le payeur (N13)');
select throws_ok(
  $q$ select review_reason from public.subscription_mm_payments $q$,
  '42501', null, 'le restaurant ne lit pas la raison technique de la revue (B3)');
select lives_ok(
  $q$ select status, amount, public_reason from public.subscription_mm_payments $q$,
  'le restaurant lit l etat de ses declarations (temoin positif)');
select throws_ok(
  $q$ select public.mm_set_balance('tel-1', 'v1.a.b.c', null, null) $q$,
  '42501', null, 'authenticated ne peut pas saisir le solde');
reset role;
set local role anon;
select throws_ok(
  $q$ select public.mm_admin_decide('bbbb0000-0000-0000-0000-00000000000a', 'confirm', 1, 'x',
        null, null) $q$,
  '42501', null, 'anon ne peut pas decider');
reset role;

-- ===========================================================================
-- SMS puis declaration
-- ===========================================================================
select pg_temp.sms('CI261211.2136.00000001');
select is(public.mm_try_match('orange_money', 'CI261211.2136.00000001')->>'outcome',
          'no_declaration', 'SMS seul : rien a rapprocher');
select is(pg_temp.declare('bbbb0000-0000-0000-0000-00000000000a', 'CI261211.2136.00000001',
                          'starter', 'monthly', 39000)->>'outcome',
          'applied', 'SMS puis declaration : applique');
select is((select subscription_status from public.tenants where slug = 'om-essai'),
          'active', 'le restaurant en essai devient actif');
select ok((select subscription_current_period_end > trial_ends_at + interval '27 days'
             from public.tenants where slug = 'om-essai'),
          'la periode commence a la fin de l essai (jours d essai conserves)');
select is((select consumed_by from public.subscription_mm_sms
            where transaction_ref = 'CI261211.2136.00000001'),
          pg_temp.pay('CI261211.2136.00000001'), 'le SMS est consomme');
select is(public.mm_try_match('orange_money', 'CI261211.2136.00000001')->>'outcome',
          'no_declaration', 'rejouer le rapprochement ne prolonge pas deux fois');

-- ===========================================================================
-- Unicite
-- ===========================================================================
select is(pg_temp.declare('bbbb0000-0000-0000-0000-00000000000c', 'CI261211.2136.00000001',
                          'starter', 'monthly', 39000)->>'outcome',
          'ref_used', 'un numero de transaction deja utilise est refuse');
select is(pg_temp.declare('bbbb0000-0000-0000-0000-00000000000c', 'CI261211.2136.00000003',
                          'starter', 'monthly', 39000)->>'outcome',
          'no_sms', 'declaration seule : en attente du SMS');
select is(pg_temp.declare('bbbb0000-0000-0000-0000-00000000000c', 'CI261211.2136.00000004',
                          'starter', 'monthly', 39000)->>'outcome',
          'already_open', 'une seule declaration ouverte par restaurant');

-- ===========================================================================
-- Montant insuffisant puis decision manuelle
-- ===========================================================================
select pg_temp.sms('CI261211.2136.00000003');
select is(public.mm_try_match('orange_money', 'CI261211.2136.00000003')->>'reason',
          'montant_insuffisant', 'montant insuffisant : a regarder');
select is((select subscription_status from public.tenants where slug = 'om-court'),
          'trial', 'le restaurant n est pas prolonge');
select is(public.mm_admin_decide(pg_temp.pay('CI261211.2136.00000003'), 'confirm', 30000, '',
                                 'aaaa0000-0000-0000-0000-000000000001', 'admin@x')->>'outcome',
          'reason_required', 'montant different sans raison : refuse');
select is(public.mm_admin_decide(pg_temp.pay('CI261211.2136.00000003'), 'confirm', 30000,
                                 'remise accordee', null, 'admin@x')->>'outcome',
          'applied', 'montant different avec raison : applique');
select is((select count(*)::int from public.platform_audit_log
            where target_id = pg_temp.pay('CI261211.2136.00000003')
              and action = 'mm_payment_confirm' and actor_email = 'admin@x'),
          1, 'la decision ecrit son journal dans la meme transaction');

-- ===========================================================================
-- Declaration puis SMS, restaurant gele pour essai expire, plan annuel
-- ===========================================================================
select is(pg_temp.declare('bbbb0000-0000-0000-0000-00000000000b', 'CI261211.2136.00000002',
                          'starter', 'yearly', 396000)->>'outcome',
          'no_sms', 'declaration seule');
select pg_temp.sms('CI261211.2136.00000002');
select is(public.mm_try_match('orange_money', 'CI261211.2136.00000002')->>'outcome',
          'applied', 'declaration puis SMS : applique');
select is((select subscription_status || '/' || is_active::text || '/' || coalesce(freeze_reason, '-')
             from public.tenants where slug = 'om-gele'),
          'active/true/-', 'le gel pour essai expire est leve');
select ok((select subscription_current_period_end > now() + interval '360 days'
             from public.tenants where slug = 'om-gele'),
          'un an est ajoute');
select is(public.mm_admin_decide(pg_temp.pay('CI261211.2136.00000002'), 'refuse', null, 'x',
                                 null, null)->>'outcome',
          'already_settled', 'une declaration appliquee ne se refuse plus');

-- ===========================================================================
-- Faux SMS, numero vole, trop-percu : jamais applique seul
-- ===========================================================================
select pg_temp.sms('CI261211.2136.00000010');
select is(pg_temp.declare('bbbb0000-0000-0000-0000-000000000012', 'CI261211.2136.00000010',
                          'starter', 'monthly', 39000)->>'reason',
          'solde_incoherent', 'solde incoherent (faux SMS probable) : a regarder');
select is(public.mm_admin_decide(pg_temp.pay('CI261211.2136.00000010'), 'refuse', null, 'faux SMS',
                                 null, null)->>'outcome', 'refused', 'refus');
select pg_temp.sms('CI261211.2136.00000011');
select is(pg_temp.declare('bbbb0000-0000-0000-0000-000000000012', 'CI261211.2136.00000011',
                          'starter', 'monthly', 39000)->>'reason',
          'solde_inconnu', 'solde non verifie : a regarder');
select lives_ok($q$ select public.mm_admin_decide(pg_temp.pay('CI261211.2136.00000011'), 'refuse',
                       null, 'x', null, null) $q$, 'refus');
select pg_temp.sms('CI261211.2136.00000012');
select is(pg_temp.declare('bbbb0000-0000-0000-0000-000000000012', 'CI261211.2136.00000012',
                          'starter', 'monthly', 39000)->>'reason',
          'payeur_different', 'numero de transaction d un autre payeur : a regarder');
select is((select sms_id from public.subscription_mm_payments
            where transaction_ref = 'CI261211.2136.00000012' and status = 'needs_review'),
          null, 'payeur different : le SMS d autrui n est pas rattache (pas de squat)');
-- Le vrai payeur declare le meme numero : il n est pas bloque, son paiement passe.
select is(public.mm_declare('bbbb0000-0000-0000-0000-00000000001c', null, 'CI261211.2136.00000012',
                            'starter', 'monthly', 39000, 'XOF', '76999999', now())->>'outcome',
          'applied', 'numero libere : le vrai payeur n est pas bloque par le squat (M2)');
select is(public.mm_admin_decide(pg_temp.pay('CI261211.2136.00000012'), 'confirm', 39000,
                                 'x', null, null)->>'outcome',
          'ref_used', 'numero deja applique ailleurs : confirmation refusee en clair (B7)');
select lives_ok($q$ select public.mm_admin_decide(pg_temp.pay('CI261211.2136.00000012'), 'refuse',
                       null, 'x', null, null) $q$, 'refus');
-- Paiement legitime depuis un autre telephone : confirme, son SMS est consomme
-- et ne peut plus etre recompte ailleurs (B7).
select pg_temp.sms('CI261211.2136.00000048');
select is(pg_temp.declare('bbbb0000-0000-0000-0000-00000000001d', 'CI261211.2136.00000048',
                          'starter', 'monthly', 39000)->>'outcome',
          'needs_review', 'autre telephone : a regarder');
select is(public.mm_admin_decide(pg_temp.pay('CI261211.2136.00000048'), 'confirm', 39000,
                                 'paye depuis le telephone du gerant', null, null)->>'outcome',
          'applied', 'confirmation du paiement legitime');
select is((select consumed_by from public.subscription_mm_sms
            where transaction_ref = 'CI261211.2136.00000048'),
          pg_temp.pay('CI261211.2136.00000048'), 'SMS rattache et consomme a la confirmation (B7)');
-- Deux SMS differents pour un numero : celui deja la ne paie plus rien seul (B8).
select pg_temp.sms('CI261211.2136.00000049');
update public.subscription_mm_sms set conflict_at = now()
 where transaction_ref = 'CI261211.2136.00000049';
select is(pg_temp.declare('bbbb0000-0000-0000-0000-00000000001d', 'CI261211.2136.00000049',
                          'starter', 'monthly', 39000)->>'reason',
          'conflit_numero', 'SMS en conflit : a regarder, motif dedie (B8)');
select pg_temp.sms('CI261211.2136.00000013');
select is(pg_temp.declare('bbbb0000-0000-0000-0000-000000000012', 'CI261211.2136.00000013',
                          'starter', 'monthly', 39000)->>'reason',
          'montant_superieur', 'trop-percu : a regarder');
select is((select subscription_status from public.tenants where slug = 'om-divers'),
          'trial', 'aucun de ces cas ne prolonge');

-- ===========================================================================
-- Un SMS ne paie jamais deux fois
-- ===========================================================================
-- Le SMS 00000010 est lie a une declaration refusee : le redeclarer ne casse rien.
select lives_ok($q$ select public.mm_admin_decide(pg_temp.pay('CI261211.2136.00000013'), 'refuse',
                       null, 'x', null, null) $q$, 'refus');
select is(pg_temp.declare('bbbb0000-0000-0000-0000-000000000012', 'CI261211.2136.00000010',
                          'starter', 'monthly', 39000)->>'reason',
          'sms_deja_utilise', 'refus puis meme numero : a regarder, sans erreur');
select lives_ok($q$ select public.mm_admin_decide(pg_temp.pay('CI261211.2136.00000010'), 'refuse',
                       null, 'x', null, null) $q$, 'refus');
-- Paiement en deux envois : 20000 + 19000, le second consomme par la decision.
select pg_temp.sms('CI261211.2136.00000016');
select pg_temp.sms('CI261211.2136.00000017');
select is(pg_temp.declare('bbbb0000-0000-0000-0000-000000000012', 'CI261211.2136.00000016',
                          'starter', 'monthly', 39000)->>'reason',
          'montant_insuffisant', 'premier envoi seul : insuffisant');
select is(public.mm_admin_decide(pg_temp.pay('CI261211.2136.00000016'), 'confirm', 39000,
                                 'deux envois', null, null,
                                 array['CI261211.2136.00000099'])->>'outcome',
          'extra_sms_unavailable', 'un envoi supplementaire inconnu est refuse');
select pg_temp.sms('CI261211.2136.00000043');
select is(public.mm_admin_decide(pg_temp.pay('CI261211.2136.00000016'), 'confirm', 39000,
                                 'deux envois', null, null,
                                 array['CI261211.2136.00000043'])->>'outcome',
          'extra_sms_unverified', 'un envoi supplementaire au solde non verifie est refuse (R2)');
select is(public.mm_admin_decide(pg_temp.pay('CI261211.2136.00000016'), 'confirm', 39000,
                                 'deux envois', null, null,
                                 array['CI261211.2136.00000017'])->>'outcome',
          'applied', 'deux envois confirmes ensemble');
select is(pg_temp.declare('bbbb0000-0000-0000-0000-00000000000a', 'CI261211.2136.00000017',
                          'starter', 'monthly', 39000)->>'reason',
          'sms_deja_utilise', 'le second envoi ne paie rien d autre');
select lives_ok($q$ select public.mm_admin_decide(pg_temp.pay('CI261211.2136.00000017'), 'refuse',
                       null, 'x', null, null) $q$, 'refus');

-- Confirmation manuelle sans SMS, puis le SMS arrive : rattache, ecart signale.
select is(pg_temp.declare('bbbb0000-0000-0000-0000-00000000000c', 'CI261211.2136.00000018',
                          'starter', 'monthly', 39000)->>'outcome', 'no_sms', 'en attente');
select is(public.mm_admin_decide(pg_temp.pay('CI261211.2136.00000018'), 'confirm', 39000, '',
                                 null, null)->>'outcome',
          'reason_required', 'confirmer sans SMS exige une raison');
select lives_ok($q$ select public.mm_admin_decide(pg_temp.pay('CI261211.2136.00000018'), 'confirm',
                       39000, 'vu dans l historique', null, null) $q$, 'confirmation sans SMS');
select pg_temp.sms('CI261211.2136.00000018');
select is(public.mm_try_match('orange_money', 'CI261211.2136.00000018')->>'outcome',
          'late_sms', 'le SMS tardif est rattache a la confirmation');

-- ===========================================================================
-- Gels jamais leves : litige, abonnement Stripe
-- ===========================================================================
select pg_temp.sms('CI261211.2136.00000014');
select is(pg_temp.declare('bbbb0000-0000-0000-0000-00000000000f', 'CI261211.2136.00000014',
                          'starter', 'monthly', 39000)->>'reason',
          'restaurant_bloque', 'litige : a regarder');
select is(public.mm_admin_decide(pg_temp.pay('CI261211.2136.00000014'), 'confirm', 39000, '',
                                 null, null)->>'outcome',
          'tenant_in_dispute', 'meme une confirmation manuelle ne leve pas un litige');
select pg_temp.sms('CI261211.2136.00000015');
select is(pg_temp.declare('bbbb0000-0000-0000-0000-000000000010', 'CI261211.2136.00000015',
                          'starter', 'monthly', 39000)->>'reason',
          'abonnement_stripe', 'abonnement Stripe encore reference : a regarder');
select is(public.mm_admin_decide(pg_temp.pay('CI261211.2136.00000015'), 'confirm', 39000, '',
                                 null, null)->>'outcome',
          'stripe_still_active', 'confirmer exige d abord de resilier l abonnement Stripe (N4)');
select pg_temp.sms('CI261211.2136.00000042');
select is(pg_temp.declare('bbbb0000-0000-0000-0000-000000000017', 'CI261211.2136.00000042',
                          'starter', 'monthly', 39000)->>'reason',
          'gel_carte_a_verifier', 'gel ne de la carte : jamais leve sans personne (N8)');

-- SMS rejoue apres refus, redeclaration et confirmation : pas d'erreur (N3).
select pg_temp.sms('CI261211.2136.00000041');
select is(pg_temp.declare('bbbb0000-0000-0000-0000-000000000016', 'CI261211.2136.00000041',
                          'starter', 'monthly', 39000)->>'reason', 'solde_incoherent', 'rejeu : D1');
select lives_ok($q$ select public.mm_admin_decide(pg_temp.pay('CI261211.2136.00000041'), 'refuse',
                       null, 'x', null, null) $q$, 'rejeu : D1 refusee');
select is(pg_temp.declare('bbbb0000-0000-0000-0000-000000000016', 'CI261211.2136.00000041',
                          'starter', 'monthly', 39000)->>'reason', 'sms_deja_utilise', 'rejeu : D2');
select is(public.mm_admin_decide(pg_temp.pay('CI261211.2136.00000041'), 'confirm', 39000,
                                 'verifie dans l historique', null, null)->>'outcome',
          'applied', 'rejeu : D2 confirmee');
select lives_ok($q$ select public.mm_try_match('orange_money', 'CI261211.2136.00000041') $q$,
                'rejeu du SMS : ni erreur ni double rattachement');

-- ===========================================================================
-- Gel a J+3
-- ===========================================================================
insert into public.subscription_mm_payments (tenant_id, operator, transaction_ref, plan,
       billing_interval, amount, currency, payer_msisdn, status, period_start, period_end, anchor_day)
select id, 'orange_money', 'CI261111.0900.000000' || upper(right(slug, 2)), 'starter', 'monthly',
       39000, 'XOF', '70112233', 'applied', subscription_current_period_end - interval '1 month',
       subscription_current_period_end, 1
  from public.tenants where slug in ('om-retard', 'om-attente', 'om-refus');
-- om-attente : declaration en cours. om-refus : declaration en cours MAIS un
-- refus depuis l'echeance (report deja consomme).
insert into public.subscription_mm_payments (tenant_id, operator, transaction_ref, plan,
       billing_interval, amount, currency, payer_msisdn, status, created_at)
values
  ('bbbb0000-0000-0000-0000-00000000000e', 'orange_money', 'CI261211.2136.00000020',
   'starter', 'monthly', 39000, 'XOF', '70112233', 'pending', now()),
  ('bbbb0000-0000-0000-0000-000000000011', 'orange_money', 'CI261211.2136.00000021',
   'starter', 'monthly', 39000, 'XOF', '70112233', 'refused', now() - interval '1 day'),
  ('bbbb0000-0000-0000-0000-000000000011', 'orange_money', 'CI261211.2136.00000022',
   'starter', 'monthly', 39000, 'XOF', '70112233', 'pending', now());

-- Paiements dont la periode ne colle plus a l'echeance du restaurant.
insert into public.subscription_mm_payments (tenant_id, operator, transaction_ref, plan,
       billing_interval, amount, currency, payer_msisdn, status, period_start, period_end, anchor_day)
values
  ('bbbb0000-0000-0000-0000-000000000013', 'orange_money', 'CI261111.0900.00000030', 'starter',
   'monthly', 39000, 'XOF', '70112233', 'applied', now() - interval '70 days',
   now() - interval '40 days', 1),
  ('bbbb0000-0000-0000-0000-000000000014', 'orange_money', 'CI261111.0900.00000031', 'starter',
   'monthly', 39000, 'XOF', '70112233', 'applied', now() - interval '50 days',
   now() - interval '20 days', 1);
select is((select reminder from public.mm_renewals_due(now(), 50)
            where tenant_id = 'bbbb0000-0000-0000-0000-000000000014'),
          'd3', 'echeance prolongee a la main : le rappel suit l echeance du restaurant');
select public.mm_mark_reminded(pg_temp.pay('CI261111.0900.00000031'), 'd3',
         (select subscription_current_period_end from public.tenants where slug = 'om-rappel'));
select is((select count(*)::int from public.mm_renewals_due(now(), 50)
            where tenant_id = 'bbbb0000-0000-0000-0000-000000000014'),
          0, 'rappel J-3 memorise : pas renvoye');
update public.tenants set subscription_current_period_end = now() + interval '2 days 2 hours'
 where slug = 'om-rappel';
select is((select reminder from public.mm_renewals_due(now(), 50)
            where tenant_id = 'bbbb0000-0000-0000-0000-000000000014'),
          'd3', 'echeance prolongee apres le rappel : rappels remis a zero (N9)');

-- Argent recu (SMS rattache) en console depuis 7 jours : pas de gel (N2).
select pg_temp.sms('CI261211.2136.00000040');
insert into public.subscription_mm_payments (tenant_id, operator, transaction_ref, plan,
       billing_interval, amount, currency, payer_msisdn, status, period_start, period_end, anchor_day)
values ('bbbb0000-0000-0000-0000-000000000015', 'orange_money', 'CI261111.0900.00000032', 'starter',
        'monthly', 39000, 'XOF', '70112233', 'applied', now() - interval '34 days',
        now() - interval '4 days', 1);
insert into public.subscription_mm_payments (tenant_id, operator, transaction_ref, plan,
       billing_interval, amount, currency, payer_msisdn, status, review_reason, sms_id, created_at,
       received_amount)
select 'bbbb0000-0000-0000-0000-000000000015', 'orange_money', 'CI261211.2136.00000040', 'starter',
       'monthly', 39000, 'XOF', '70112233', 'needs_review', 'changement_de_formule', id,
       now() - interval '7 days', 39000
  from public.subscription_mm_sms where transaction_ref = 'CI261211.2136.00000040';

-- SMS au solde douteux (peut-etre faux) en console depuis 7 jours : le gel joue.
insert into public.subscription_mm_payments (tenant_id, operator, transaction_ref, plan,
       billing_interval, amount, currency, payer_msisdn, status, period_start, period_end, anchor_day)
values ('bbbb0000-0000-0000-0000-00000000001b', 'orange_money', 'CI261111.0900.00000034', 'starter',
        'monthly', 39000, 'XOF', '70112233', 'applied', now() - interval '34 days',
        now() - interval '4 days', 1);
select pg_temp.sms('CI261211.2136.00000047');
insert into public.subscription_mm_payments (tenant_id, operator, transaction_ref, plan,
       billing_interval, amount, currency, payer_msisdn, status, review_reason, sms_id, created_at,
       received_amount)
select 'bbbb0000-0000-0000-0000-00000000001b', 'orange_money', 'CI261211.2136.00000047', 'starter',
       'monthly', 39000, 'XOF', '70112233', 'needs_review', 'solde_incoherent', id,
       now() - interval '7 days', 39000
  from public.subscription_mm_sms where transaction_ref = 'CI261211.2136.00000047';

-- Envoi symbolique (100 FCFA, vrai SMS) en console : ne retient PAS le gel (R1).
insert into public.subscription_mm_payments (tenant_id, operator, transaction_ref, plan,
       billing_interval, amount, currency, payer_msisdn, status, period_start, period_end, anchor_day)
values ('bbbb0000-0000-0000-0000-000000000018', 'orange_money', 'CI261111.0900.00000033', 'starter',
        'monthly', 39000, 'XOF', '70112233', 'applied', now() - interval '34 days',
        now() - interval '4 days', 1);
select pg_temp.sms('CI261211.2136.00000044');
select is(pg_temp.declare('bbbb0000-0000-0000-0000-000000000018', 'CI261211.2136.00000044',
                          'starter', 'monthly', 39000)->>'reason',
          'montant_insuffisant', 'envoi symbolique : a regarder');

-- Ancien client carte gele faute de paiement Orange Money : jamais degele seul (B2).
select pg_temp.sms('CI261211.2136.00000045');
select is(pg_temp.declare('bbbb0000-0000-0000-0000-000000000019', 'CI261211.2136.00000045',
                          'starter', 'monthly', 39000)->>'reason',
          'gel_carte_a_verifier', 'client passe par la carte : un litige peut se cacher (B2)');

-- Alerte "SMS non recu" deja envoyee, puis le SMS arrive douteux : nouvelle alerte (B5).
select is(pg_temp.declare('bbbb0000-0000-0000-0000-00000000001a', 'CI261211.2136.00000046',
                          'starter', 'monthly', 39000)->>'outcome', 'no_sms', 'alerte : en attente');
update public.subscription_mm_payments set alerted_at = now()
 where transaction_ref = 'CI261211.2136.00000046';
select pg_temp.sms('CI261211.2136.00000046');
select is(public.mm_try_match('orange_money', 'CI261211.2136.00000046')->>'reason',
          'solde_incoherent', 'alerte : SMS douteux');
select is((select alerted_at from public.subscription_mm_payments
            where transaction_ref = 'CI261211.2136.00000046'),
          null, 'passage a regarder : l alerte repart (B5)');

-- Saisie du solde reel : reference et journal ensemble (B1).
insert into public.subscription_mm_devices (device_id) values ('tel-test');
select ok(public.mm_set_balance('tel-test', 'v1.a.b.c', null, 'admin@example.test'),
          'solde saisi sur un telephone connu');
select is((select count(*)::int from public.platform_audit_log
            where action = 'mm_balance_set' and target_label = 'tel-test'),
          1, 'saisie journalisee, sans montant');
select ok(not public.mm_set_balance('inconnu', 'v1.a.b.c', null, null),
          'telephone inconnu : rien ecrit (temoin negatif)');

select is(public.mm_freeze_overdue(now(), interval '3 days', interval '72 hours', 25),
          5, 'cinq restaurants geles');
select is((select freeze_reason from public.tenants where slug = 'om-prolonge'),
          'mobile_money_unpaid', 'echeance changee a la main : le gel joue quand meme');
select is((select subscription_status from public.tenants where slug = 'om-argent-recu'),
          'active', 'argent recu en attente de decision : jamais gele (N2)');
select is((select freeze_reason from public.tenants where slug = 'om-symbolique'),
          'mobile_money_unpaid', 'envoi symbolique : gele quand meme (R1)');
select is((select freeze_reason from public.tenants where slug = 'om-faux-sms'),
          'mobile_money_unpaid', 'SMS au solde douteux : ne retient pas le gel au-dela du delai');
select is((select subscription_status || '/' || coalesce(freeze_reason, '-')
             from public.tenants where slug = 'om-retard'),
          'frozen/mobile_money_unpaid', 'le restaurant sans declaration est gele');
select is((select subscription_status from public.tenants where slug = 'om-attente'),
          'active', 'le restaurant avec une declaration en cours ne l est pas');

select * from finish();
rollback;
