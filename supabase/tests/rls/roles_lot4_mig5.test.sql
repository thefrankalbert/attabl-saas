-- Lot 4 des roles, PR C : MIG5 (20261206020000_roles_lot4_c_retrait_role_et_jeton,
-- retrait de `role` et du jeton en clair), appliquee en production puis comprise
-- dans supabase/schema.sql (marqueur 20261206020000). Ce test verifie l'ETAT
-- FINAL de la base construite par la CI : il n'applique plus MIG5 lui-meme.
--
-- Les gardes d'application de MIG5 (corps modifies, lecteurs inattendus de
-- `role` ou `token`, ligne de plateforme vivante sans drapeau, transaction
-- unique) n'ont servi qu'a l'application en production ; leurs temoins negatifs
-- ont tourne en CI jusqu'au jour J (PR #570) et ne sont plus rejouables sur une
-- base ou les colonnes n'existent plus.
--
-- Le RETOUR ARRIERE reste la procedure de secours : il est joue ici sur l'etat
-- final (retour, puis MIG5 de nouveau, dans la transaction du test annulee a la
-- fin). S'il echoue, la transaction est en echec, le plan n'est pas atteint et
-- l'executant signale le fichier CASSE (jamais un faux vert).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(57);

-- ---------------------------------------------------------------------------
-- Jeu d'essai (format final : `postes` et drapeau, sans `role`)
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claim.role', 'service_role', true);
insert into public.tenants (id, slug, name) values
  ('d5000000-0000-4000-8000-00000000000a', 'mig5-a', 'MIG5 A'),
  ('d5000000-0000-4000-8000-00000000000b', 'mig5-b', 'MIG5 B');
insert into auth.users (id, email) values
  ('d5000000-0000-4000-8000-000000000101', 'proprio@mig5.test'),
  ('d5000000-0000-4000-8000-000000000103', 'serveur@mig5.test'),
  ('d5000000-0000-4000-8000-000000000104', 'plateforme@mig5.test'),
  ('d5000000-0000-4000-8000-000000000105', 'revoque@mig5.test'),
  ('d5000000-0000-4000-8000-000000000106', 'proprio-b@mig5.test'),
  ('d5000000-0000-4000-8000-000000000107', 'invite@mig5.test'),
  ('d5000000-0000-4000-8000-000000000108', 'invite2@mig5.test'),
  ('d5000000-0000-4000-8000-000000000109', 'gerant@mig5.test'),
  ('d5000000-0000-4000-8000-000000000110', 'nouveau@mig5.test');
insert into public.admin_users (id, tenant_id, user_id, email, postes, is_active, is_super_admin) values
  ('d5000000-0000-4000-8000-000000000201', 'd5000000-0000-4000-8000-00000000000a',
   'd5000000-0000-4000-8000-000000000101', 'proprio@mig5.test', '{owner}', true, false),
  ('d5000000-0000-4000-8000-000000000203', 'd5000000-0000-4000-8000-00000000000a',
   'd5000000-0000-4000-8000-000000000103', 'serveur@mig5.test', '{waiter}', true, false),
  -- ligne de plateforme vivante : sans poste, drapeau pose
  ('d5000000-0000-4000-8000-000000000204', 'd5000000-0000-4000-8000-00000000000b',
   'd5000000-0000-4000-8000-000000000104', 'plateforme@mig5.test', '{}', true, true),
  -- ligne de plateforme REVOQUEE par super-admin-ops (sans poste, drapeau faux, inactive)
  ('d5000000-0000-4000-8000-000000000205', 'd5000000-0000-4000-8000-00000000000b',
   'd5000000-0000-4000-8000-000000000105', 'revoque@mig5.test', '{}', false, false),
  ('d5000000-0000-4000-8000-000000000206', 'd5000000-0000-4000-8000-00000000000b',
   'd5000000-0000-4000-8000-000000000106', 'proprio-b@mig5.test', '{owner}', true, false),
  ('d5000000-0000-4000-8000-000000000209', 'd5000000-0000-4000-8000-00000000000a',
   'd5000000-0000-4000-8000-000000000109', 'gerant@mig5.test', '{manager}', true, false);
select set_config('request.jwt.claim.role', '', true);

