-- Fin de la transition des anciens roles. La colonne `role` (admin_users et
-- invitations) et ses deux declencheurs de synchronisation sont partis avec
-- MIG5 (20261206020000) ; les anciens reglages (`custom_permissions`,
-- `role_permissions` et leurs fonctions de traduction) avec la contraction
-- (MIG4, 20261128120000). Seuls les `postes` portent les droits.
--
-- POURQUOI CE TEST EXISTE. Un objet de l'ancien monde qui reviendrait (une
-- colonne recreee, une fonction de traduction restauree par erreur) rouvrirait
-- un second chemin d'ecriture des droits, sans garde. Et la normalisation des
-- postes, qui remplace la synchronisation, doit rester stricte : un poste
-- inconnu ne disparait jamais en silence.
--
-- CE QUI EST VERROUILLE.
--   A. Normalisation des postes (private.normaliser_postes) et refus des
--      valeurs inconnues ; plus de ligne d'equipe sans poste.
--   C. Invitations par postes : recopiees a l'acceptation, jamais vides.
--   F. Les anciens objets sont partis, et plus aucune fonction ne les cite.
--
-- Execution: scripts/run-pgtap.sh, ou psql "$LOCAL_DB" -f ce fichier.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(23);

-- Restaurant T : 1 proprietaire, 2 gerant, 3 a 6 membres crees par les cas.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
select ('aa000000-0000-4000-8000-00000000010' || g)::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'transition' || g || '@test.local', 'x', now(), now()
from generate_series(1, 6) g;
insert into public.tenants (id, slug, name, is_active) values
  ('aa000000-0000-4000-8000-00000000000a', 'transition-t', 'Transition T', true);
insert into public.admin_users (id, tenant_id, user_id, email, postes, is_active) values
  ('aa000000-0000-4000-8000-000000000201', 'aa000000-0000-4000-8000-00000000000a', 'aa000000-0000-4000-8000-000000000101', 'transition1@test.local', '{owner}', true),
  ('aa000000-0000-4000-8000-000000000202', 'aa000000-0000-4000-8000-00000000000a', 'aa000000-0000-4000-8000-000000000102', 'transition2@test.local', '{manager}', true),
  ('aa000000-0000-4000-8000-000000000203', 'aa000000-0000-4000-8000-00000000000a', 'aa000000-0000-4000-8000-000000000103', 'transition3@test.local', '{waiter}', true);

-- ===========================================================================
-- A. Normalisation des postes
-- ===========================================================================
select hasnt_column('public', 'admin_users', 'role', 'A: admin_users.role n existe plus');
select hasnt_column('public', 'invitations', 'role', 'A: invitations.role n existe plus');
select has_column('public', 'admin_users', 'postes', 'A temoin: la verification voit bien admin_users.postes');
select hasnt_trigger('public', 'admin_users', 'aa_admin_users_sync_postes',
  'A: le declencheur de synchronisation admin_users est retire');
select hasnt_trigger('public', 'invitations', 'aa_invitations_sync_postes',
  'A: le declencheur de synchronisation invitations est retire');

update public.admin_users set postes = '{cook,cashier,cook}' where id = 'aa000000-0000-4000-8000-000000000203';
select is((select postes from public.admin_users where id = 'aa000000-0000-4000-8000-000000000203'),
  '{cashier,cook}'::text[], 'A: UPDATE de postes : sans doublon, ordre canonique');

-- Le reglage par personne appartient au proprietaire : la normalisation n'y
-- touche pas.
update public.admin_users set postes = '{manager,cashier}', permission_overrides = '{"billing.manage": true, "menu.price": false}'
 where id = 'aa000000-0000-4000-8000-000000000203';
update public.admin_users set postes = '{cashier}' where id = 'aa000000-0000-4000-8000-000000000203';
select is((select postes::text || ' ' || permission_overrides::text from public.admin_users
            where id = 'aa000000-0000-4000-8000-000000000203'),
  '{cashier} {"menu.price": false, "billing.manage": true}',
  'A: changer de postes ne touche pas au reglage par personne');

set local role authenticated;
set local request.jwt.claims = '{"sub":"aa000000-0000-4000-8000-000000000102"}';
select ok(public.has_tenant_write_permission('aa000000-0000-4000-8000-00000000000a', 'settings.edit')
      and not public.has_tenant_write_permission('aa000000-0000-4000-8000-00000000000a', 'billing.manage'),
  'A: un gerant regle le restaurant, et ne paie pas l abonnement');
select ok(not public.is_tenant_owner('aa000000-0000-4000-8000-00000000000a'),
  'A temoin: un gerant n a AUCUN droit reserve au proprietaire');
reset role;

-- Plus de ligne d'equipe sans poste (sauf ligne de plateforme, drapeau ou revoquee).
select throws_ok(
  $$insert into public.admin_users (tenant_id, user_id, email, postes, is_active)
    values ('aa000000-0000-4000-8000-00000000000a', 'aa000000-0000-4000-8000-000000000105', 'transition5@test.local', '{}', true)$$,
  '23514', null, 'A: une ligne active sans poste ni drapeau est refusee');
