-- Paiement attendu et debut de la periode payee (migration 20270102090000).
--
-- Ce que ce test prouve, dans la BASE :
--   - seul service_role execute les fonctions et lit les deux tables ;
--   - coupe puis rouvert : la periode payee part de la reouverture, pas de la
--     fin de l'essai prolonge ; jamais coupe : de la fin d'essai d'origine ;
--   - une seconde prolongation garde ce debut, une coupure entre les deux le
--     remplace ;
--   - 6 mois payes apres une attente : bonne date de fin, rappels dans les 7
--     derniers jours seulement ;
--   - Orange Money suit la meme regle ;
--   - renouvellement en retard mais jamais coupe : du jour de fin ;
--   - renouvellement garde ouvert : reste actif avec sa formule, le gel attend la
--     date, la suite part de la fin payee (ou de la reouverture) ;
--   - refus : suspendu, carte, litige, deja paye ; rien n'est ecrit ;
--   - attente plus longue que la duree payee : jamais coupe juste apres ;
--   - versements : rejeu sans effet, somme exacte exigee, jamais comptes deux
--     fois, jamais ceux d'un autre restaurant.
--
-- Execution : scripts/run-pgtap.sh --local

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
set local timezone = 'UTC';

select plan(108);

insert into auth.users (id, email) values
  ('dddd0000-0000-0000-0000-0000000000a1', 'super@attabl.test');

insert into public.tenants (id, slug, name, is_active, currency, subscription_status,
                            subscription_plan, trial_ends_at, freeze_reason,
                            subscription_current_period_end, stripe_subscription_id)
values
  ('dddd0000-0000-0000-0000-000000000001', 'att-coupe', 'Hotel Coupe', false, 'XOF', 'frozen',
   'starter', '2026-12-28 09:00:00+00', 'trial_expired', null, null),
  ('dddd0000-0000-0000-0000-000000000002', 'att-ouvert', 'Hotel Ouvert', true, 'XOF', 'trial',
   'starter', '2027-01-03 09:00:00+00', null, null, null),
  ('dddd0000-0000-0000-0000-000000000003', 'att-om', 'Hotel Orange', false, 'XOF', 'frozen',
   'starter', '2026-12-28 09:00:00+00', 'trial_expired', null, null),
  ('dddd0000-0000-0000-0000-000000000004', 'att-retard', 'Hotel Retard', true, 'XOF', 'trial',
   'pro', '2026-12-01 09:00:00+00', null, null, null),
  ('dddd0000-0000-0000-0000-000000000005', 'att-suspendu', 'Hotel Suspendu', true, 'XOF', 'trial',
   'starter', '2027-01-03 09:00:00+00', null, null, null),
  ('dddd0000-0000-0000-0000-000000000006', 'att-carte', 'Hotel Carte', true, 'XOF', 'trial',
   'starter', '2027-01-03 09:00:00+00', null, null, 'sub_vivant'),
  ('dddd0000-0000-0000-0000-000000000007', 'att-litige', 'Hotel Litige', false, 'XOF', 'frozen',
   'starter', null, 'dispute', null, null),
  ('dddd0000-0000-0000-0000-000000000008', 'att-paye', 'Hotel Paye', true, 'XOF', 'active',
   'starter', null, null, '2027-03-01 09:00:00+00', null),
  ('dddd0000-0000-0000-0000-000000000009', 'att-recoupe', 'Hotel Recoupe', true, 'XOF', 'trial',
   'starter', '2027-01-03 09:00:00+00', null, null, null),
  ('dddd0000-0000-0000-0000-00000000000a', 'att-ancien', 'Hotel Ancien', true, 'XOF', 'active',
   'starter', null, null, '2026-03-01 09:00:00+00', null);
update public.tenants set suspended_at = now()
 where id = 'dddd0000-0000-0000-0000-000000000005';

create function pg_temp.t(n text) returns uuid language sql as $$
  select ('dddd0000-0000-0000-0000-00000000000' || n)::uuid;
$$;
create function pg_temp.garder(n text, p_days int, p_now timestamptz)
returns jsonb language sql as $$
  select public.keep_subscription_open(pg_temp.t(n), p_days, 'bank_transfer', 'virement promis',
           'dddd0000-0000-0000-0000-0000000000a1', 'super@attabl.test', '203.0.113.7',
           'Mozilla/5.0 test', p_now);