-- Invitations par empreinte seule
insert into public.invitations (id, tenant_id, email, postes, invited_by, token_hash, expires_at) values
  ('d5000000-0000-4000-8000-000000000301', 'd5000000-0000-4000-8000-00000000000a', 'invite@mig5.test',
   '{waiter}', 'd5000000-0000-4000-8000-000000000201', 'hmig5-301', now() + interval '1 day'),
  -- un serveur n'a pas team.manage : son invitation doit etre refusee a l'acceptation
  ('d5000000-0000-4000-8000-000000000302', 'd5000000-0000-4000-8000-00000000000a', 'invite2@mig5.test',
   '{waiter}', 'd5000000-0000-4000-8000-000000000203', 'hmig5-302', now() + interval '1 day');
insert into public.invitations (id, tenant_id, email, postes, invited_by, token_hash, expires_at, canal, prenom_prevu)
values ('d5000000-0000-4000-8000-000000000303', 'd5000000-0000-4000-8000-00000000000b', null,
        '{waiter}', 'd5000000-0000-4000-8000-000000000206', 'hmig5-303', now() + interval '1 day', 'lien', 'Awa');

-- ---------------------------------------------------------------------------
-- Etat final du schema
-- ---------------------------------------------------------------------------
-- 1-4. Colonnes
select hasnt_column('public', 'admin_users', 'role', 'admin_users.role absente');
select hasnt_column('public', 'invitations', 'role', 'invitations.role absente');
select hasnt_column('public', 'invitations', 'token', 'invitations.token absente');
select has_column('public', 'invitations', 'token_hash', 'temoin : invitations.token_hash presente');

-- 5. Les onze corps en place sont exactement ceux que le retour arriere attend
-- (sa garde M1) : le retour reste applicable sur cette base.
select is((select string_agg(a.s, ', ') from (values
    ('public.is_super_admin()', '538eed861de6883790c3aa321612c622'),
    ('public.prevent_super_admin_elevation()', '8e8a82ab9ed83aac75002c710a1dc1ff'),
    ('private.famille_siege(text[], boolean)', 'ba53a2d300d0effd513dd8eb507aa272'),
    ('private.admin_users_plafond_sieges()', '082db1afbe6ed7fe839eb11e6a930111'),
    ('public.delete_my_account()', '3b070ab3fe3372a652c368507cc66f7f'),
    ('public.delete_admin_user_atomic(uuid, uuid)', 'f7215bbf11edac375a2773ec7e0a686e'),
    ('public.anonymize_closed_tenants(timestamp with time zone)', 'd5feca58dd565bd4b68d4f012993a19a'),
    ('public.closed_tenant_auth_users(timestamp with time zone)', 'd4b816b27dd87045a85123df429c721e'),
    ('public.request_account_deletion()', '4cd94bc5862e15548af34d89c470924f'),
    ('public.provision_signup_tenant(text, text, text, uuid, text, text, text)', '2de7b6a0a3da2d177095d3af7b4f30f2'),
    ('public.provision_group_restaurant(uuid, uuid, text, text, text, text, text)', '12b646b4fd097ec288b85c4b03d25599')
  ) as a(s, e)
  where (select md5(prosrc) from pg_catalog.pg_proc where oid = to_regprocedure(a.s)) is distinct from a.e),
  null::text, 'les onze corps poses par MIG5 sont en place (empreintes de la garde M1 du retour)');

-- 6-7. Plus aucune fonction de public/private ne lit `role` d'une ligne
-- d'equipe (meme filtre que le pre-vol : reglages JWT, auth.role(), litteral
-- 'role' et trace account_deletion_log exclus).
create temp view lecteurs_role as
  select string_agg(n.nspname || '.' || p.proname, ', ' order by p.proname) as liste
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private')
     and regexp_replace(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'),
           '(request\.jwt\.claim\.role|auth\.role\(\)|''role''|account_deletion_log \(user_id, role,)', '', 'gi')
         ~* '\mrole\M';
select is((select liste from lecteurs_role), null::text, 'aucune fonction ne lit plus role');
-- Temoin negatif : la meme mesure voit une fonction qui lit `role` (creee puis
-- retiree dans un SAVEPOINT ; plpgsql ne valide pas la colonne a la creation).
savepoint temoin_lecteur;
create function public.temoin_lit_role() returns void language plpgsql as $f$
begin
  perform 1 from public.admin_users where role = 'owner';
end
$f$;
select is((select liste from lecteurs_role), 'public.temoin_lit_role',
  'temoin : la mesure detecte une fonction qui lit role');
rollback to savepoint temoin_lecteur;