select throws_ok(
  $$insert into public.admin_users (tenant_id, user_id, email, postes, is_active)
    values ('aa000000-0000-4000-8000-00000000000a', 'aa000000-0000-4000-8000-000000000105', 'transition5@test.local', '{waiter,patron}', true)$$,
  '23514', null, 'A: un poste inconnu est refuse, il ne disparait pas en silence a la normalisation');
select throws_ok(
  $$update public.admin_users set permission_overrides = '{"orders.manage": true}'
     where id = 'aa000000-0000-4000-8000-000000000203'$$,
  '23514', null, 'A: un reglage par personne ecrit avec un ancien code est refuse');

-- ===========================================================================
-- C. Invitations par postes
-- ===========================================================================
insert into public.invitations (id, tenant_id, email, postes, permission_overrides, invited_by, token_hash, expires_at)
values ('aa000000-0000-4000-8000-000000000402', 'aa000000-0000-4000-8000-00000000000a', 'transition6@test.local',
        '{waiter,cashier,waiter}', '{"cash.count": false}', 'aa000000-0000-4000-8000-000000000201', 'jeton-cumul',
        now() + interval '1 day');
select is((select postes from public.invitations where id = 'aa000000-0000-4000-8000-000000000402'),
  '{cashier,waiter}'::text[], 'C: invitation : postes normalises');
select lives_ok(
  $$select public.accept_invitation_membership('aa000000-0000-4000-8000-000000000402',
      'aa000000-0000-4000-8000-000000000106', 'Invite Cumul')$$,
  'C: l invitation a deux postes s accepte');
select is((select postes::text || ' ' || permission_overrides::text from public.admin_users
            where user_id = 'aa000000-0000-4000-8000-000000000106'),
  '{cashier,waiter} {"cash.count": false}', 'C: postes et reglage par personne recopies de l invitation');
-- Temoin : un billing.manage pose par le proprietaire sur une invitation est recopie.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values ('aa000000-0000-4000-8000-00000000011a', '00000000-0000-0000-0000-000000000000', 'authenticated',
        'authenticated', 'transition-facture@test.local', 'x', now(), now());
insert into public.invitations (id, tenant_id, email, postes, permission_overrides, invited_by, token_hash, expires_at)
values ('aa000000-0000-4000-8000-000000000403', 'aa000000-0000-4000-8000-00000000000a', 'transition-facture@test.local',
        '{manager}', '{"billing.manage": true}', 'aa000000-0000-4000-8000-000000000201', 'jeton-facture',
        now() + interval '1 day');
select public.accept_invitation_membership('aa000000-0000-4000-8000-000000000403',
  'aa000000-0000-4000-8000-00000000011a', 'Invite Facture');
select is((select permission_overrides from public.admin_users
            where user_id = 'aa000000-0000-4000-8000-00000000011a'),
  '{"billing.manage": true}'::jsonb,
  'C temoin: le billing.manage voulu par le proprietaire est recopie');
select throws_ok(
  $$insert into public.invitations (tenant_id, email, invited_by, token_hash, expires_at)
    values ('aa000000-0000-4000-8000-00000000000a', 'vide@test.local',
            'aa000000-0000-4000-8000-000000000201', 'jeton-vide', now() + interval '1 day')$$,
  '23514', null, 'C: une invitation sans postes est refusee (invitations_postes_non_vide)');

-- ===========================================================================
-- F. Les anciens objets sont partis
-- ===========================================================================
select hasnt_column('public', 'admin_users', 'custom_permissions', 'F: admin_users.custom_permissions est supprimee');
select hasnt_column('public', 'invitations', 'custom_permissions', 'F: invitations.custom_permissions est supprimee');
select hasnt_table('public', 'role_permissions', 'F: la table role_permissions est supprimee');
select is((select count(*)::int from (values
             ('public.role_permissions_vers_postes()'),
             ('private.fusion_anciens_droits(jsonb, jsonb, jsonb)'),
             ('private.droits_depuis_anciens(jsonb)'),
             ('private.postes_depuis_role(text)'),
             ('private.role_depuis_postes(text[])'),
             ('private.sync_postes_admin_users()'),
             ('private.sync_postes_invitations()')) v(signature)
            where to_regprocedure(v.signature) is not null), 0,
  'F: les sept fonctions de traduction et de synchronisation sont supprimees');
select ok(to_regprocedure('private.normaliser_postes()') is not null,
  'F temoin: la recherche par signature voit bien private.normaliser_postes()');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'private')
              and p.prosrc ~ '(custom_permissions|role_permissions|fusion_anciens_droits|droits_depuis_anciens|postes_depuis_role|role_depuis_postes)'), 0,
  'F: plus aucune fonction ne cite un objet supprime');

select * from finish();
rollback;
