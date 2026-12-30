-- Activation manuelle d'un abonnement (migration 20261214190000).
--
-- Ce que ce test prouve, dans la BASE :
--   - seul service_role execute la fonction (anon, authenticated : refus) ;
--   - essai en cours : la formule payee s'applique tout de suite (statut
--     active), la periode court de la fin de l'essai a fin d'essai + N mois ;
--   - meme formule, periode en cours : la periode commence a sa fin (jamais
--     raccourcie) ; autre formule : elle commence maintenant (mm_apply_payment) ;
--   - meme reference rejouee a l'identique : rien ne change (idempotence) ;
--   - meme reference, autres parametres : ref_conflict, rien ne change ;
--   - meme reference, autre restaurant : refus ;
--   - abonnement Stripe vivant, facture Stripe impayee, litige, suspension : refus ;
--   - journal avec ip et user_agent dans la meme transaction ;
--   - la ligne manuelle entre dans les rappels et dans le gel a J+3
--     (temoin : pas de gel a J+2).
--
-- Execution : scripts/run-pgtap.sh --local

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
set local timezone = 'UTC';

select plan(41);

insert into auth.users (id, email) values
  ('cccc0000-0000-0000-0000-0000000000a1', 'super@attabl.test');

insert into public.tenants (id, slug, name, is_active, currency, subscription_status,
                            subscription_plan, trial_ends_at, freeze_reason,
                            subscription_current_period_end, stripe_subscription_id)
values
  ('cccc0000-0000-0000-0000-000000000001', 'man-essai', 'Hotel Essai', true, 'XOF', 'trial',
   'starter', '2027-01-10 09:00:00+00', null, null, null),
  ('cccc0000-0000-0000-0000-000000000002', 'man-actif', 'Hotel Actif', true, 'XOF', 'active',
   'pro', null, null, '2027-01-31 08:00:00+00', null),
  ('cccc0000-0000-0000-0000-000000000003', 'man-stripe', 'Hotel Stripe', true, 'XOF', 'active',
   'starter', null, null, '2027-01-20 08:00:00+00', 'sub_vivant'),
  ('cccc0000-0000-0000-0000-000000000004', 'man-litige', 'Hotel Litige', false, 'XOF', 'frozen',
   'starter', null, 'dispute', null, null),
  ('cccc0000-0000-0000-0000-000000000005', 'man-gele', 'Hotel Gele', false, 'XOF', 'frozen',
   'starter', '2026-12-01 09:00:00+00', 'trial_expired', null, null),
  ('cccc0000-0000-0000-0000-000000000006', 'man-suspendu', 'Hotel Suspendu', true, 'XOF', 'trial',
   'starter', '2027-01-10 09:00:00+00', null, null, null),
  ('cccc0000-0000-0000-0000-000000000008', 'man-change', 'Hotel Change', true, 'XOF', 'active',
   'pro', null, null, '2027-01-31 08:00:00+00', null),
  ('cccc0000-0000-0000-0000-000000000009', 'man-impaye', 'Hotel Impaye', false, 'XOF', 'frozen',
   'pro', null, 'stripe_unpaid', '2026-12-01 08:00:00+00', null);
update public.tenants set suspended_at = now()
 where id = 'cccc0000-0000-0000-0000-000000000006';

create function pg_temp.act(p_tenant uuid, p_ref text, p_months int, p_now timestamptz)
returns jsonb language sql as $$
  select public.manual_activate_subscription(p_tenant, 'business', p_months, 120000, 'XOF',
           'cash', p_ref, 'paye au comptoir', 'cccc0000-0000-0000-0000-0000000000a1',
           'super@attabl.test', '203.0.113.7', 'Mozilla/5.0 test', p_now);
$$;
create function pg_temp.actp(p_tenant uuid, p_plan text, p_ref text, p_months int, p_now timestamptz)
returns jsonb language sql as $$
  select public.manual_activate_subscription(p_tenant, p_plan, p_months, 120000, 'XOF',
           'cash', p_ref, null, 'cccc0000-0000-0000-0000-0000000000a1',
           'super@attabl.test', '203.0.113.7', 'Mozilla/5.0 test', p_now);