-- 8-9. Ecriture de role refusee, ecriture par postes acceptee
select throws_ok($$insert into public.admin_users (tenant_id, user_id, email, role, is_active)
  values ('d5000000-0000-4000-8000-00000000000a', 'd5000000-0000-4000-8000-000000000107', 'x@mig5.test', 'waiter', true)$$,
  '42703', null, 'ecrire role est refuse (la colonne n existe plus)');
select lives_ok($$insert into public.admin_users (id, tenant_id, user_id, email, postes, is_active)
  values ('d5000000-0000-4000-8000-000000000207', 'd5000000-0000-4000-8000-00000000000a',
          'd5000000-0000-4000-8000-000000000110', 'nouveau@mig5.test', '{waiter,waiter,cashier}', true)$$,
  'temoin : la meme insertion par postes passe');

-- 10. Normalisation
select is((select postes from public.admin_users where id = 'd5000000-0000-4000-8000-000000000207'),
  '{cashier,waiter}'::text[], 'normalisation : sans doublon, ordre canonique');

-- 11-13. Contrainte des lignes sans poste (H1)
select set_config('request.jwt.claim.role', 'service_role', true);
select lives_ok($$update public.admin_users set is_super_admin = false, is_active = false
                   where id = 'd5000000-0000-4000-8000-000000000204'$$,
  'revocation d une ligne de plateforme (super-admin-ops) acceptee');
select lives_ok($$update public.admin_users set is_super_admin = true, is_active = true
                   where id = 'd5000000-0000-4000-8000-000000000204'$$,
  'reactivation acceptee');
select throws_ok($$update public.admin_users set is_super_admin = false
                    where id = 'd5000000-0000-4000-8000-000000000204'$$,
  '23514', null, 'temoin : ligne ACTIVE sans poste ni drapeau refusee');
select set_config('request.jwt.claim.role', '', true);

-- 14-15. Double authentification du super administrateur
select set_config('request.jwt.claims',
  '{"sub":"d5000000-0000-4000-8000-000000000104","role":"authenticated","aal":"aal1"}', true);
select is(public.is_super_admin(), false, 'is_super_admin en aal1 : faux (aal2 stricte)');
select set_config('request.jwt.claims',
  '{"sub":"d5000000-0000-4000-8000-000000000104","role":"authenticated","aal":"aal2"}', true);
select is(public.is_super_admin(), true, 'temoin : is_super_admin en aal2 : vrai');
select set_config('request.jwt.claims', '', true);

-- 16-19. Invitations : corps du lot 4 A intact, controle de l'invitant garde
select is((select md5(prosrc) from pg_catalog.pg_proc
            where oid = to_regprocedure('public.accept_invitation_membership(uuid,uuid,text)')),
  '360d0f0d48df797fb9c6175a55d96e57', 'accept_invitation_membership : corps du lot 4 A (non redefini par MIG5)');
select is(public.accept_invitation_membership('d5000000-0000-4000-8000-000000000302',
            'd5000000-0000-4000-8000-000000000108', 'Invite 2') ->> 'error',
  'INVITER_NOT_ALLOWED', 'invitant sans team.manage : refuse');
select is(public.accept_invitation_membership('d5000000-0000-4000-8000-000000000301',
            'd5000000-0000-4000-8000-000000000107', 'Invite') ->> 'tenantSlug',
  'mig5-a', 'temoin : invitation par un proprietaire acceptee (empreinte seule)');
select is(public.accept_link_invitation('hmig5-303', 'd5000000-0000-4000-8000-000000000108',
            'invite2@mig5.test', null, null) ->> 'tenantSlug',
  'mig5-b', 'lien d invitation accepte par token_hash seul');

-- 20-23. Suppression de compte (corps K7.13 garde, trace comprise)
select set_config('request.jwt.claims',
  '{"sub":"d5000000-0000-4000-8000-000000000104","role":"authenticated","aal":"aal1"}', true);
select is(public.delete_my_account(), 'platform_account', 'delete_my_account : plateforme refusee');
select set_config('request.jwt.claims',
  '{"sub":"d5000000-0000-4000-8000-000000000101","role":"authenticated","aal":"aal1"}', true);
select is(public.delete_my_account(), 'sole_owner:MIG5 A', 'delete_my_account : dernier proprietaire refuse');
select set_config('request.jwt.claims',
  '{"sub":"d5000000-0000-4000-8000-000000000103","role":"authenticated","aal":"aal1"}', true);
