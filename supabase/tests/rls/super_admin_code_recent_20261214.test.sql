-- Super administrateur : les ecritures exigent un code TOTP de 15 minutes au
-- plus (migration 20261214200000, residu du lot L2-M1 de l'audit du 13/12).
--
-- Temoins NEGATIFS (super administrateur aal2 dont le code date de 1000 s) :
-- chaque ecriture refuse en 42501. Temoins POSITIFS (code de 60 s) : la garde
-- laisse passer. Les lectures gardent aal2 seul, et un membre ordinaire n'est
-- pas touche. Sans la migration, les temoins negatifs echouent.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(51);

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

-- ============================================================================
-- Politiques RLS d'ecriture de plateforme : code de 14 min admis, 16 min refuse.
-- Les ecritures tournent en role authenticated ; les etats sont relus en role
-- postgres (sans RLS), car un UPDATE ou un DELETE filtre par la RLS ne leve rien.
-- ============================================================================
insert into public.beta_feedback (id, prenom, type_commerce, type_retour, titre, description, importance, recontact)
values ('5ac00000-0000-4000-8000-0000000000f1', 'Awa', 'restaurant', 'fonctionnalite', 'Titre', 'Description du retour.', 'bonus', false);
-- platform_settings n'accepte que la cle support_contact.
delete from public.platform_settings;

-- platform_settings, 16 min : tout refuse.
select pg_temp.jeton('5ac00000-0000-4000-8000-000000000001', 'aal2', pg_temp.totp(960));
set local role authenticated;
select throws_ok($$insert into public.platform_settings (key, value) values ('support_contact', '{"v": 16}')$$,
  '42501', null, 'platform_settings INSERT : code de 16 min refuse');
reset role;
insert into public.platform_settings (key, value) values ('support_contact', '{"v": 0}')
  on conflict (key) do update set value = excluded.value;
set local role authenticated;
update public.platform_settings set value = '{"v": 16}' where key = 'support_contact';
delete from public.platform_settings where key = 'support_contact';
reset role;
select is((select value ->> 'v' from public.platform_settings where key = 'support_contact'), '0',
  'platform_settings UPDATE et DELETE : code de 16 min sans effet');

-- platform_settings, 14 min : tout admis.
select pg_temp.jeton('5ac00000-0000-4000-8000-000000000001', 'aal2', pg_temp.totp(840));
set local role authenticated;
update public.platform_settings set value = '{"v": 14}' where key = 'support_contact';
reset role;
select is((select value ->> 'v' from public.platform_settings where key = 'support_contact'), '14',
  'platform_settings UPDATE : code de 14 min admis');
set local role authenticated;
delete from public.platform_settings where key = 'support_contact';
reset role;
select is((select count(*)::int from public.platform_settings where key = 'support_contact'), 0,
  'platform_settings DELETE : code de 14 min admis');
set local role authenticated;
select lives_ok($$insert into public.platform_settings (key, value) values ('support_contact', '{"v": 14}')$$,
  'platform_settings INSERT : code de 14 min admis');
reset role;

-- beta_feedback, 16 min : refuse.
select pg_temp.jeton('5ac00000-0000-4000-8000-000000000001', 'aal2', pg_temp.totp(960));
set local role authenticated;
update public.beta_feedback set statut = 'traite' where id = '5ac00000-0000-4000-8000-0000000000f1';
delete from public.beta_feedback where id = '5ac00000-0000-4000-8000-0000000000f1';
reset role;
select isnt((select statut from public.beta_feedback where id = '5ac00000-0000-4000-8000-0000000000f1'), 'traite',
  'beta_feedback UPDATE : code de 16 min sans effet');
select is((select count(*)::int from public.beta_feedback where id = '5ac00000-0000-4000-8000-0000000000f1'), 1,
  'beta_feedback DELETE : code de 16 min sans effet');

-- beta_feedback, 14 min : admis.
select pg_temp.jeton('5ac00000-0000-4000-8000-000000000001', 'aal2', pg_temp.totp(840));
set local role authenticated;
update public.beta_feedback set statut = 'traite' where id = '5ac00000-0000-4000-8000-0000000000f1';
reset role;
select is((select statut from public.beta_feedback where id = '5ac00000-0000-4000-8000-0000000000f1'), 'traite',
  'beta_feedback UPDATE : code de 14 min admis');
set local role authenticated;
delete from public.beta_feedback where id = '5ac00000-0000-4000-8000-0000000000f1';
reset role;
select is((select count(*)::int from public.beta_feedback where id = '5ac00000-0000-4000-8000-0000000000f1'), 0,
  'beta_feedback DELETE : code de 14 min admis');

-- admin_users, "Block super_admin escalation" (WITH CHECK) : le super
-- administrateur reecrit sa propre ligne (seule ecriture que les politiques
-- permissives lui ouvrent) ; la ligne porte is_super_admin = true.
select pg_temp.jeton('5ac00000-0000-4000-8000-000000000001', 'aal2', pg_temp.totp(960));
set local role authenticated;
select throws_ok($$update public.admin_users set full_name = 'Super' where user_id = '5ac00000-0000-4000-8000-000000000001'$$,
  '42501', null, 'admin_users (ligne super admin) : code de 16 min refuse');
reset role;
select pg_temp.jeton('5ac00000-0000-4000-8000-000000000001', 'aal2', pg_temp.totp(840));
set local role authenticated;
select lives_ok($$update public.admin_users set full_name = 'Super' where user_id = '5ac00000-0000-4000-8000-000000000001'$$,
  'admin_users (ligne super admin) : code de 14 min admis');
reset role;

-- admin_users, "Block super_admin escalation" (USING, joue en lecture) : la
-- ligne d'un AUTRE super administrateur n'est visible qu'avec un code recent.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values ('5ac00000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sacr-super2@test.local', 'x', now(), now());
set local "request.jwt.claims" = '{"role":"service_role"}';
insert into public.admin_users (id, tenant_id, user_id, email, postes, is_active, is_super_admin)
values ('5ac00000-0000-4000-8000-0000000000a3', '5ac00000-0000-4000-8000-00000000000a', '5ac00000-0000-4000-8000-000000000003', 'sacr-super2@test.local', '{manager}', true, true);
select pg_temp.jeton('5ac00000-0000-4000-8000-000000000001', 'aal2', pg_temp.totp(960));
set local role authenticated;
select is((select count(*)::int from public.admin_users where id = '5ac00000-0000-4000-8000-0000000000a3'), 0,
  'admin_users : autre super admin invisible avec un code de 16 min');
reset role;
select pg_temp.jeton('5ac00000-0000-4000-8000-000000000001', 'aal2', pg_temp.totp(840));
set local role authenticated;
select is((select count(*)::int from public.admin_users where id = '5ac00000-0000-4000-8000-0000000000a3'), 1,
  'admin_users : autre super admin visible avec un code de 14 min');
reset role;

-- "Platform-removed admin rows are frozen" : aucune politique permissive
-- n'ouvre a un super administrateur l'ecriture de la ligne d'un autre, donc
-- pas de chemin observable ; on verifie l'expression stockee.
select ok((select qual || with_check from pg_policies where tablename = 'admin_users'
            and policyname = 'Platform-removed admin rows are frozen for tenants')
          ~ 'super_admin_code_recent' and
          (select qual || with_check from pg_policies where tablename = 'admin_users'
            and policyname = 'Platform-removed admin rows are frozen for tenants')
          !~ 'is_super_admin\(\)',
  'admin_users gel : expression sur super_admin_code_recent');

-- Les 7 politiques gardent nom, commande, mode et roles.
select is((select count(*)::int from pg_policies where schemaname = 'public'
            and (coalesce(qual, '') || coalesce(with_check, '')) ~ 'super_admin_code_recent'
            and cmd <> 'SELECT'), 7, '7 politiques d ecriture sur la fenetre de 15 min');
select is((select count(*)::int from pg_policies where schemaname = 'public' and cmd <> 'SELECT'
            and (coalesce(qual, '') || coalesce(with_check, '')) ~ 'is_super_admin\(\)'), 0,
  'plus aucune politique d ecriture sur is_super_admin() seul');

select * from finish();
rollback;
