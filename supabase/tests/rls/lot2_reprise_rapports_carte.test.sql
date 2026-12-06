-- Lot 2 des roles : reprise des reglages `reports.money` vers `reports.menu`
-- (conception-lot2 C.5, constats M5 et N12).
--
-- POURQUOI CE TEST EXISTE. Le lot 2 repointe les rapports de la carte sur un
-- nouveau droit, `reports.menu`. Une personne dont le proprietaire avait regle
-- `reports.money` doit garder le meme acces a la carte : `true` reste `true`,
-- un vrai refus reste un refus. Mais un `false` pose sur un CHEF ne retirait
-- rien (le chef n'a pas `reports.money` par defaut) : le recopier lui
-- retirerait les rapports de la carte que le cahier des charges lui donne
-- (N12). La reprise de L2-A est un bloc delimite ; ce test le REJOUE tel quel
-- (marqueurs @reprise-rapports) sur des lignes semees apres la migration.
--
-- CE QU'IL PROUVE, sur admin_users.permission_overrides,
-- invitations.permission_overrides et poste_permissions.permissions :
--   - reports.money true sans reports.menu   -> reports.menu true ;
--   - reports.money false sur un gerant      -> reports.menu false ;
--   - reports.money false sur un chef        -> RIEN n'est ecrit, et le chef
--     lit toujours get_top_items (temoin : un cuisinier est refuse, le gerant
--     restreint aussi) ;
--   - cle reports.menu deja presente         -> inchange ;
--   - aucune cle reports.money               -> inchange ;
--   - rejouer le bloc une seconde fois ne change plus rien.
--
-- Execution: scripts/run-pgtap.sh, ou psql "$LOCAL_DB" -f ce fichier depuis la
-- racine du depot (le bloc est lu dans la migration par un chemin relatif).

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
\ir ../lot2_jeu_commun.sql

select plan(22);

-- ---------------------------------------------------------------------------
-- Lignes a reprendre, en superutilisateur
-- ---------------------------------------------------------------------------
update public.admin_users au set permission_overrides = x.o
  from (values
    ('c2000000-0000-4000-8000-000000000201'::uuid, '{"reports.money": false}'::jsonb),                       -- owner
    ('c2000000-0000-4000-8000-000000000202'::uuid, '{"reports.money": false}'::jsonb),                       -- manager
    ('c2000000-0000-4000-8000-000000000203'::uuid, '{"reports.money": false}'::jsonb),                       -- chef
    ('c2000000-0000-4000-8000-000000000204'::uuid, '{"inventory.view": false}'::jsonb),                      -- cook
    ('c2000000-0000-4000-8000-000000000206'::uuid, '{"reports.money": true}'::jsonb),                        -- cashier
    ('c2000000-0000-4000-8000-000000000210'::uuid, '{"reports.money": true, "reports.menu": false}'::jsonb)  -- crew
  ) as x(id, o)
 where au.id = x.id;

insert into public.invitations (id, tenant_id, email, postes, invited_by, token_hash, expires_at, permission_overrides)
select x.id::uuid, 'c2000000-0000-4000-8000-00000000000a', 'reprise-' || x.n || '@test.local', array[x.poste],
       'c2000000-0000-4000-8000-000000000201', 'jeton-reprise-' || x.n, now() + interval '1 day', x.o::jsonb
  from (values
    (1, 'c2000000-0000-4000-8000-000000000701', 'manager', '{"reports.money": false}'),
    (2, 'c2000000-0000-4000-8000-000000000702', 'chef', '{"reports.money": false}'),
    (3, 'c2000000-0000-4000-8000-000000000703', 'waiter', '{"reports.money": true}'),
    (4, 'c2000000-0000-4000-8000-000000000704', 'cashier', '{"reports.money": true, "reports.menu": false}'),
    (5, 'c2000000-0000-4000-8000-000000000705', 'cook', '{"kitchen.track": false}')
  ) as x(n, id, poste, o);

insert into public.poste_permissions (tenant_id, poste, permissions)
select 'c2000000-0000-4000-8000-00000000000a', x.poste, x.o::jsonb
  from (values
    ('manager', '{"reports.money": false}'),
    ('chef', '{"reports.money": false}'),
    ('cashier', '{"reports.money": true}'),
    ('bartender', '{"reports.money": true, "reports.menu": false}'),
    ('cook', '{"kitchen.track": true}')
  ) as x(poste, o);

-- ---------------------------------------------------------------------------
-- Rejeu du bloc de la migration, tel quel
-- ---------------------------------------------------------------------------
\set bloc `sed -n '/@reprise-rapports:debut/,/@reprise-rapports:fin/p' supabase/migrations/20261128130000_lot2_a_lectures_argent_additif.sql`
:bloc

-- ===========================================================================
-- admin_users.permission_overrides
-- ===========================================================================
select is((select permission_overrides from public.admin_users where id = 'c2000000-0000-4000-8000-000000000206'),
  '{"reports.money": true, "reports.menu": true}'::jsonb,
  'membres: reports.money true sans reports.menu donne reports.menu true (caissier)');
select is((select permission_overrides from public.admin_users where id = 'c2000000-0000-4000-8000-000000000202'),
  '{"reports.money": false, "reports.menu": false}'::jsonb,
  'membres: reports.money false sur un gerant donne reports.menu false');
select is((select permission_overrides from public.admin_users where id = 'c2000000-0000-4000-8000-000000000201'),
  '{"reports.money": false, "reports.menu": false}'::jsonb,
  'membres: reports.money false sur un proprietaire donne reports.menu false');
select is((select permission_overrides from public.admin_users where id = 'c2000000-0000-4000-8000-000000000203'),
  '{"reports.money": false}'::jsonb,
  'membres: reports.money false sur un chef n ecrit RIEN (N12)');
select is((select permission_overrides from public.admin_users where id = 'c2000000-0000-4000-8000-000000000210'),
  '{"reports.money": true, "reports.menu": false}'::jsonb,
  'membres: cle reports.menu deja presente, inchangee (equipier)');
select is((select permission_overrides from public.admin_users where id = 'c2000000-0000-4000-8000-000000000204'),
  '{"inventory.view": false}'::jsonb,
  'membres: aucun reports.money, inchange (cuisinier)');

-- ===========================================================================
-- invitations.permission_overrides
-- ===========================================================================
select is((select permission_overrides from public.invitations where id = 'c2000000-0000-4000-8000-000000000703'),
  '{"reports.money": true, "reports.menu": true}'::jsonb,
  'invitations: reports.money true sans reports.menu donne reports.menu true (serveur)');
select is((select permission_overrides from public.invitations where id = 'c2000000-0000-4000-8000-000000000701'),
  '{"reports.money": false, "reports.menu": false}'::jsonb,
  'invitations: reports.money false sur un gerant donne reports.menu false');
select is((select permission_overrides from public.invitations where id = 'c2000000-0000-4000-8000-000000000702'),
  '{"reports.money": false}'::jsonb,
  'invitations: reports.money false sur un chef n ecrit RIEN (N12)');
select is((select permission_overrides from public.invitations where id = 'c2000000-0000-4000-8000-000000000704'),
  '{"reports.money": true, "reports.menu": false}'::jsonb,
  'invitations: cle reports.menu deja presente, inchangee');
select is((select permission_overrides from public.invitations where id = 'c2000000-0000-4000-8000-000000000705'),
  '{"kitchen.track": false}'::jsonb,
  'invitations: aucun reports.money, inchange');

-- ===========================================================================
-- poste_permissions.permissions
-- ===========================================================================
select is((select permissions from public.poste_permissions
            where tenant_id = 'c2000000-0000-4000-8000-00000000000a' and poste = 'cashier'),
  '{"reports.money": true, "reports.menu": true}'::jsonb,
  'postes: reports.money true sans reports.menu donne reports.menu true (caissier)');
select is((select permissions from public.poste_permissions
            where tenant_id = 'c2000000-0000-4000-8000-00000000000a' and poste = 'manager'),
  '{"reports.money": false, "reports.menu": false}'::jsonb,
  'postes: reports.money false sur le poste gerant donne reports.menu false');
select is((select permissions from public.poste_permissions
            where tenant_id = 'c2000000-0000-4000-8000-00000000000a' and poste = 'chef'),
  '{"reports.money": false}'::jsonb,
  'postes: reports.money false sur le poste chef n ecrit RIEN (N12)');
select is((select permissions from public.poste_permissions
            where tenant_id = 'c2000000-0000-4000-8000-00000000000a' and poste = 'bartender'),
  '{"reports.money": true, "reports.menu": false}'::jsonb,
  'postes: cle reports.menu deja presente, inchangee (barman)');
select is((select permissions from public.poste_permissions
            where tenant_id = 'c2000000-0000-4000-8000-00000000000a' and poste = 'cook'),
  '{"kitchen.track": true}'::jsonb,
  'postes: aucun reports.money, inchange (cuisinier)');

-- ===========================================================================
-- Effet reel : le chef garde la carte, le refus du gerant tient
-- ===========================================================================
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000103"}';
select lives_ok(
  $$select * from public.get_top_items('c2000000-0000-4000-8000-00000000000a', now() - interval '1 day', now(), 10)$$,
  'effet: le chef (refus reports.money sur sa ligne ET sur son poste) lit toujours les rapports de la carte');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000104"}';
select throws_ok(
  $$select * from public.get_top_items('c2000000-0000-4000-8000-00000000000a', now() - interval '1 day', now(), 10)$$,
  '42501', null, 'temoin: un cuisinier est refuse par la meme requete');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000102"}';
select throws_ok(
  $$select * from public.get_top_items('c2000000-0000-4000-8000-00000000000a', now() - interval '1 day', now(), 10)$$,
  '42501', null, 'effet: le gerant restreint sur reports.money perd aussi la carte (restriction preservee)');
reset role;

-- ===========================================================================
-- Idempotence : un second rejeu ne change rien
-- ===========================================================================
create temp table l2rc_avant on commit drop as
select 'admin_users' as col, jsonb_object_agg(id::text, coalesce(permission_overrides, 'null'::jsonb)) as v
  from public.admin_users where tenant_id = 'c2000000-0000-4000-8000-00000000000a'
union all
select 'invitations', jsonb_object_agg(id::text, coalesce(permission_overrides, 'null'::jsonb))
  from public.invitations where tenant_id = 'c2000000-0000-4000-8000-00000000000a'
union all
select 'poste_permissions', jsonb_object_agg(poste, permissions)
  from public.poste_permissions where tenant_id = 'c2000000-0000-4000-8000-00000000000a';

:bloc

select is((select jsonb_object_agg(id::text, coalesce(permission_overrides, 'null'::jsonb))
             from public.admin_users where tenant_id = 'c2000000-0000-4000-8000-00000000000a'),
  (select v from l2rc_avant where col = 'admin_users'),
  'idempotence: second rejeu, admin_users inchange');
select is((select jsonb_object_agg(id::text, coalesce(permission_overrides, 'null'::jsonb))
             from public.invitations where tenant_id = 'c2000000-0000-4000-8000-00000000000a'),
  (select v from l2rc_avant where col = 'invitations'),
  'idempotence: second rejeu, invitations inchange');
select is((select jsonb_object_agg(poste, permissions)
             from public.poste_permissions where tenant_id = 'c2000000-0000-4000-8000-00000000000a'),
  (select v from l2rc_avant where col = 'poste_permissions'),
  'idempotence: second rejeu, poste_permissions inchange');

select * from finish();
rollback;