select is(public.delete_my_account(), 'deleted', 'temoin : un serveur supprime son compte');
select is((select count(*)::int from public.account_deletion_log
            where user_id = 'd5000000-0000-4000-8000-000000000103'), 1,
  'delete_my_account ecrit toujours sa trace account_deletion_log');
select set_config('request.jwt.claims', '', true);

-- 24-25. M2 : la ligne revoquee ne peut pas etre reactivee sans poste ni
-- drapeau, et son compte n'a aucun droit de plateforme.
select set_config('request.jwt.claim.role', 'service_role', true);
select throws_ok($$update public.admin_users set is_active = true
                    where id = 'd5000000-0000-4000-8000-000000000205'$$,
  '23514', null, 'M2 : reactiver une ligne revoquee (sans poste ni drapeau) est refuse');
select set_config('request.jwt.claim.role', '', true);
select set_config('request.jwt.claims',
  '{"sub":"d5000000-0000-4000-8000-000000000105","role":"authenticated","aal":"aal2"}', true);
select is(public.is_super_admin(), false, 'M2 : l operateur revoque n est pas super administrateur (aal2)');
select set_config('request.jwt.claims', '', true);

-- 26. F4 : chaque fonction reposee fixe un search_path vide ou termine par pg_temp.
select is((select count(*)::int from pg_catalog.pg_proc
            where oid in (to_regprocedure('public.is_super_admin()'),
                          to_regprocedure('public.prevent_super_admin_elevation()'),
                          to_regprocedure('public.delete_my_account()'),
                          to_regprocedure('public.delete_admin_user_atomic(uuid,uuid)'),
                          to_regprocedure('public.anonymize_closed_tenants(timestamp with time zone)'),
                          to_regprocedure('public.closed_tenant_auth_users(timestamp with time zone)'),
                          to_regprocedure('public.request_account_deletion()'),
                          to_regprocedure('public.provision_signup_tenant(text,text,text,uuid,text,text,text)'),
                          to_regprocedure('public.provision_group_restaurant(uuid,uuid,text,text,text,text,text)'))
              and not (proconfig && array['search_path=""', 'search_path=public, pg_temp'])),
  0, 'F4 : search_path vide ou public, pg_temp sur les 9 fonctions reposees');

-- 27-28. Plafond de sieges B75 sans `role` : un gerant compte au personnel
-- (decision G.a), le proprietaire au siege d'administrateur, une ligne de
-- plateforme a aucun des deux.
select is(array[private.famille_siege('{manager}', false), private.famille_siege('{owner}', true),
                private.famille_siege('{}', true)],
  array['staff', 'admin', null], 'famille_siege sans role : gerant personnel, proprietaire admin, plateforme hors compte');
select hasnt_function('private', 'famille_siege', array['text[]', 'text'],
  'l ancienne famille_siege(postes, role) est supprimee');

-- 29. Inscription
select public.provision_signup_tenant('mig5-c', 'MIG5 C', 'starter',
         'd5000000-0000-4000-8000-000000000109', 'gerant@mig5.test', 'Gerant', null) ->> 'tenantId' as tenant_c \gset
select is((select postes from public.admin_users where tenant_id = :'tenant_c'::uuid),
  '{owner}'::text[], 'provision_signup_tenant cree un proprietaire {owner}');

-- 30. Elevation refusee
select set_config('request.jwt.claims',
  '{"sub":"d5000000-0000-4000-8000-000000000101","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$update public.admin_users set is_super_admin = true
                    where id = 'd5000000-0000-4000-8000-000000000201'$$,
  '42501', null, 'un proprietaire ne se donne pas le drapeau de plateforme');

-- 31-32. F4 : un appelant dont la seule ligne drapeau est INACTIVE n'eleve personne.
select set_config('request.jwt.claim.role', 'service_role', true);
update public.admin_users set is_active = false where id = 'd5000000-0000-4000-8000-000000000204';
select set_config('request.jwt.claim.role', '', true);
select set_config('request.jwt.claims',
  '{"sub":"d5000000-0000-4000-8000-000000000104","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$update public.admin_users set is_super_admin = true
                    where id = 'd5000000-0000-4000-8000-000000000209'$$,
  '42501', null, 'F4 : drapeau sur une ligne inactive : l appelant ne peut pas elever');