$$;
create function pg_temp.payer(n text, p_plan text, p_ref text, p_months int, p_now timestamptz,
                              p_instalments uuid[] default null, p_amount bigint default 90000)
returns jsonb language sql as $$
  select public.manual_activate_subscription(pg_temp.t(n), p_plan, p_months, p_amount, 'XOF',
           'check', p_ref, null, 'dddd0000-0000-0000-0000-0000000000a1', 'super@attabl.test',
           null, null, p_now, p_instalments);
$$;
create function pg_temp.verser(n text, p_amount bigint, p_ref text)
returns jsonb language sql as $$
  select public.record_subscription_instalment(pg_temp.t(n), p_amount, 'XOF', 'cash', p_ref, null,
           'dddd0000-0000-0000-0000-0000000000a1', 'super@attabl.test', null, null,
           '2027-01-05 10:00:00+00');
$$;

-- ===========================================================================
-- Droits
-- ===========================================================================
select ok(not has_function_privilege(r, f, 'EXECUTE'), r || ' : pas ' || split_part(f, '(', 1))
  from unnest(array['anon', 'authenticated']) r,
       unnest(array[
         'public.keep_subscription_open(uuid, integer, text, text, uuid, text, text, text, timestamptz)',
         'public.record_subscription_instalment(uuid, bigint, text, text, text, text, uuid, text, text, text, timestamptz)',
         'public.manual_activate_subscription(uuid, text, integer, bigint, text, text, text, text, uuid, text, text, text, timestamptz, uuid[])',
         'public.subscription_period_start(public.tenants, text, integer, timestamptz)'
       ]) f;
select ok(has_function_privilege('service_role',
  'public.keep_subscription_open(uuid, integer, text, text, uuid, text, text, text, timestamptz)',
  'EXECUTE'), 'service_role garde ouvert (temoin positif)');
set local role authenticated;
select throws_ok('select 1 from public.subscription_payment_waits', '42501', null,
  'authenticated ne lit pas les attentes');
select throws_ok('select 1 from public.subscription_instalments', '42501', null,
  'authenticated ne lit pas les versements');
reset role;

-- ===========================================================================
-- Coupe, rouvert, paye 6 mois
-- ===========================================================================
select is(pg_temp.garder('1', 15, '2026-12-30 10:00:00+00') - 'period_start',
  '{"outcome": "kept_open", "until": "2027-01-14T23:59:00+00:00"}'::jsonb, 'coupe : rouvert 15 jours');
select is((select subscription_status || '/' || is_active || '/' || (freeze_reason is null)
             from public.tenants where slug = 'att-coupe'), 'trial/true/true', 'coupe : de nouveau ouvert');
select is((select metadata #>> '{previous,freeze_reason}' || '|' || (metadata ->> 'ip_address') || '|' || reason
             from public.platform_audit_log where action = 'keep_open_tenant' and tenant_id = pg_temp.t('1')),
  'trial_expired|203.0.113.7|virement promis', 'journal dans la meme transaction');
select is(pg_temp.payer('1', 'business', 'CHEQUE-0001', 6, '2027-01-08 15:00:00+00')->>'outcome',
  'applied', 'cheque de 6 mois enregistre');
select is((select subscription_current_period_start || ' > ' || subscription_current_period_end
             from public.tenants where slug = 'att-coupe'),
  '2026-12-30 10:00:00+00 > 2027-06-30 10:00:00+00',
  'la periode part de la reouverture : les jours d attente sont dedans');
select is((select payment_method from public.subscription_mm_payments where transaction_ref = 'CHEQUE-0001'),
  'check', 'cheque garde comme cheque');
select is((select count(*)::int from public.subscription_payment_waits w
             join public.subscription_mm_payments p on p.id = w.closed_by_payment
            where w.tenant_id = pg_temp.t('1') and p.transaction_ref = 'CHEQUE-0001'),
  1, 'attente close par ce paiement');
select is((select count(*)::int from public.mm_renewals_due('2027-01-10 10:00:00+00', 100)
            where tenant_id = pg_temp.t('1')), 0, 'aucun rappel juste apres le paiement');
select is((select count(*)::int from public.mm_renewals_due('2027-06-23 09:00:00+00', 100)
            where tenant_id = pg_temp.t('1')), 0, 'aucun rappel plus de 7 jours avant la fin des 6 mois');