$$;

-- ===========================================================================
-- Droits
-- ===========================================================================
set local role authenticated;
select throws_ok(
  $q$ select public.manual_activate_subscription('cccc0000-0000-0000-0000-000000000001', 'pro',
        1, 1000, 'XOF', 'cash', 'MANUEL-AUTH-01', null, 'cccc0000-0000-0000-0000-0000000000a1',
        null, null, null) $q$,
  '42501', null, 'authenticated ne peut pas activer');
reset role;
set local role anon;
select throws_ok(
  $q$ select public.manual_activate_subscription('cccc0000-0000-0000-0000-000000000001', 'pro',
        1, 1000, 'XOF', 'cash', 'MANUEL-ANON-01', null, 'cccc0000-0000-0000-0000-0000000000a1',
        null, null, null) $q$,
  '42501', null, 'anon ne peut pas activer');
reset role;
select ok(has_function_privilege('service_role',
  'public.manual_activate_subscription(uuid, text, integer, bigint, text, text, text, text, uuid, text, text, text, timestamptz, uuid[])',
  'EXECUTE'), 'service_role execute la fonction (temoin positif)');

-- ===========================================================================
-- Essai : la periode commence a la fin de l'essai
-- ===========================================================================
select is(pg_temp.act('cccc0000-0000-0000-0000-000000000001', 'RECU-ESSAI-001', 1,
                      '2026-12-26 10:00:00+00')->>'outcome', 'applied', 'essai active pour 1 mois');
select is((select subscription_current_period_start from public.tenants
            where slug = 'man-essai'), '2027-01-10 09:00:00+00'::timestamptz,
          'debut = fin de l essai (jours d essai conserves)');
select is((select subscription_current_period_end from public.tenants
            where slug = 'man-essai'), '2027-02-10 09:00:00+00'::timestamptz,
          'fin = fin d essai + 1 mois');
select is((select subscription_status || '/' || subscription_plan || '/' || billing_interval
             from public.tenants where slug = 'man-essai'),
          'active/business/monthly', 'restaurant actif sur le plan paye');
select is((select operator || '/' || status || '/' || payment_method || '/' || months
             from public.subscription_mm_payments where transaction_ref = 'RECU-ESSAI-001'),
          'manual/applied/cash/1', 'ligne manuelle appliquee');
select is((select metadata->>'ip_address' || '|' || (metadata->>'user_agent')
             from public.platform_audit_log where action = 'subscription_manual_activation'
              and tenant_id = 'cccc0000-0000-0000-0000-000000000001'),
          '203.0.113.7|Mozilla/5.0 test', 'journal avec ip et user_agent');

-- Idempotence : meme reference, meme restaurant, rien ne bouge.
select is(pg_temp.act('cccc0000-0000-0000-0000-000000000001', 'RECU-ESSAI-001', 1,
                      '2026-12-27 10:00:00+00')->>'outcome', 'already_applied',
          'meme reference rejouee : deja appliquee');
select is((select subscription_current_period_end from public.tenants
            where slug = 'man-essai'), '2027-02-10 09:00:00+00'::timestamptz,
          'rejeu : la periode n est pas prolongee une seconde fois');
select is((select count(*)::int from public.platform_audit_log
            where action = 'subscription_manual_activation'
              and tenant_id = 'cccc0000-0000-0000-0000-000000000001'),
          1, 'rejeu : aucun second journal');
-- Meme reference, meme restaurant, AUTRES parametres : conflit explicite.
select is(pg_temp.act('cccc0000-0000-0000-0000-000000000001', 'RECU-ESSAI-001', 3,
                      '2026-12-27 10:00:00+00')->>'outcome', 'ref_conflict',
          'meme reference, autre duree : ref_conflict (pas already_applied)');
select is(pg_temp.actp('cccc0000-0000-0000-0000-000000000001', 'pro', 'RECU-ESSAI-001', 1,
                       '2026-12-27 10:00:00+00')->>'outcome', 'ref_conflict',
          'meme reference, autre formule : ref_conflict');
select is((select subscription_current_period_end || '/' || subscription_plan
             from public.tenants where slug = 'man-essai'),
          '2027-02-10 09:00:00+00/business', 'conflit : rien ne change');