select set_config('request.jwt.claim.role', 'service_role', true);
update public.admin_users set is_active = true where id = 'd5000000-0000-4000-8000-000000000204';
select set_config('request.jwt.claim.role', '', true);
select set_config('request.jwt.claims',
  '{"sub":"d5000000-0000-4000-8000-000000000104","role":"authenticated","aal":"aal2"}', true);
select lives_ok($$update public.admin_users set is_super_admin = true
                    where id = 'd5000000-0000-4000-8000-000000000209'$$,
  'temoin F4 : la meme elevation par une ligne drapeau ACTIVE passe');

-- 33. Regressions M2 (decision du proprietaire) : un operateur REVOQUE est un
-- compte ordinaire, il n'est plus protege contre la suppression de son compte.
select set_config('request.jwt.claims',
  '{"sub":"d5000000-0000-4000-8000-000000000105","role":"authenticated","aal":"aal1"}', true);
select is(public.delete_my_account(), 'deleted',
  'operateur revoque (drapeau faux) : compte ordinaire, suppression acceptee');
select set_config('request.jwt.claims', '', true);

-- ---------------------------------------------------------------------------
-- Le RETOUR ARRIERE joue sur l'etat final, puis MIG5 de nouveau.
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '', true);
select set_config('request.jwt.claim.role', '', true);

-- Empreinte d'ensemble des onze corps en place, pour comparer au second passage.
select md5(string_agg(md5(p.prosrc), ',' order by s.ord)) as empreinte_finale
  from (values
    (1, 'public.is_super_admin()'),
    (2, 'public.prevent_super_admin_elevation()'),
    (3, 'private.famille_siege(text[], boolean)'),
    (4, 'private.admin_users_plafond_sieges()'),
    (5, 'public.delete_my_account()'),
    (6, 'public.delete_admin_user_atomic(uuid, uuid)'),
    (7, 'public.anonymize_closed_tenants(timestamp with time zone)'),
    (8, 'public.closed_tenant_auth_users(timestamp with time zone)'),
    (9, 'public.request_account_deletion()'),
    (10, 'public.provision_signup_tenant(text, text, text, uuid, text, text, text)'),
    (11, 'public.provision_group_restaurant(uuid, uuid, text, text, text, text, text)')
  ) as s(ord, sig)
  join pg_catalog.pg_proc p on p.oid = to_regprocedure(s.sig) \gset

\ir ../../retour-arriere/20261206020000_roles_lot4_c_retrait_role_et_jeton.sql

-- 34-37. Colonnes revenues
select has_column('public', 'admin_users', 'role', 'retour : admin_users.role est revenue');
select has_column('public', 'invitations', 'role', 'retour : invitations.role est revenue');
select has_column('public', 'invitations', 'token', 'retour : invitations.token est revenue');
select is((select count(*)::int from public.invitations where token is not null), 0,
  'retour : invitations.token revient VIDE (les jetons en clair ne sont pas restaures)');