select is((select reminder from public.mm_renewals_due('2027-06-23 11:00:00+00', 100)
            where tenant_id = pg_temp.t('1')), 'd7', 'premier rappel 7 jours avant la fin des 6 mois');
select is(pg_temp.garder('1', 15, '2027-01-09 10:00:00+00')->>'outcome', 'nothing_to_wait',
  'deja paye : plus rien a attendre');

-- ===========================================================================
-- Jamais coupe
-- ===========================================================================
select is(pg_temp.garder('2', 15, '2026-12-30 10:00:00+00')->>'period_start',
  '2027-01-03T09:00:00+00:00', 'encore ouvert : la periode partira de la fin d essai d origine');
select is(pg_temp.garder('2', 30, '2027-01-10 10:00:00+00')->>'period_start',
  '2027-01-03T09:00:00+00:00', 'seconde prolongation : meme debut');
select is(pg_temp.garder('2', 7, '2027-01-11 10:00:00+00')->>'until',
  '2027-02-09T23:59:00+00:00', 'une prolongation ne raccourcit jamais');
select is((select count(*) filter (where closed_at is null) || '/' || count(*)
             from public.subscription_payment_waits where tenant_id = pg_temp.t('2')),
  '1/3', 'une seule attente ouverte, les autres gardees');
select is(pg_temp.payer('2', 'starter', 'CHEQUE-0002', 1, '2027-01-20 10:00:00+00')->>'period_end',
  '2027-02-03T09:00:00+00:00', 'jamais coupe : fin d essai d origine + 1 mois');

-- Coupure entre deux prolongations : la seconde reouverture compte.
select is(pg_temp.garder('9', 7, '2027-01-01 10:00:00+00')->>'period_start',
  '2027-01-03T09:00:00+00:00', 'premiere prolongation, jamais coupe');
update public.tenants set subscription_status = 'frozen', is_active = false,
       freeze_reason = 'trial_expired' where slug = 'att-recoupe';
select is(public.subscription_period_start(t, 'starter', NULL, '2027-01-11 10:00:00+00'),
  '2027-01-11 10:00:00+00'::timestamptz, 'coupe puis paye : la periode part du paiement')
  from public.tenants t where slug = 'att-recoupe';
select is(pg_temp.garder('9', 7, '2027-01-12 10:00:00+00')->>'period_start',
  '2027-01-12T10:00:00+00:00', 'coupe puis rouvert : la periode part de la reouverture');
-- Date d'essai changee autrement : l'attente ne vaut plus.
update public.tenants set trial_ends_at = '2027-02-20 10:00:00+00' where slug = 'att-recoupe';
select is(public.subscription_period_start(t, 'starter', NULL, '2027-01-13 10:00:00+00'),
  '2027-02-20 10:00:00+00'::timestamptz, 'essai modifie hors attente : ses jours sont conserves')
  from public.tenants t where slug = 'att-recoupe';

-- ===========================================================================
-- Orange Money : meme regle
-- ===========================================================================
select is(pg_temp.garder('3', 15, '2026-12-30 10:00:00+00')->>'outcome', 'kept_open', 'Orange : rouvert');
insert into public.subscription_mm_payments (id, tenant_id, operator, transaction_ref, plan,
  billing_interval, amount, currency, payer_msisdn)
values ('dddd0000-0000-0000-0000-0000000000b1', pg_temp.t('3'), 'orange_money', 'MP2701.0001', 'pro',
  'monthly', 79000, 'XOF', '22670000000');
select is(public.mm_apply_payment('dddd0000-0000-0000-0000-0000000000b1', 79000, true,
                                  '2027-01-08 15:00:00+00') - 'tenant_id' - 'unfrozen',
  '{"outcome": "applied", "period_start": "2026-12-30T10:00:00+00:00", "period_end": "2027-01-30T10:00:00+00:00"}'::jsonb,
  'Orange Money : la periode part de la reouverture');
select is((select closed_by_payment from public.subscription_payment_waits where tenant_id = pg_temp.t('3')),
  'dddd0000-0000-0000-0000-0000000000b1'::uuid, 'Orange Money : attente close');

-- ===========================================================================
-- Renouvellement
-- ===========================================================================
select is(pg_temp.payer('4', 'pro', 'RECU-RET-01', 1, '2026-12-01 09:00:00+00')->>'period_end',
  '2027-01-01T09:00:00+00:00', 'premier mois');