-- Autre reference, meme restaurant : prolonge depuis la fin en cours (temoin).
select is(pg_temp.act('cccc0000-0000-0000-0000-000000000001', 'RECU-ESSAI-002', 3,
                      '2026-12-27 10:00:00+00')->>'period_end', '2027-05-10T09:00:00+00:00',
          'nouvelle reference : 3 mois ajoutes a la fin en cours');

-- Meme reference, autre restaurant : refus.
select is(pg_temp.act('cccc0000-0000-0000-0000-000000000002', 'RECU-ESSAI-001', 1,
                      '2026-12-27 10:00:00+00')->>'outcome', 'ref_used',
          'reference d un autre restaurant : refusee');

-- ===========================================================================
-- Periode en cours : prolonger, jamais raccourcir
-- ===========================================================================
select is(pg_temp.actp('cccc0000-0000-0000-0000-000000000002', 'pro', 'RECU-ACTIF-001', 12,
                       '2026-12-27 10:00:00+00')->>'period_start', '2027-01-31T08:00:00+00:00',
          'meme formule : debut = fin de la periode en cours (pas maintenant)');
select is((select subscription_current_period_end || '/' || billing_interval
             from public.tenants where slug = 'man-actif'),
          '2028-01-31 08:00:00+00/yearly', '12 mois = annuel, ancre sur le 31');

-- Autre formule : elle commence maintenant (meme regle que mm_apply_payment).
select is(pg_temp.actp('cccc0000-0000-0000-0000-000000000008', 'business', 'RECU-CHANGE-01', 1,
                       '2026-12-27 10:00:00+00')->>'period_start', '2026-12-27T10:00:00+00:00',
          'autre formule : debut maintenant');
select is((select subscription_plan || '/' || subscription_current_period_end
             from public.tenants where slug = 'man-change'),
          'business/2027-01-27 10:00:00+00', 'autre formule : fin = maintenant + 1 mois');

-- ===========================================================================
-- Refus
-- ===========================================================================
select is(pg_temp.act('cccc0000-0000-0000-0000-000000000003', 'RECU-STRIPE-01', 1,
                      now())->>'outcome', 'stripe_still_active', 'Stripe vivant : refus');
select is((select subscription_current_period_end from public.tenants where slug = 'man-stripe'),
          '2027-01-20 08:00:00+00'::timestamptz, 'Stripe vivant : rien ne change');
select is(pg_temp.act('cccc0000-0000-0000-0000-000000000009', 'RECU-IMPAYE-1', 1,
                      now())->>'outcome', 'tenant_stripe_unpaid',
          'facture Stripe impayee : refus');
select is((select subscription_status || '/' || freeze_reason from public.tenants
            where slug = 'man-impaye'),
          'frozen/stripe_unpaid', 'facture Stripe impayee : reste gele');
select is((select count(*)::int from public.subscription_mm_payments
            where tenant_id = 'cccc0000-0000-0000-0000-000000000009'),
          0, 'facture Stripe impayee : aucune ligne ecrite');
select is(pg_temp.act('cccc0000-0000-0000-0000-000000000004', 'RECU-LITIGE-1', 1,
                      now())->>'outcome', 'tenant_in_dispute', 'litige : refus');
select is(pg_temp.act('cccc0000-0000-0000-0000-000000000006', 'RECU-SUSP-001', 1,
                      now())->>'outcome', 'tenant_suspended', 'suspendu : refus');
select is(public.manual_activate_subscription('cccc0000-0000-0000-0000-000000000005', 'pro', 1,
            1000, 'XOF', 'cash', 'RECU-ACTEUR-1', null, null, null, null, null, now())->>'outcome',
          'actor_required', 'sans auteur : refus');
select throws_ok(
  $q$ select public.manual_activate_subscription('cccc0000-0000-0000-0000-000000000005', 'pro',
        2, 1000, 'XOF', 'cash', 'RECU-DUREE-01', null, 'cccc0000-0000-0000-0000-0000000000a1',
        null, null, null) $q$,
  '23514', null, 'duree hors liste (2 mois) : refusee par la contrainte');

