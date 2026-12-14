-- Super administrateur : les ecritures exigent un code TOTP de 15 minutes au
-- plus (migration 20261214160000, residu du lot L2-M1 de l'audit du 13/12).
--
-- Temoins NEGATIFS (super administrateur aal2 dont le code date de 1000 s) :
-- chaque ecriture refuse en 42501. Temoins POSITIFS (code de 60 s) : la garde
-- laisse passer. Les lectures gardent aal2 seul, et un membre ordinaire n'est
-- pas touche. Sans la migration, les temoins negatifs echouent.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(35);

-- Code SQLSTATE d'une instruction ('ok' si elle passe). Le bloc d'exception
-- annule ce que l'instruction a ecrit.
create function pg_temp.code_erreur(q text) returns text language plpgsql as $$
begin
  execute q;
  return 'ok';
exception when others then
  return sqlstate;
end $$;

-- Jeton de l'appelant : aal et liste amr fournis.
create function pg_temp.jeton(sub text, aal text, amr jsonb) returns void language sql as $$
  select set_config('request.jwt.claims',
    jsonb_build_object('sub', sub, 'role', 'authenticated', 'aal', aal, 'amr', amr)::text, true);
$$;

-- Preuve `totp` vieille de `age` secondes.
create function pg_temp.totp(age int) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('method', 'totp',
    'timestamp', floor(extract(epoch from now()))::bigint - age));
$$;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values
  ('5ac00000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sacr-super@test.local', 'x', now(), now()),
  ('5ac00000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sacr-proprio@test.local', 'x', now(), now());

insert into public.tenants (id, slug, name, is_active, subscription_plan, subscription_status)
values
  ('5ac00000-0000-4000-8000-00000000000a', 'sacr-plateforme', 'Plateforme', true, 'business', 'active'),
  ('5ac00000-0000-4000-8000-00000000000b', 'sacr-cible', 'Cible', true, 'business', 'active');

set local request.jwt.claim.role = 'service_role';
set local "request.jwt.claims" = '{"role":"service_role"}';
insert into public.admin_users (id, tenant_id, user_id, email, postes, is_active, is_super_admin)
values
  ('5ac00000-0000-4000-8000-0000000000a1', '5ac00000-0000-4000-8000-00000000000a', '5ac00000-0000-4000-8000-000000000001', 'sacr-super@test.local', '{owner}', true, true),
  ('5ac00000-0000-4000-8000-0000000000b1', '5ac00000-0000-4000-8000-00000000000b', '5ac00000-0000-4000-8000-000000000002', 'sacr-proprio@test.local', '{owner}', true, false);
insert into public.orders (id, tenant_id, service_type, order_number, subtotal, total, status, payment_status)
values ('5ac00000-0000-4000-8000-0000000000c1', '5ac00000-0000-4000-8000-00000000000b', 'takeaway', 'SACR-1', 5000, 5000, 'ready', 'pending');
set local request.jwt.claim.role = '';