select is(public.subscription_period_start(t, 'pro', NULL, '2026-12-20 10:00:00+00'),
  '2027-01-01 09:00:00+00'::timestamptz, 'en cours, meme formule : a la suite')
  from public.tenants t where slug = 'att-retard';
select is(public.subscription_period_start(t, 'business', NULL, '2026-12-20 10:00:00+00'),
  '2026-12-20 10:00:00+00'::timestamptz, 'en cours, autre formule : maintenant')
  from public.tenants t where slug = 'att-retard';
select is(public.subscription_period_start(t, 'business', NULL, '2027-01-03 10:00:00+00'),
  '2027-01-01 09:00:00+00'::timestamptz, 'fini mais jamais coupe : du jour de fin, toute formule')
  from public.tenants t where slug = 'att-retard';
select is(pg_temp.payer('4', 'pro', 'RECU-RET-02', 1, '2027-01-03 10:00:00+00')->>'period_end',
  '2027-02-01T09:00:00+00:00', 'renouvele 2 jours en retard : aucun jour offert');
select is(public.mm_freeze_overdue('2027-02-05 09:00:00+00', interval '3 days', interval '72 hours', 100) > 0,
  true, 'non renouvele : gele');
select is(pg_temp.payer('4', 'pro', 'RECU-RET-03', 1, '2027-02-10 10:00:00+00')->>'period_start',
  '2027-02-10T10:00:00+00:00', 'coupe puis paye : du jour du paiement');
select is(public.subscription_period_start(t, 'starter', NULL, '2027-01-03 10:00:00+00'),
  '2027-01-03 10:00:00+00'::timestamptz, 'ancienne date sans paiement enregistre : maintenant')
  from public.tenants t where slug = 'att-ancien';

-- ===========================================================================
-- Refus : rien n'est ecrit
-- ===========================================================================
select is(pg_temp.garder(n, 15, '2026-12-30 10:00:00+00')->>'outcome', attendu, 'refus : ' || attendu)
  from (values ('5', 'tenant_suspended'), ('6', 'stripe_still_active'), ('7', 'nothing_to_wait'),
               ('8', 'nothing_to_wait')) v(n, attendu);
select is((select count(*)::int from public.subscription_payment_waits
            where tenant_id in (pg_temp.t('5'), pg_temp.t('6'), pg_temp.t('7'), pg_temp.t('8')))
        + (select count(*)::int from public.platform_audit_log where action = 'keep_open_tenant'
              and tenant_id in (pg_temp.t('5'), pg_temp.t('6'), pg_temp.t('7'), pg_temp.t('8'))),
  0, 'refus : ni attente ni journal');
select throws_ok($q$ select pg_temp.garder('2', 90, now()) $q$, '22023', null, 'duree hors liste : refusee');

-- ===========================================================================
-- Attente plus longue que la duree payee : jamais coupe juste apres avoir paye
-- ===========================================================================
insert into public.tenants (id, slug, name, is_active, currency, subscription_status,
                            subscription_plan, trial_ends_at, freeze_reason,
                            subscription_current_period_end)
values
  ('dddd0000-0000-0000-0000-00000000000b', 'att-longue', 'Hotel Longue', true, 'XOF', 'trial',
   'starter', '2027-01-03 09:00:00+00', null, null),
  ('dddd0000-0000-0000-0000-00000000000c', 'att-longue-om', 'Hotel Longue OM', true, 'XOF', 'trial',
   'starter', '2027-01-03 09:00:00+00', null, null),
  ('dddd0000-0000-0000-0000-00000000000d', 'att-rembourse', 'Hotel Rembourse', false, 'XOF', 'frozen',
   'starter', null, 'refund', '2027-03-01 09:00:00+00');
select is(pg_temp.garder(n, 30, '2027-01-01 10:00:00+00')->>'outcome', 'kept_open', 'longue attente ' || n)
  from (values ('b'), ('c')) v(n);
select is(pg_temp.garder(n, 30, '2027-01-30 10:00:00+00')->>'period_start',
  '2027-01-03T09:00:00+00:00', 'longue attente prolongee ' || n) from (values ('b'), ('c')) v(n);
select is(public.subscription_period_start(t, 'starter', 3, '2027-02-20 10:00:00+00'),
  '2027-01-03 09:00:00+00'::timestamptz, '3 mois payes : les jours d attente sont comptes')
  from public.tenants t where slug = 'att-longue';
