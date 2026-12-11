-- Lot 4 des roles, PR C : MIG5 (migration DIFFEREE, retrait de `role` et du
-- jeton en clair). Le fichier supabase/migrations-differees/
-- A_DATER_retrait_admin_et_colonne_role.sql est applique DANS la transaction du
-- test (annulee a la fin). Ce test ne depend PAS de L3-B (constat F4 de l'audit
-- du lot 4 ; relecture M6/M7) : il reste valable quand L3-B est deplacee.
--
-- TEMOINS NEGATIFS DES GARDES (relecture M8). Chaque cas altere la base dans un
-- SAVEPOINT, inclut MIG5, puis revient au SAVEPOINT. La garde leve une erreur,
-- la transaction est en echec jusqu'au ROLLBACK TO SAVEPOINT : le `\gset` qui
-- suit l'inclusion echoue et la variable garde la valeur `refuse`. Si MIG5
-- passait, le `\gset` reussirait (`applique`) et l'assertion echouerait (v3 :
-- l'ancienne assertion `has_column` apres le ROLLBACK TO SAVEPOINT etait vraie
-- dans les deux cas). Cela suppose que psql tourne
-- SANS ON_ERROR_STOP (c'est le cas de scripts/run-pgtap.sh et de la CI) ; avec
-- ON_ERROR_STOP le fichier s'arreterait avant la fin de son plan et l'executant
-- le signalerait CASSE : l'echec reste visible, jamais un faux vert.
-- Les messages "ERROR: MIG5 refusee" et "current transaction is aborted" dans la
-- sortie de ce fichier sont donc ATTENDUS.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(63);

-- ---------------------------------------------------------------------------
-- Jeu d'essai (ancien format possible : `role` existe encore)
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claim.role', 'service_role', true);
insert into public.tenants (id, slug, name) values
  ('d5000000-0000-4000-8000-00000000000a', 'mig5-a', 'MIG5 A'),
  ('d5000000-0000-4000-8000-00000000000b', 'mig5-b', 'MIG5 B');
insert into auth.users (id, email) values
  ('d5000000-0000-4000-8000-000000000101', 'proprio@mig5.test'),
  ('d5000000-0000-4000-8000-000000000102', 'ancien-admin@mig5.test'),
  ('d5000000-0000-4000-8000-000000000103', 'serveur@mig5.test'),
  ('d5000000-0000-4000-8000-000000000104', 'plateforme@mig5.test'),
  ('d5000000-0000-4000-8000-000000000105', 'revoque@mig5.test'),
  ('d5000000-0000-4000-8000-000000000106', 'proprio-b@mig5.test'),
  ('d5000000-0000-4000-8000-000000000107', 'invite@mig5.test'),
  ('d5000000-0000-4000-8000-000000000108', 'invite2@mig5.test'),
  ('d5000000-0000-4000-8000-000000000109', 'gerant@mig5.test'),
  ('d5000000-0000-4000-8000-000000000110', 'nouveau@mig5.test');
insert into public.admin_users (id, tenant_id, user_id, email, role, is_active) values
  -- ancien `admin` (MIG1 lui donne {manager}, role reste 'admin')
  ('d5000000-0000-4000-8000-000000000202', 'd5000000-0000-4000-8000-00000000000a',
   'd5000000-0000-4000-8000-000000000102', 'ancien-admin@mig5.test', 'admin', true),
  -- ligne de plateforme historique : role seul, drapeau faux, VIVANTE
  ('d5000000-0000-4000-8000-000000000204', 'd5000000-0000-4000-8000-00000000000b',
   'd5000000-0000-4000-8000-000000000104', 'plateforme@mig5.test', 'super_admin', true),
  -- ligne de plateforme REVOQUEE par super-admin-ops (drapeau faux, inactive)
  ('d5000000-0000-4000-8000-000000000205', 'd5000000-0000-4000-8000-00000000000b',
   'd5000000-0000-4000-8000-000000000105', 'revoque@mig5.test', 'super_admin', false);
insert into public.admin_users (id, tenant_id, user_id, email, postes, is_active) values
  ('d5000000-0000-4000-8000-000000000201', 'd5000000-0000-4000-8000-00000000000a',
   'd5000000-0000-4000-8000-000000000101', 'proprio@mig5.test', '{owner}', true),
  ('d5000000-0000-4000-8000-000000000206', 'd5000000-0000-4000-8000-00000000000b',
   'd5000000-0000-4000-8000-000000000106', 'proprio-b@mig5.test', '{owner}', true),
  ('d5000000-0000-4000-8000-000000000209', 'd5000000-0000-4000-8000-00000000000a',
   'd5000000-0000-4000-8000-000000000109', 'gerant@mig5.test', '{manager}', true);
select set_config('request.jwt.claim.role', '', true);

-- 1-2. Compatibilite de la PR C avant MIG5 (piege 0.3)
select lives_ok($$insert into public.admin_users (id, tenant_id, user_id, email, postes, is_active)
  values ('d5000000-0000-4000-8000-000000000203', 'd5000000-0000-4000-8000-00000000000a',
          'd5000000-0000-4000-8000-000000000103', 'serveur@mig5.test', '{waiter}', true)$$,
  'avant MIG5 : une insertion par postes seul passe (le declencheur pose role)');
select throws_ok($$insert into public.admin_users (tenant_id, user_id, email, postes, is_super_admin, is_active)
  values ('d5000000-0000-4000-8000-00000000000b', 'd5000000-0000-4000-8000-000000000108',
          'invite2@mig5.test', '{}', false, true)$$,
  '23502', null, 'avant MIG5 : une ligne sans poste ni role est refusee (piege 0.3)');

-- Invitations par empreinte seule (jamais `token` : relecture M5)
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
-- 3-5. Temoins negatifs des gardes (SAVEPOINT)
-- ---------------------------------------------------------------------------
\set etat_garde_corps refuse
savepoint garde_corps;
create or replace function public.delete_admin_user_atomic(p_admin_user_id uuid, p_user_id uuid)
returns boolean language sql as $f$ select false $f$;
\ir ../../migrations-differees/A_DATER_retrait_admin_et_colonne_role.sql
select 'applique' as etat_garde_corps \gset
rollback to savepoint garde_corps;
select is(:'etat_garde_corps'::text, 'refuse'::text,
  'garde 0.d : un corps garde modifie annule MIG5 (role toujours la)');

\set etat_garde_lecteur refuse
savepoint garde_lecteur;
create function public.temoin_lit_role() returns text language sql
  as $f$ select role from public.admin_users limit 1 $f$;
\ir ../../migrations-differees/A_DATER_retrait_admin_et_colonne_role.sql
select 'applique' as etat_garde_lecteur \gset
rollback to savepoint garde_lecteur;
select is(:'etat_garde_lecteur'::text, 'refuse'::text,
  'garde 0.e : une fonction inattendue qui lit role annule MIG5');

\set etat_garde_jeton refuse
savepoint garde_jeton;
create function public.temoin_lit_jeton() returns text language sql
  as $f$ select token from public.invitations limit 1 $f$;
\ir ../../migrations-differees/A_DATER_retrait_admin_et_colonne_role.sql
select 'applique' as etat_garde_jeton \gset
rollback to savepoint garde_jeton;
select is(:'etat_garde_jeton'::text, 'refuse'::text,
  'garde 0.e : une fonction inattendue qui lit token annule MIG5');

-- v3 (audit securite PR #570 M2) : MIG5 ne promeut plus. La ligne 204
-- (role seul, VIVANTE, sans drapeau) fait refuser MIG5.
\set etat_garde_promotion refuse
savepoint garde_promotion;
\ir ../../migrations-differees/A_DATER_retrait_admin_et_colonne_role.sql
select 'applique' as etat_garde_promotion \gset
rollback to savepoint garde_promotion;
select is(:'etat_garde_promotion'::text, 'refuse'::text,
  'etape 1 v3 : une ligne super_admin vivante sans drapeau fait REFUSER MIG5 (aucune promotion)');

-- Decision humaine simulee : l'operateur 204 recoit le drapeau (manage-super-admin).
select set_config('request.jwt.claim.role', 'service_role', true);
update public.admin_users set is_super_admin = true where id = 'd5000000-0000-4000-8000-000000000204';
select set_config('request.jwt.claim.role', '', true);

-- Scenario M2 : la ligne REVOQUEE 205 reactivee par l'equipe hote avant MIG5.
\set etat_garde_reactivee refuse
savepoint garde_reactivee;
select set_config('request.jwt.claim.role', 'service_role', true);
update public.admin_users set is_active = true where id = 'd5000000-0000-4000-8000-000000000205';
select set_config('request.jwt.claim.role', '', true);
\ir ../../migrations-differees/A_DATER_retrait_admin_et_colonne_role.sql
select 'applique' as etat_garde_reactivee \gset
rollback to savepoint garde_reactivee;
select is(:'etat_garde_reactivee'::text, 'refuse'::text,
  'M2 : une ligne revoquee reactivee fait REFUSER MIG5 (le drapeau ne lui est pas rendu)');

-- ---------------------------------------------------------------------------
-- MIG5
-- ---------------------------------------------------------------------------
select md5(prosrc) as empreinte_avant from pg_catalog.pg_proc
 where oid = to_regprocedure('public.accept_invitation_membership(uuid,uuid,text)') \gset
\ir ../../migrations-differees/A_DATER_retrait_admin_et_colonne_role.sql

-- 6-9. Colonnes
select hasnt_column('public', 'admin_users', 'role', 'apres MIG5 : admin_users.role absente');
select hasnt_column('public', 'invitations', 'role', 'apres MIG5 : invitations.role absente');
select hasnt_column('public', 'invitations', 'token', 'apres MIG5 : invitations.token absente');
select has_column('public', 'invitations', 'token_hash', 'temoin : invitations.token_hash presente');

-- 10-11. Ecriture de role refusee, ecriture par postes acceptee
select throws_ok($$insert into public.admin_users (tenant_id, user_id, email, role, is_active)
  values ('d5000000-0000-4000-8000-00000000000a', 'd5000000-0000-4000-8000-000000000107', 'x@mig5.test', 'waiter', true)$$,
  '42703', null, 'apres MIG5 : ecrire role est refuse');
select lives_ok($$insert into public.admin_users (id, tenant_id, user_id, email, postes, is_active)
  values ('d5000000-0000-4000-8000-000000000207', 'd5000000-0000-4000-8000-00000000000a',
          'd5000000-0000-4000-8000-000000000110', 'nouveau@mig5.test', '{waiter,waiter,cashier}', true)$$,
  'temoin : la meme insertion par postes passe');

-- 12. Normalisation
select is((select postes from public.admin_users where id = 'd5000000-0000-4000-8000-000000000207'),
  '{cashier,waiter}'::text[], 'normalisation : sans doublon, ordre canonique');

-- 13-14. Drapeau de plateforme (H2)
select is((select is_super_admin from public.admin_users where id = 'd5000000-0000-4000-8000-000000000204'),
  true, 'ligne de plateforme vivante : drapeau pose par decision humaine, garde par MIG5');
select is((select is_super_admin from public.admin_users where id = 'd5000000-0000-4000-8000-000000000205'),
  false, 'ligne de plateforme REVOQUEE : drapeau NON ressuscite');

-- 15-17. Contrainte des lignes sans poste (H1)
select set_config('request.jwt.claim.role', 'service_role', true);
select lives_ok($$update public.admin_users set is_super_admin = false, is_active = false
                   where id = 'd5000000-0000-4000-8000-000000000204'$$,
  'revocation d une ligne de plateforme (super-admin-ops) acceptee apres MIG5');
select lives_ok($$update public.admin_users set is_super_admin = true, is_active = true
                   where id = 'd5000000-0000-4000-8000-000000000204'$$,
  'reactivation acceptee');
select throws_ok($$update public.admin_users set is_super_admin = false
                    where id = 'd5000000-0000-4000-8000-000000000204'$$,
  '23514', null, 'temoin : ligne ACTIVE sans poste ni drapeau refusee');
select set_config('request.jwt.claim.role', '', true);

-- 18-19. Double authentification du super administrateur (corps actuel garde)
select set_config('request.jwt.claims',
  '{"sub":"d5000000-0000-4000-8000-000000000104","role":"authenticated","aal":"aal1"}', true);
select is(public.is_super_admin(), false, 'is_super_admin en aal1 : faux (aal2 stricte gardee)');
select set_config('request.jwt.claims',
  '{"sub":"d5000000-0000-4000-8000-000000000104","role":"authenticated","aal":"aal2"}', true);
select is(public.is_super_admin(), true, 'temoin : is_super_admin en aal2 : vrai');

-- 20. Ancien admin = gerant ordinaire
select is((select postes from public.admin_users where id = 'd5000000-0000-4000-8000-000000000202'),
  '{manager}'::text[], 'ancien admin : postes {manager}');
select is(private.niveau_droit_membre('d5000000-0000-4000-8000-000000000202', 'billing.manage'),
          private.niveau_droit_membre('d5000000-0000-4000-8000-000000000209', 'billing.manage'),
  'ancien admin : meme niveau billing.manage qu un gerant ordinaire (decision G.f)');

-- 22-24. Invitations : corps du lot 4 A intact, controle de l'invitant garde
select is((select md5(prosrc) from pg_catalog.pg_proc
            where oid = to_regprocedure('public.accept_invitation_membership(uuid,uuid,text)')),
  :'empreinte_avant', 'accept_invitation_membership non redefinie par MIG5');
select is(public.accept_invitation_membership('d5000000-0000-4000-8000-000000000302',
            'd5000000-0000-4000-8000-000000000108', 'Invite 2') ->> 'error',
  'INVITER_NOT_ALLOWED', 'invitant sans team.manage : refuse');
select is(public.accept_invitation_membership('d5000000-0000-4000-8000-000000000301',
            'd5000000-0000-4000-8000-000000000107', 'Invite') ->> 'tenantSlug',
  'mig5-a', 'temoin : invitation par un proprietaire acceptee (empreinte seule)');

-- 25. Lien d'invitation accepte par empreinte seule
select is(public.accept_link_invitation('hmig5-303', 'd5000000-0000-4000-8000-000000000108',
            'invite2@mig5.test', null, null) ->> 'tenantSlug',
  'mig5-b', 'lien d invitation accepte par token_hash seul');

-- 26-29. Suppression de compte (corps K7.13 garde, trace comprise)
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

-- M2 apres MIG5 : la ligne revoquee ne peut plus etre reactivee sans poste ni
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

-- F4 : chaque fonction reposee fixe un search_path vide ou termine par pg_temp.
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

-- Plafond de sieges B75 sans `role` : l'ancien admin ({manager}) compte au
-- personnel (decision G.a, comme le code de la PR C), le proprietaire au siege
-- d'administrateur, une ligne de plateforme a aucun des deux.
select is(array[private.famille_siege('{manager}', false), private.famille_siege('{owner}', true),
                private.famille_siege('{}', true)],
  array['staff', 'admin', null], 'famille_siege sans role : gerant personnel, proprietaire admin, plateforme hors compte');
select hasnt_function('private', 'famille_siege', array['text[]', 'text'],
  'l ancienne famille_siege(postes, role) est supprimee');

-- 30. Inscription
select public.provision_signup_tenant('mig5-c', 'MIG5 C', 'starter',
         'd5000000-0000-4000-8000-000000000109', 'gerant@mig5.test', 'Gerant', null) ->> 'tenantId' as tenant_c \gset
select is((select postes from public.admin_users where tenant_id = :'tenant_c'::uuid),
  '{owner}'::text[], 'provision_signup_tenant cree un proprietaire {owner}');

-- 31. Elevation refusee
select set_config('request.jwt.claims',
  '{"sub":"d5000000-0000-4000-8000-000000000101","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$update public.admin_users set is_super_admin = true
                    where id = 'd5000000-0000-4000-8000-000000000201'$$,
  '42501', null, 'un proprietaire ne se donne pas le drapeau de plateforme');

-- F4 : un appelant dont la seule ligne drapeau est INACTIVE n'eleve personne.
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

-- Regressions M2 (decision du proprietaire) : un operateur REVOQUE est un
-- compte ordinaire, il n'est plus protege contre la suppression de son compte.
select set_config('request.jwt.claims',
  '{"sub":"d5000000-0000-4000-8000-000000000105","role":"authenticated","aal":"aal1"}', true);
select is(public.delete_my_account(), 'deleted',
  'operateur revoque (drapeau faux) : compte ordinaire, suppression acceptee');
select set_config('request.jwt.claims', '', true);

-- ---------------------------------------------------------------------------
-- C2 (contre-audit PR #570) : le RETOUR ARRIERE est joue par la CI.
-- Ordre : MIG5 (deja appliquee ci-dessus) -> retour arriere -> MIG5 a nouveau,
-- le tout dans la transaction de ce test (annulee a la fin). Le retour porte
-- son propre controle d'empreintes et de transaction unique : s'il echoue, la
-- transaction est en echec et TOUTES les assertions suivantes echouent, le plan
-- n'est pas atteint (jamais un faux vert).
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '', true);
select set_config('request.jwt.claim.role', '', true);

-- Empreinte d'ensemble des onze corps posees par MIG5, pour comparer au second passage.
select md5(string_agg(md5(p.prosrc), ',' order by s.ord)) as empreinte_post_mig5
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

\ir ../../retour-arriere/A_DATER_retrait_admin_et_colonne_role.sql

-- Colonnes revenues
select has_column('public', 'admin_users', 'role', 'retour : admin_users.role est revenue');
select has_column('public', 'invitations', 'role', 'retour : invitations.role est revenue');
select has_column('public', 'invitations', 'token', 'retour : invitations.token est revenue');
select is((select count(*)::int from public.invitations where token is not null), 0,
  'retour : invitations.token revient VIDE (les jetons en clair ne sont pas restaures)');

-- Corps restaures par empreinte (les onze valeurs d'avant MIG5, gardes 0.d de MIG5)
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

-- Colonnes `role` recalculees depuis `postes`
select is((select role from public.admin_users where id = 'd5000000-0000-4000-8000-000000000207'),
  'cashier', 'retour : role recalcule depuis postes {cashier,waiter}');
select is((select role from public.admin_users where id = 'd5000000-0000-4000-8000-000000000202'),
  'manager', 'retour : l ancien admin revient gerant (l ancienne valeur admin ne revient pas)');
select is((select role from public.admin_users where id = 'd5000000-0000-4000-8000-000000000204'),
  'super_admin', 'retour : une ligne de plateforme sans poste revient super_admin');

-- Droits et synchronisation
select is(has_column_privilege('authenticated', 'public.invitations', 'role', 'SELECT'), true,
  'retour : authenticated relit invitations.role (droit d origine)');
select is(has_function_privilege('authenticated', 'public.prevent_super_admin_elevation()', 'EXECUTE'),
  false, 'retour : authenticated ne peut pas executer prevent_super_admin_elevation');
select is(has_function_privilege('service_role', 'public.prevent_super_admin_elevation()', 'EXECUTE'),
  true, 'retour : service_role garde EXECUTE sur prevent_super_admin_elevation');
select has_trigger('public', 'admin_users', 'aa_admin_users_sync_postes',
  'retour : le declencheur de synchronisation admin_users est recree');

-- MIG5 de nouveau : le cycle est rejouable et converge vers le meme etat
\ir ../../migrations-differees/A_DATER_retrait_admin_et_colonne_role.sql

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
  :'empreinte_post_mig5', 'MIG5 rejouee : les onze corps egalent ceux du premier passage');
select hasnt_function('private', 'famille_siege', array['text[]', 'text'],
  'MIG5 rejouee : famille_siege(postes, role) de nouveau supprimee');
select is(has_function_privilege('authenticated', 'public.prevent_super_admin_elevation()', 'EXECUTE'),
  false, 'MIG5 rejouee : authenticated sans EXECUTE sur prevent_super_admin_elevation');
select is(has_function_privilege('service_role', 'public.prevent_super_admin_elevation()', 'EXECUTE'),
  true, 'MIG5 rejouee : service_role garde EXECUTE');
select has_column('public', 'invitations', 'token_hash', 'MIG5 rejouee : token_hash presente');

select * from finish();
rollback;