-- 38-40. Corps restaures par empreinte (les onze valeurs d'avant MIG5)
select is((select string_agg(a.s, ', ') from (values
    ('public.is_super_admin()', '0a98446df06b5618b2008d6e84d012f7'),
    ('public.prevent_super_admin_elevation()', '47d93cdf1696d288471aaca98d9167b3'),
    ('private.famille_siege(text[], text)', '2c313847955b721ad2dd806f8dda2b91'),
    ('private.admin_users_plafond_sieges()', '08933f2cef3c914f835f17085703224c'),
    ('public.delete_my_account()', '61cd2983099172a28938e07062a90056'),
    ('public.delete_admin_user_atomic(uuid, uuid)', '79ab4b87ae47d0e9e19c2304307cd710'),
    ('public.anonymize_closed_tenants(timestamp with time zone)', 'c4e0c6bf0d51bd0caca5d12a5666e000'),
    ('public.closed_tenant_auth_users(timestamp with time zone)', '1d62dcde483c002780ee8f5a50b4deed'),
    ('public.request_account_deletion()', 'ebc3711efd11947a15407e8fa7c13f56'),
    ('public.provision_signup_tenant(text, text, text, uuid, text, text, text)', 'af6b083f5aef66ed3ed4528178b143a7'),
    ('public.provision_group_restaurant(uuid, uuid, text, text, text, text, text)', 'b8e08558fc2fa65229bf5340a13c4085')
  ) as a(s, e)
  where (select md5(prosrc) from pg_catalog.pg_proc where oid = to_regprocedure(a.s)) is distinct from a.e),
  null::text, 'retour : les onze corps sont revenus a leur empreinte d avant MIG5');
select has_function('private', 'famille_siege', array['text[]', 'text'],
  'retour : famille_siege(postes, role) est revenue');
select hasnt_function('private', 'famille_siege', array['text[]', 'boolean'],
  'retour : famille_siege(postes, boolean) est retiree');

-- 41-43. Colonnes `role` recalculees depuis `postes`
select is((select role from public.admin_users where id = 'd5000000-0000-4000-8000-000000000207'),
  'cashier', 'retour : role recalcule depuis postes {cashier,waiter}');
select is((select role from public.admin_users where id = 'd5000000-0000-4000-8000-000000000209'),
  'manager', 'retour : role recalcule depuis postes {manager}');
select is((select role from public.admin_users where id = 'd5000000-0000-4000-8000-000000000204'),
  'super_admin', 'retour : une ligne de plateforme sans poste revient super_admin');

-- 44-47. Droits et synchronisation
select is(has_column_privilege('authenticated', 'public.invitations', 'role', 'SELECT'), true,
  'retour : authenticated relit invitations.role (droit d origine)');
select is(has_function_privilege('authenticated', 'public.prevent_super_admin_elevation()', 'EXECUTE'),
  false, 'retour : authenticated ne peut pas executer prevent_super_admin_elevation');
select is(has_function_privilege('service_role', 'public.prevent_super_admin_elevation()', 'EXECUTE'),
  true, 'retour : service_role garde EXECUTE sur prevent_super_admin_elevation');
select has_trigger('public', 'admin_users', 'aa_admin_users_sync_postes',
  'retour : le declencheur de synchronisation admin_users est recree');

-- MIG5 de nouveau : le cycle est rejouable et converge vers l'etat final.
\ir ../../migrations/20261206020000_roles_lot4_c_retrait_role_et_jeton.sql

-- 48-57
select hasnt_column('public', 'admin_users', 'role', 'MIG5 rejouee : admin_users.role absente');
select hasnt_column('public', 'invitations', 'role', 'MIG5 rejouee : invitations.role absente');
select hasnt_column('public', 'invitations', 'token', 'MIG5 rejouee : invitations.token absente');
select is((select md5(string_agg(md5(p.prosrc), ',' order by s.ord))
  from (values
    (1, 'public.is_super_admin()'),
    (2, 'public.prevent_super_admin_elevation()'),
    (3, 'private.famille_siege(text[], boolean)'),
    (4, 'private.admin_users_plafond_sieges()'),
    (5, 'public.delete_my_account()'),
    (6, 'public.delete_admin_user_atomic(uuid, uuid)'),
    (7, 'public.anonymize_closed_tenants(timestamp with time zone)'),
    (8, 'public.closed_tenant_auth_users(timestamp with time zone)'),
    (9, 'public.request_account_deletion()'),
    (10, 'public.provision_signup_tenant(text, text, text, uuid, text, text, text)'),
    (11, 'public.provision_group_restaurant(uuid, uuid, text, text, text, text, text)')
  ) as s(ord, sig)
  join pg_catalog.pg_proc p on p.oid = to_regprocedure(s.sig)),
  :'empreinte_finale', 'MIG5 rejouee : les onze corps egalent ceux de l etat final');
select hasnt_function('private', 'famille_siege', array['text[]', 'text'],
  'MIG5 rejouee : famille_siege(postes, role) de nouveau supprimee');
select hasnt_trigger('public', 'admin_users', 'aa_admin_users_sync_postes',
  'MIG5 rejouee : le declencheur de synchronisation est de nouveau retire');
select is(has_function_privilege('authenticated', 'public.prevent_super_admin_elevation()', 'EXECUTE'),
  false, 'MIG5 rejouee : authenticated sans EXECUTE sur prevent_super_admin_elevation');
select is(has_function_privilege('service_role', 'public.prevent_super_admin_elevation()', 'EXECUTE'),
  true, 'MIG5 rejouee : service_role garde EXECUTE');
select has_column('public', 'invitations', 'token_hash', 'MIG5 rejouee : token_hash presente');
select is((select is_super_admin from public.admin_users where id = 'd5000000-0000-4000-8000-000000000204'),
  true, 'MIG5 rejouee : la ligne de plateforme garde son drapeau');

select * from finish();
rollback;