select is(pg_temp.payer('b', 'starter', 'LONGUE-0001', 1, '2027-02-20 10:00:00+00') - 'tenant_id' - 'unfrozen' - 'payment_id',
  '{"outcome": "applied", "period_start": "2027-02-20T10:00:00+00:00", "period_end": "2027-03-20T10:00:00+00:00"}'::jsonb,
  '1 mois paye apres 48 jours : part du paiement');
insert into public.subscription_mm_sms (id, device_id, operator, sender, transaction_ref, amount,
  payer_msisdn, received_at, body_redacted, balance_check)
values ('dddd0000-0000-0000-0000-0000000000c2', 'tel', 'orange_money', 'OrangeMoney', 'MP2702.0002',
  39000, '22670000000', '2027-02-20 10:00:00+00', 'x', 'ok');
insert into public.subscription_mm_payments (id, tenant_id, operator, transaction_ref, plan,
  billing_interval, amount, currency, payer_msisdn, sms_id)
values ('dddd0000-0000-0000-0000-0000000000b2', pg_temp.t('c'), 'orange_money', 'MP2702.0002', 'starter',
  'monthly', 39000, 'XOF', '22670000000', 'dddd0000-0000-0000-0000-0000000000c2');
select is(public.mm_apply_payment('dddd0000-0000-0000-0000-0000000000b2', 39000, false,
  '2027-02-20 10:00:00+00')->>'period_end', '2027-03-20T10:00:00+00:00',
  'Orange Money automatique : applique, part du paiement');
select public.mm_freeze_overdue('2027-02-20 11:00:00+00', interval '3 days', interval '72 hours', 100);
select is((select count(*)::int from public.tenants where slug in ('att-longue', 'att-longue-om')
            and subscription_status = 'active' and is_active), 2, 'personne n est coupe apres avoir paye');
select is(pg_temp.payer('d', 'starter', 'REMB-0001', 1, '2027-01-10 10:00:00+00')->>'period_start',
  '2027-01-10T10:00:00+00:00', 'rembourse et coupe, puis paye : aucun jour offert');

-- ===========================================================================
-- Renouvellement garde ouvert en attendant le paiement
-- ===========================================================================
insert into public.tenants (id, slug, name, is_active, currency, subscription_status,
                            subscription_plan, trial_ends_at, freeze_reason,
                            subscription_current_period_end)
select ('dddd0000-0000-0000-0000-0000000000' || n)::uuid, slug, slug, actif, 'XOF', statut, 'pro',
       '2027-01-01 09:00:00+00', cause, fin::timestamptz
  from (values ('10', 'ren-ouvert', true, 'trial', null, null), ('11', 'ren-gele', true, 'trial', null, null),
               ('12', 'ren-temoin', true, 'trial', null, null), ('13', 'ren-long', true, 'trial', null, null),
               ('14', 'ren-sans-cause', false, 'frozen', null, '2027-02-01 09:00:00+00')) v(n, slug, actif, statut, cause, fin);
create function pg_temp.garder_ren(n text, p_days int, p_now timestamptz) returns jsonb language sql as $$
  select public.keep_subscription_open(('dddd0000-0000-0000-0000-0000000000' || n)::uuid, p_days,
           'bank_transfer', null, 'dddd0000-0000-0000-0000-0000000000a1', null, null, null, p_now);
$$;
create function pg_temp.payer_ren(n text, p_plan text, p_ref text, p_months int, p_now timestamptz)
returns text language sql as $$
  select r->>'period_start' || ' > ' || (r->>'period_end')
    from public.manual_activate_subscription(('dddd0000-0000-0000-0000-0000000000' || n)::uuid, p_plan,
           p_months, 90000, 'XOF', 'bank_transfer', p_ref, null,
           'dddd0000-0000-0000-0000-0000000000a1', null, null, null, p_now) r;
$$;
create function pg_temp.etat(p_slug text) returns text language sql as $$
  select subscription_status || '/' || is_active || '/' || subscription_plan || '/' || coalesce(freeze_reason, '-')
    from public.tenants where slug = p_slug;
$$;
create function pg_temp.gel(p_now timestamptz) returns void language sql as $$
  select public.mm_freeze_overdue(p_now, interval '3 days', interval '72 hours', 100);
