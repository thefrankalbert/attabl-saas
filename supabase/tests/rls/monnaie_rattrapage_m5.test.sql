-- Rattrapage de la migration 20261213090000 (section B.4), joue sur des
-- donnees creees AVANT lui, comme en production : des notes `partial` laissees
-- par l'ancienne regle (un remboursement rouvrait une note soldee).
--
-- Regle : une note repasse `paid` seulement si son dernier passage a un net
-- cumule >= du vient APRES son dernier passage a un net cumule <= 0 (ordre
-- created_at, id). Une note remboursee en totalite puis reencaissee en partie
-- doit encore de l'argent : elle reste `partial`.
--
-- Cas des controles du 2026-12-12 (rapports controle-pr617-*) :
--   A  +8 500, -8 500, +3 000     reste partial (5 500 dus)
--   B  +8 500, -1 000             paid, moyen pose, table liberee
--   C  +5 000, -1 000             reste partial (jamais soldee)
--   D  +5 000, +3 500, -1 000     paid
--   E  +8 500, -1 000, +500       paid
--   F  +5 000                     reste partial (aucun remboursement)
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(15);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values ('b1000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'proprio-rattrapage@test.local', 'x', now(), now());

insert into public.tenants (id, slug, name, is_active, subscription_plan, subscription_status, currency)
values ('b2000000-0000-4000-8000-00000000000a', 'rattrapage-m5', 'RATTRAPAGE M5', true, 'pro', 'active', 'XOF');

insert into public.admin_users (id, tenant_id, user_id, email, postes, is_active)
values ('b3000000-0000-4000-8000-000000000001', 'b2000000-0000-4000-8000-00000000000a',
        'b1000000-0000-4000-8000-000000000001', 'proprio-rattrapage@test.local', array['owner'], true);

insert into public.table_sessions (id, tenant_id, table_number, status)
values ('b5000000-0000-4000-8000-00000000000a', 'b2000000-0000-4000-8000-00000000000a', 'A1', 'open'),
       ('b5000000-0000-4000-8000-00000000000b', 'b2000000-0000-4000-8000-00000000000a', 'B1', 'open');

-- Notes A a F (suffixes 0a a 0f), 8 500 chacune, servies.
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status,
                           tip_amount, session_id)
select ('b4000000-0000-4000-8000-0000000000' || c)::uuid,
       'b2000000-0000-4000-8000-00000000000a', 'RAT-' || c, 8500, 8500, 'served', 'pending', 0,
       case c when '0a' then 'b5000000-0000-4000-8000-00000000000a'::uuid
              when '0b' then 'b5000000-0000-4000-8000-00000000000b'::uuid end
  from unnest(array['0a', '0b', '0c', '0d', '0e', '0f']) c;

-- Registre ecrit par l'ancienne regle (horodatages distincts : l'ordre compte).
insert into public.payments (tenant_id, order_id, amount, method, status, created_at, currency)
select 'b2000000-0000-4000-8000-00000000000a', ('b4000000-0000-4000-8000-0000000000' || v.c)::uuid,
       v.montant, v.moyen, v.statut, timestamptz '2026-12-01 12:00' + v.rang * interval '1 minute', 'XOF'
  from (values
    ('0a', 1, 8500, 'cash', 'completed'), ('0a', 2, 8500, 'cash', 'refunded'), ('0a', 3, 3000, 'card', 'completed'),
    ('0b', 1, 8500, 'cash', 'completed'), ('0b', 2, 1000, 'cash', 'refunded'),
    ('0c', 1, 5000, 'cash', 'completed'), ('0c', 2, 1000, 'cash', 'refunded'),
    ('0d', 1, 5000, 'cash', 'completed'), ('0d', 2, 3500, 'card', 'completed'), ('0d', 3, 1000, 'cash', 'refunded'),
    ('0e', 1, 8500, 'cash', 'completed'), ('0e', 2, 1000, 'cash', 'refunded'), ('0e', 3, 500, 'cash', 'completed'),
    ('0f', 1, 5000, 'cash', 'completed')
  ) as v(c, rang, montant, moyen, statut);

-- Etat laisse par l'ancienne regle : toutes `partial`, aucun moyen pose.
update public.orders set payment_status = 'partial', payment_method = null
 where tenant_id = 'b2000000-0000-4000-8000-00000000000a';

select set_config('request.jwt.claims', '{"temoin":"avant"}', true);

select is(private.rattraper_notes_soldees_remboursees(), 3,
  'le rattrapage retient exactement 3 notes (B, D, E)');
select is(current_setting('request.jwt.claims', true), '{"temoin":"avant"}',
  'le contexte de session est restitue apres le rattrapage');

select is((select payment_status from public.orders where id = 'b4000000-0000-4000-8000-00000000000a'), 'partial',
  'A (+8 500, -8 500, +3 000) : 5 500 encore dus, reste partial');
select is((select payment_status from public.orders where id = 'b4000000-0000-4000-8000-00000000000b'), 'paid',
  'B (+8 500, -1 000) : soldee puis remboursee en partie, repasse paid');
select is((select payment_method from public.orders where id = 'b4000000-0000-4000-8000-00000000000b'), 'cash',
  'B : le moyen de reglement est pose, comme recalculer_reglement');
select ok((select paid_at is not null from public.orders where id = 'b4000000-0000-4000-8000-00000000000b'),
  'B : paid_at pose');
select is((select payment_status from public.orders where id = 'b4000000-0000-4000-8000-00000000000c'), 'partial',
  'C (+5 000, -1 000) : jamais soldee, reste partial');
select is((select payment_status from public.orders where id = 'b4000000-0000-4000-8000-00000000000d'), 'paid',
  'D (+5 000, +3 500, -1 000) : soldee en deux moyens puis remboursee, repasse paid');
select is((select payment_method from public.orders where id = 'b4000000-0000-4000-8000-00000000000d'), 'cash',
  'D : moyen au plus fort net (especes 4 000 contre carte 3 500)');
select is((select payment_status from public.orders where id = 'b4000000-0000-4000-8000-00000000000e'), 'paid',
  'E (+8 500, -1 000, +500) : repasse paid');
select is((select payment_status from public.orders where id = 'b4000000-0000-4000-8000-00000000000f'), 'partial',
  'F (+5 000, sans remboursement) : reste partial');

select is((select status from public.table_sessions where id = 'b5000000-0000-4000-8000-00000000000b'), 'closed',
  'la table de B, soldee et servie, est liberee');
select is((select status from public.table_sessions where id = 'b5000000-0000-4000-8000-00000000000a'), 'open',
  'la table de A, qui doit encore 5 500, reste ouverte');

select is(private.rattraper_notes_soldees_remboursees(), 0,
  'rejouer le rattrapage ne change plus rien');

select ok(not has_function_privilege('authenticated', 'private.rattraper_notes_soldees_remboursees()', 'EXECUTE'),
  'un membre connecte ne peut pas lancer le rattrapage');

select * from finish();
rollback;