-- ===========================================================================
-- Gele, essai expire : la periode commence maintenant ; gel a J+3 seulement
-- ===========================================================================
select is(pg_temp.act('cccc0000-0000-0000-0000-000000000005', 'RECU-GELE-001', 1,
                      '2026-12-14 12:00:00+00')->>'unfrozen', 'true', 'gele : degele');
select is((select subscription_current_period_end from public.tenants where slug = 'man-gele'),
          '2027-01-14 12:00:00+00'::timestamptz, 'gele : debut maintenant, fin + 1 mois');
select is((select count(*)::int from public.mm_renewals_due('2027-01-10 12:00:00+00', 100)
            where tenant_id = 'cccc0000-0000-0000-0000-000000000005'),
          1, 'la ligne manuelle declenche le rappel J-7');
select is(public.mm_freeze_overdue('2027-01-16 12:00:00+00', interval '3 days',
                                   interval '72 hours', 100), 0, 'J+2 : pas de gel (temoin negatif)');
select is(public.mm_freeze_overdue('2027-01-17 12:00:01+00', interval '3 days',
                                   interval '72 hours', 100), 1, 'J+3 : un restaurant gele');
select is((select subscription_status || '/' || freeze_reason from public.tenants
            where slug = 'man-gele'),
          'frozen/mobile_money_unpaid', 'J+3 : gel par mm_freeze_overdue');

-- ===========================================================================
-- Equipe d'une formule Starter activee a la main (maxStaff 5)
-- Regle (plan-enforcement.service.ts + declencheur B75) : le proprietaire prend
-- le siege d'administrateur, il ne compte PAS dans le personnel ; le gerant et
-- tous les autres postes comptent. 5 membres de personnel passent, le 6e non.
-- ===========================================================================
insert into public.tenants (id, slug, name, is_active, currency, subscription_status,
                            subscription_plan, trial_ends_at)
values ('cccc0000-0000-0000-0000-000000000007', 'man-equipe', 'Hotel Equipe', true, 'XOF',
        'trial', 'starter', now() + interval '3 days');
insert into auth.users (id, email)
select ('cccc0000-0000-0000-0000-0000000001' || lpad(i::text, 2, '0'))::uuid,
       'equipe' || i || '@attabl.test'
  from generate_series(0, 6) i;
select is(public.manual_activate_subscription('cccc0000-0000-0000-0000-000000000007', 'starter',
            1, 15000, 'XOF', 'cash', 'RECU-EQUIPE-1', null,
            'cccc0000-0000-0000-0000-0000000000a1', null, null, null, now())->>'outcome',
          'applied', 'Starter active a la main (fin de l essai Business)');
set local request.jwt.claim.role = 'service_role';
select lives_ok($q$ insert into public.admin_users (tenant_id, user_id, email, postes, is_active)
  select 'cccc0000-0000-0000-0000-000000000007',
         ('cccc0000-0000-0000-0000-0000000001' || lpad(i::text, 2, '0'))::uuid,
         'equipe' || i || '@attabl.test',
         case i when 0 then '{owner}'::text[] else '{waiter}'::text[] end, true
    from generate_series(0, 4) i $q$, 'proprietaire + 4 serveurs');
select lives_ok($q$ insert into public.admin_users (tenant_id, user_id, email, postes, is_active)
  values ('cccc0000-0000-0000-0000-000000000007', 'cccc0000-0000-0000-0000-000000000105',
          'equipe5@attabl.test', '{manager}', true) $q$, '5e membre du personnel (gerant) : accepte');
select throws_ok($q$ insert into public.admin_users (tenant_id, user_id, email, postes, is_active)
  values ('cccc0000-0000-0000-0000-000000000007', 'cccc0000-0000-0000-0000-000000000106',
          'equipe6@attabl.test', '{cashier}', true) $q$, null, null,
          '6e membre du personnel : refuse en base');
set local request.jwt.claim.role = '';
select is((select count(*)::int from public.admin_users
            where tenant_id = 'cccc0000-0000-0000-0000-000000000007'
              and not ('owner' = any (postes))),
          5, 'le proprietaire ne compte pas : 5 membres de personnel');

select * from finish();
rollback;