$$;
-- Quatre restaurants ont paye Pro du 01/01 au 01/02.
select is(pg_temp.payer_ren(n, 'pro', 'REN-' || n || '-01', 1, '2026-12-30 10:00:00+00'),
  '2027-01-01T09:00:00+00:00 > 2027-02-01T09:00:00+00:00', 'renouvellement : premier mois ' || n)
  from (values ('10'), ('11'), ('12'), ('13')) v(n);
select is(pg_temp.garder_ren('10', 30, '2027-01-20 10:00:00+00')->>'outcome', 'nothing_to_wait',
  'plus de 7 jours avant la fin : rien a attendre');
select is(pg_temp.garder_ren('10', 15, '2027-01-28 10:00:00+00') - 'outcome',
  '{"until": "2027-02-12T23:59:00+00:00", "period_start": "2027-02-01T09:00:00+00:00"}'::jsonb,
  'periode qui finit : attente notee, la suite partira de la fin');
select is(pg_temp.garder_ren('13', 7, '2027-02-02 10:00:00+00')->>'period_start',
  '2027-02-01T09:00:00+00:00', 'periode qui vient de finir : meme debut');
select is(pg_temp.etat('ren-ouvert'), 'active/true/pro/-', 'formule payee gardee, jamais un essai');
select is((select subscription_current_period_end from public.tenants where slug = 'ren-ouvert'),
  '2027-02-01 09:00:00+00'::timestamptz, 'date payee inchangee');
select is(public.subscription_period_start(t, 'business', 1, '2027-01-29 10:00:00+00'),
  '2027-01-29 10:00:00+00'::timestamptz, 'attente ouverte, periode en cours, autre formule : maintenant')
  from public.tenants t where slug = 'ren-ouvert';
select pg_temp.gel('2027-02-05 02:00:00+00');
select is(pg_temp.etat('ren-ouvert'), 'active/true/pro/-', 'le gel de la nuit respecte l attente');
select is(pg_temp.etat('ren-temoin'), 'frozen/false/pro/mobile_money_unpaid', 'sans attente : gele (temoin)');
select is(pg_temp.garder_ren('10', 7, '2027-02-04 10:00:00+00')->>'until', '2027-02-12T23:59:00+00:00',
  'renouvellement : une prolongation ne raccourcit jamais');
select is(pg_temp.garder_ren('10', 15, '2027-02-10 10:00:00+00')->>'period_start',
  '2027-02-01T09:00:00+00:00', 'renouvellement : seconde prolongation, meme debut');
select is(pg_temp.payer_ren('10', 'pro', 'REN-10-02', 1, '2027-02-20 10:00:00+00'),
  '2027-02-01T09:00:00+00:00 > 2027-03-01T09:00:00+00:00', 'paye pendant l attente : a la suite');
select is((select count(*)::int from public.subscription_payment_waits w join public.tenants t on t.id = w.tenant_id
            where t.slug = 'ren-ouvert' and w.closed_at is null), 0, 'attente close par le paiement');
select pg_temp.gel('2027-03-05 02:00:00+00');
select is(pg_temp.etat('ren-ouvert'), 'frozen/false/pro/mobile_money_unpaid',
  'l attente d une periode ne protege pas la suivante');

-- Attente finie sans paiement : gele, puis rouvert.
select is(pg_temp.etat('ren-long'), 'frozen/false/pro/mobile_money_unpaid', 'attente finie sans paiement : gele');
select is(pg_temp.garder_ren('12', 15, '2027-02-10 10:00:00+00') - 'outcome',
  '{"until": "2027-02-25T23:59:00+00:00", "period_start": "2027-02-10T10:00:00+00:00"}'::jsonb,
  'gele puis rouvert : la periode partira de la reouverture');
select is(pg_temp.etat('ren-temoin'), 'active/true/pro/-', 'rouvert avec sa formule, sans passer par un essai');
select pg_temp.gel('2027-02-24 02:00:00+00');
select is(pg_temp.etat('ren-temoin'), 'active/true/pro/-', 'rouvert : tient jusqu a la date choisie');
select is(public.subscription_period_start(t, 'pro', 1, '2027-02-26 09:00:00+00'),
  '2027-02-10 10:00:00+00'::timestamptz, 'date passee, pas encore gele : toujours de la reouverture')
  from public.tenants t where slug = 'ren-temoin';
select pg_temp.gel('2027-02-26 02:00:00+00');
select is(pg_temp.etat('ren-temoin'), 'frozen/false/pro/mobile_money_unpaid', 'date passee : gele de nouveau');
select is(pg_temp.payer_ren('12', 'pro', 'REN-12-02', 1, '2027-02-27 10:00:00+00'),
  '2027-02-27T10:00:00+00:00 > 2027-03-27T10:00:00+00:00', 'gele puis paye : du jour du paiement');