-- ---------------------------------------------------------------- la fonction
select pg_temp.jeton('5ac00000-0000-4000-8000-000000000001', 'aal2', pg_temp.totp(60));
select is(private.super_admin_code_recent(), true, 'code de 60 s : vrai');
select pg_temp.jeton('5ac00000-0000-4000-8000-000000000001', 'aal2', pg_temp.totp(899));
select is(private.super_admin_code_recent(), true, 'code de 899 s : vrai (borne 900 s, comme le code TypeScript)');
select pg_temp.jeton('5ac00000-0000-4000-8000-000000000001', 'aal2', pg_temp.totp(901));
select is(private.super_admin_code_recent(), false, 'code de 901 s : faux');
select pg_temp.jeton('5ac00000-0000-4000-8000-000000000001', 'aal2', null);
select is(private.super_admin_code_recent(), false, 'amr absent : faux (echec ferme)');
select pg_temp.jeton('5ac00000-0000-4000-8000-000000000001', 'aal2',
  jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', floor(extract(epoch from now()))::bigint)));
select is(private.super_admin_code_recent(), false, 'mot de passe recent sans totp : faux');
select pg_temp.jeton('5ac00000-0000-4000-8000-000000000001', 'aal2', '{"method":"totp"}'::jsonb);
select is(private.super_admin_code_recent(), false, 'amr qui n est pas une liste : faux');
select pg_temp.jeton('5ac00000-0000-4000-8000-000000000001', 'aal2',
  jsonb_build_array(jsonb_build_object('method', 'totp', 'timestamp', floor(extract(epoch from now()))::text)));
select is(private.super_admin_code_recent(), false, 'horodatage en texte : faux');
select pg_temp.jeton('5ac00000-0000-4000-8000-000000000001', 'aal1', pg_temp.totp(60));
select is(private.super_admin_code_recent(), false, 'aal1 meme avec un code recent : faux');
select pg_temp.jeton('5ac00000-0000-4000-8000-000000000002', 'aal2', pg_temp.totp(60));
select is(private.super_admin_code_recent(), false, 'proprietaire ordinaire avec un code recent : faux');
select is(has_function_privilege('anon', 'private.super_admin_code_recent()', 'EXECUTE'), false,
  'anon ne peut pas l appeler');

-- ------------------------------------------- ecritures : code de 1000 s, refus
select pg_temp.jeton('5ac00000-0000-4000-8000-000000000001', 'aal2', pg_temp.totp(1000));
select is(pg_temp.code_erreur($$select public.assert_inventory_edit('5ac00000-0000-4000-8000-00000000000b')$$),
  '42501', 'assert_inventory_edit : code ancien refuse');
select is(pg_temp.code_erreur($$select public.marquer_qr_reimprimes('5ac00000-0000-4000-8000-00000000000b')$$),
  '42501', 'marquer_qr_reimprimes : code ancien refuse');
select is(pg_temp.code_erreur($$select public.validate_qr_order('5ac00000-0000-4000-8000-0000000000c1', '5ac00000-0000-4000-8000-00000000000b')$$),
  '42501', 'validate_qr_order : code ancien refuse');
select is(pg_temp.code_erreur($$select public.reassign_order_table('5ac00000-0000-4000-8000-0000000000c1', '5ac00000-0000-4000-8000-00000000000b', '5')$$),
  '42501', 'reassign_order_table : code ancien refuse');
select is(pg_temp.code_erreur($$select public.record_refund('5ac00000-0000-4000-8000-0000000000c1', '5ac00000-0000-4000-8000-00000000000b', 100, 'cash', null, null, null)$$),
  '42501', 'record_refund : code ancien refuse');
select is(pg_temp.code_erreur($$select public.record_tender('5ac00000-0000-4000-8000-0000000000c1', '5ac00000-0000-4000-8000-00000000000b', 100, 'cash', null, null, false, 0, null, null)$$),
  '42501', 'record_tender : code ancien refuse');
select is(pg_temp.code_erreur($$select public.cancel_comp('5ac00000-0000-4000-8000-0000000000c1', '5ac00000-0000-4000-8000-00000000000b', 'motif de test')$$),
  '42501', 'cancel_comp : code ancien refuse');
select is(pg_temp.code_erreur($$select public.claim_coupon_usage('5ac00000-0000-4000-8000-0000000000d1')$$),
  '42501', 'claim_coupon_usage : code ancien refuse');
select is(pg_temp.code_erreur($$select public.unclaim_coupon_usage('5ac00000-0000-4000-8000-0000000000d1')$$),
  '42501', 'unclaim_coupon_usage : code ancien refuse');
select is(pg_temp.code_erreur($$select public.increment_login_count('5ac00000-0000-4000-8000-0000000000b1')$$),
  '42501', 'increment_login_count : code ancien refuse');

-- --------------------------------------------- ecritures : code de 60 s, passe
select pg_temp.jeton('5ac00000-0000-4000-8000-000000000001', 'aal2', pg_temp.totp(60));
select is(pg_temp.code_erreur($$select public.assert_inventory_edit('5ac00000-0000-4000-8000-00000000000b')$$),
  'ok', 'assert_inventory_edit : code recent accepte');
select is(pg_temp.code_erreur($$select public.marquer_qr_reimprimes('5ac00000-0000-4000-8000-00000000000b')$$),
  'ok', 'marquer_qr_reimprimes : code recent accepte');
select is(pg_temp.code_erreur($$select public.validate_qr_order('5ac00000-0000-4000-8000-0000000000c1', '5ac00000-0000-4000-8000-00000000000b')$$),
  'ok', 'validate_qr_order : code recent accepte');
select is(pg_temp.code_erreur($$select public.reassign_order_table('5ac00000-0000-4000-8000-0000000000c1', '5ac00000-0000-4000-8000-00000000000b', '5')$$),
  '23514', 'reassign_order_table : code recent, la garde passe (refus suivant : commande a emporter)');
select isnt(pg_temp.code_erreur($$select public.record_refund('5ac00000-0000-4000-8000-0000000000c1', '5ac00000-0000-4000-8000-00000000000b', 100, 'cash', null, null, null)$$),
  '42501', 'record_refund : code recent, la garde passe');
select isnt(pg_temp.code_erreur($$select public.record_tender('5ac00000-0000-4000-8000-0000000000c1', '5ac00000-0000-4000-8000-00000000000b', 100, 'cash', null, null, false, 0, null, null)$$),
  '42501', 'record_tender : code recent, la garde passe');
select isnt(pg_temp.code_erreur($$select public.cancel_comp('5ac00000-0000-4000-8000-0000000000c1', '5ac00000-0000-4000-8000-00000000000b', 'motif de test')$$),
  '42501', 'cancel_comp : code recent, la garde passe');
select is(pg_temp.code_erreur($$select public.claim_coupon_usage('5ac00000-0000-4000-8000-0000000000d1')$$),
  'ok', 'claim_coupon_usage : code recent accepte');
select is(pg_temp.code_erreur($$select public.unclaim_coupon_usage('5ac00000-0000-4000-8000-0000000000d1')$$),
  'ok', 'unclaim_coupon_usage : code recent accepte');
select is(pg_temp.code_erreur($$select public.increment_login_count('5ac00000-0000-4000-8000-0000000000b1')$$),
  'ok', 'increment_login_count : code recent accepte');

-- ----------------------------------------- lectures : aal2 seul, inchange
select pg_temp.jeton('5ac00000-0000-4000-8000-000000000001', 'aal2', pg_temp.totp(1000));
select is(pg_temp.code_erreur($$select public.assert_tenant_member('5ac00000-0000-4000-8000-00000000000b')$$),
  'ok', 'lecture assert_tenant_member : aal2 suffit (code ancien)');
select is(pg_temp.code_erreur($$select public.assert_inventory_view('5ac00000-0000-4000-8000-00000000000b')$$),
  'ok', 'lecture assert_inventory_view : aal2 suffit (code ancien)');

-- ------------------------------------- membre ordinaire : rien ne change
select pg_temp.jeton('5ac00000-0000-4000-8000-000000000002', 'aal2', null);
select is(pg_temp.code_erreur($$select public.assert_inventory_edit('5ac00000-0000-4000-8000-00000000000b')$$),
  'ok', 'proprietaire de son restaurant, sans amr : ecriture de stock toujours permise');
select is(pg_temp.code_erreur($$select public.marquer_qr_reimprimes('5ac00000-0000-4000-8000-00000000000b')$$),
  'ok', 'proprietaire de son restaurant, sans amr : QR toujours permis');

-- Temoin du temoin : sans code recent, l'ancienne garde (is_super_admin) dit
-- encore vrai. C'est exactement l'ecart que la migration ferme.
select pg_temp.jeton('5ac00000-0000-4000-8000-000000000001', 'aal2', pg_temp.totp(1000));
select is(public.is_super_admin(), true, 'is_super_admin reste vrai avec un code ancien (l ecart ferme ici)');

select * from finish();
rollback;