-- Orange Money pendant une attente de renouvellement.
select is(pg_temp.garder_ren('11', 30, '2027-02-10 10:00:00+00')->>'outcome', 'kept_open', 'gele : rouvert 30 jours');
insert into public.subscription_mm_payments (id, tenant_id, operator, transaction_ref, plan,
  billing_interval, amount, currency, payer_msisdn)
values ('dddd0000-0000-0000-0000-0000000000b3', 'dddd0000-0000-0000-0000-000000000011', 'orange_money',
  'MP2702.0003', 'pro', 'monthly', 79000, 'XOF', '22670000000');
select is(public.mm_apply_payment('dddd0000-0000-0000-0000-0000000000b3', 79000, true,
  '2027-02-20 10:00:00+00')->>'period_start', '2027-02-10T10:00:00+00:00', 'Orange Money : de la reouverture');
-- La journee promise tient jusqu'au bout, et payer ne ferme jamais plus tot.
insert into public.tenants (id, slug, name, is_active, currency, subscription_status,
                            subscription_plan, trial_ends_at, subscription_current_period_end)
values
  ('dddd0000-0000-0000-0000-000000000015', 'ren-promis', 'P', true, 'XOF', 'trial', 'pro', '2027-01-01 09:00:00+00', null),
  ('dddd0000-0000-0000-0000-000000000016', 'ren-sans-paiement', 'S', true, 'XOF', 'active', 'pro', null, '2027-02-01 09:00:00+00');
select pg_temp.payer_ren('15', 'pro', 'REN-15-01', 1, '2026-12-30 10:00:00+00');
select pg_temp.garder_ren(n, 30, '2027-02-17 19:30:00+00') from (values ('16')) v(n);
select pg_temp.garder_ren('15', 15, '2027-02-03 10:00:00+00');
select pg_temp.garder_ren('15', 30, '2027-02-17 19:30:00+00');
select is(pg_temp.payer_ren('15', 'pro', 'REN-15-02', 1, '2027-02-27 10:00:00+00'),
  '2027-02-01T09:00:00+00:00 > 2027-03-01T09:00:00+00:00', 'paye un mois : l argent suit la regle');
select pg_temp.gel('2027-03-19 23:00:00+00');
select is(pg_temp.etat('ren-promis') || ' ' || pg_temp.etat('ren-sans-paiement'),
  'active/true/pro/- active/true/pro/-', 'ouverts toute la journee promise, paye ou non');
select pg_temp.gel('2027-03-20 02:00:00+00');
select is(pg_temp.etat('ren-promis') || ' ' || pg_temp.etat('ren-sans-paiement'),
  'frozen/false/pro/mobile_money_unpaid frozen/false/pro/mobile_money_unpaid',
  'geles la nuit suivante, meme sans paiement enregistre');
select ok(not has_function_privilege('authenticated',
  'public.subscription_wait_holds(public.tenants, timestamptz)', 'EXECUTE'), 'authenticated : pas subscription_wait_holds');
select is(pg_temp.garder_ren('14', 15, '2027-02-10 10:00:00+00')->>'outcome', 'nothing_to_wait',
  'gel sans cause connue : jamais leve');

-- Essai rouvert a 19:30 : la derniere journee est entiere, et l'attente vaut
-- toujours (sa fin et celle de l'essai sont la meme valeur).
insert into public.tenants (id, slug, name, is_active, currency, subscription_status,
                            subscription_plan, trial_ends_at, freeze_reason)
values ('dddd0000-0000-0000-0000-000000000017', 'soir', 'Hotel du Soir', false, 'XOF', 'frozen',
  'starter', '2026-12-28 09:00:00+00', 'trial_expired');
select is(pg_temp.garder_ren('17', 15, '2026-12-30 19:30:00+00')->>'until', '2027-01-14T23:59:00+00:00',
  'rouvert a 19:30 : ouvert jusqu a la fin de la journee annoncee');
select is((select count(*)::int from public.tenants t join public.subscription_payment_waits w
             on w.tenant_id = t.id and w.closed_at is null and w.until = t.trial_ends_at
            where t.slug = 'soir'), 1, 'attente et essai finissent au meme instant');
select is(public.subscription_period_start(t, 'starter', 1, '2027-01-14 21:00:00+00'),
  '2026-12-30 19:30:00+00'::timestamptz, 'dernier soir, encore ouvert : la periode part de la reouverture')
  from public.tenants t where slug = 'soir';

-- ===========================================================================
-- Versements
-- ===========================================================================
select is(pg_temp.verser('9', 50000, 'VERS-0001')->>'outcome', 'recorded', 'premier versement');
select is(pg_temp.verser('9', 50000, 'VERS-0001')->>'outcome', 'already_recorded', 'rejeu : rien de plus');
select is(pg_temp.verser('2', 50000, 'VERS-0001')->>'outcome', 'ref_used', 'reference d un autre : refusee');
select is(pg_temp.verser('9', 1000, 'CHEQUE-0001')->>'outcome', 'ref_used',
  'reference deja enregistree comme paiement : refusee');
select is(pg_temp.verser('9', 40000, 'VERS-0002')->>'outcome', 'recorded', 'second versement');
select is(pg_temp.payer('9', 'starter', 'SOLDE-0001', 6, '2027-01-14 10:00:00+00',
  (select array_agg(id) from public.subscription_instalments where reference = 'VERS-0001'))->>'outcome',
  'instalments_mismatch', 'somme insuffisante : refus');
select is(pg_temp.payer('9', 'starter', 'VERS-0001', 6, '2027-01-14 10:00:00+00')->>'outcome',
  'ref_used', 'reference d un versement non compte : refusee');
select is(pg_temp.payer('9', 'starter', 'SOLDE-0001', 6, '2027-01-14 10:00:00+00',
  (select array_agg(id) || null::uuid from public.subscription_instalments))->>'outcome',
  'instalments_mismatch', 'versement inconnu : refus');
select is(pg_temp.payer('9', 'starter', 'SOLDE-0001', 6, '2027-01-14 10:00:00+00',
  (select array_agg(id) from public.subscription_instalments))->>'outcome',
  'applied', 'total atteint : periode enregistree une fois');
select is((select count(*)::int from public.subscription_instalments i
             join public.subscription_mm_payments p on p.id = i.payment_id
            where p.transaction_ref = 'SOLDE-0001'), 2, 'les deux versements y sont rattaches');
select is(pg_temp.payer('9', 'starter', 'SOLDE-0002', 6, '2027-01-15 10:00:00+00',
  (select array_agg(id) from public.subscription_instalments))->>'outcome',
  'instalments_mismatch', 'un versement ne paie jamais deux periodes');

select is(pg_temp.payer('9', 'starter', 'SOLDE-0001', 6, '2027-01-14 10:00:00+00',
  (select array_agg(id) from public.subscription_instalments))->>'outcome',
  'already_applied', 'rejeu avec les memes versements : rien de plus');
select is(pg_temp.verser('9', 10000, 'VERS-0003')->>'outcome', 'recorded', 'versement suivant');
select is(pg_temp.payer('9', 'starter', 'SOLDE-0001', 6, '2027-01-14 10:00:00+00',
  (select array_agg(id) from public.subscription_instalments where reference = 'VERS-0003'))->>'outcome',
  'instalments_mismatch', 'rejeu avec un versement libre : jamais un faux deja enregistre');

-- ===========================================================================
-- Anonymisation : les notes partent, les montants restent
-- ===========================================================================
update public.subscription_mm_payments set note = 'Mme X, 70 00 00 00' where transaction_ref = 'CHEQUE-0002';
update public.subscription_instalments set note = 'Mme X' where reference = 'VERS-0001';
update public.tenants set deleted_at = '2026-01-01', is_active = false
 where slug in ('att-ouvert', 'att-recoupe');
select public.anonymize_closed_tenants('2026-06-01');
select is((select count(*)::int from (
    select note from public.subscription_payment_waits where tenant_id in (pg_temp.t('2'), pg_temp.t('9'))
    union all select note from public.subscription_instalments
    union all select note from public.subscription_mm_payments where tenant_id = pg_temp.t('2')) n
  where note is not null), 0, 'notes effacees');
select is((select sum(amount)::int from public.subscription_instalments), 100000, 'montants gardes');
select is((select count(*)::int from public.subscription_payment_waits
            where tenant_id = pg_temp.t('1') and note is not null), 1,
  'restaurant ouvert : note gardee (temoin)');

select * from finish();
rollback;
