-- La garde d'ecriture doit HONORER les delegations du proprietaire, et ne rien
-- elargir en leur absence.
--
-- POURQUOI CE TEST EXISTE. `/api/permissions` accepte `admin`, `manager`,
-- `cashier`, `chef` et `waiter`: un proprietaire peut donc deleguer une
-- permission a ces cinq roles depuis l'interface du produit. Mais la premiere
-- version de `has_tenant_write_permission` (20261107100000) ne lisait les
-- surcharges QUE pour `admin` et `manager`, et seulement pour refuser
-- davantage. Mesure le 2026-11-07 sur l'etat alors servi: un chef a qui le
-- proprietaire venait d'accorder `inventory.edit` etait refuse par la base.
-- L'ecran disait oui, la base disait non, et sur un UPDATE la RLS ne leve
-- aucune erreur - elle masque la ligne. La delegation etait donc inoperante
-- pour les trois roles qu'elle est censee servir.
--
-- Les DEUX sens sont testes, et le second compte autant que le premier:
--   - une delegation explicite est honoree (correctif);
--   - SANS delegation, rien n'est elargi, et un refus explicite reste un refus
--     (non-regression: ce correctif ne doit ouvrir aucune ecriture que le
--     proprietaire n'a pas accordee lui-meme).
--
-- Execution: psql "$LOCAL_DB" -f supabase/tests/rls/garde_delegation.test.sql

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(11);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values
  ('d1111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'chef-delegue@test.local', 'x', now(), now()),
  ('d2222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'chef-simple@test.local', 'x', now(), now()),
  ('d3333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'serveur-simple@test.local', 'x', now(), now()),
  ('d4444444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'gerant-prive@test.local', 'x', now(), now());

insert into public.tenants (id, slug, name, is_active)
values ('d5555555-5555-5555-5555-555555555555', 'tenant-delegation', 'Tenant Delegation', true);

insert into public.admin_users (id, tenant_id, user_id, email, postes, is_active, permission_overrides)
values
  -- Chef a qui le proprietaire a accorde inventory.edit, par surcharge de ROLE.
  (gen_random_uuid(), 'd5555555-5555-5555-5555-555555555555',
   'd1111111-1111-1111-1111-111111111111', 'chef-delegue@test.local', array['chef'], true, null),
  -- Chef sans aucune delegation: temoin de non-elargissement.
  (gen_random_uuid(), 'd5555555-5555-5555-5555-555555555555',
   'd2222222-2222-2222-2222-222222222222', 'chef-simple@test.local', array['chef'], true, null),
  -- Serveur a qui le proprietaire a accorde menu.edit INDIVIDUELLEMENT.
  (gen_random_uuid(), 'd5555555-5555-5555-5555-555555555555',
   'd3333333-3333-3333-3333-333333333333', 'serveur-simple@test.local', array['waiter'], true,
   '{"menu.edit": true, "menu.price": true}'::jsonb),
  -- Gerant a qui le proprietaire a RETIRE inventory.edit.
  (gen_random_uuid(), 'd5555555-5555-5555-5555-555555555555',
   'd4444444-4444-4444-4444-444444444444', 'gerant-prive@test.local', array['manager'], true, null);

-- Reglages de POSTE pour ce tenant, tels que /api/permissions les ecrit.
-- NOTE: la surcharge porte sur le ROLE, donc elle s applique aux DEUX chefs.
-- C est pourquoi le temoin de non-elargissement utilise une permission
-- DIFFERENTE (orders.pay), que personne n a deleguee au chef. Depuis le lot 1
-- des roles le chef detient menu.edit par defaut: ce n est plus un temoin.
insert into public.poste_permissions (tenant_id, poste, permissions)
values
  ('d5555555-5555-5555-5555-555555555555', 'chef', '{"inventory.edit": true, "suppliers.manage": true}'::jsonb),
  ('d5555555-5555-5555-5555-555555555555', 'manager', '{"inventory.edit": false, "suppliers.manage": false}'::jsonb);

set local role authenticated;

-- ===========================================================================
-- La delegation est HONOREE
-- ===========================================================================
set local request.jwt.claims = '{"sub":"d1111111-1111-1111-1111-111111111111"}';
select ok(
  public.has_tenant_write_permission('d5555555-5555-5555-5555-555555555555', 'inventory.edit'),
  'delegation: un chef a qui le proprietaire accorde inventory.edit est AUTORISE'
);

set local request.jwt.claims = '{"sub":"d3333333-3333-3333-3333-333333333333"}';
select ok(
  public.has_tenant_write_permission('d5555555-5555-5555-5555-555555555555', 'menu.edit'),
  'delegation: un waiter avec une surcharge INDIVIDUELLE menu.edit est AUTORISE'
);

-- ===========================================================================
-- RIEN n'est elargi sans delegation
-- ===========================================================================
set local request.jwt.claims = '{"sub":"d2222222-2222-2222-2222-222222222222"}';
select ok(
  not public.has_tenant_write_permission('d5555555-5555-5555-5555-555555555555', 'orders.pay'),
  'non-elargissement: un chef sans delegation orders.pay reste REFUSE'
);

select ok(
  not public.has_tenant_write_permission('d5555555-5555-5555-5555-555555555555', 'settings.edit'),
  'non-elargissement: un chef sans delegation settings.edit reste REFUSE'
);

set local request.jwt.claims = '{"sub":"d3333333-3333-3333-3333-333333333333"}';
-- Depuis 20261109200000 le serveur detient orders.manage par defaut (il fait
-- avancer les commandes). Le droit qu'il n'a PAS sans delegation est l'argent.
select ok(
  not public.has_tenant_write_permission('d5555555-5555-5555-5555-555555555555', 'orders.pay'),
  'non-elargissement: un waiter sans delegation orders.pay reste REFUSE'
);

select ok(
  not public.has_tenant_write_permission('d5555555-5555-5555-5555-555555555555', 'inventory.edit'),
  'non-elargissement: un waiter sans delegation inventory.edit reste REFUSE'
);

-- ===========================================================================
-- Un RETRAIT explicite reste un retrait
-- ===========================================================================
set local request.jwt.claims = '{"sub":"d4444444-4444-4444-4444-444444444444"}';
select ok(
  not public.has_tenant_write_permission('d5555555-5555-5555-5555-555555555555', 'inventory.edit'),
  'retrait: un gerant a qui on RETIRE inventory.edit est REFUSE'
);

select ok(
  public.has_tenant_write_permission('d5555555-5555-5555-5555-555555555555', 'menu.edit'),
  'retrait: ce meme gerant garde menu.edit, non touchee'
);

-- ===========================================================================
-- Lire permission_overrides comme source d autorisation ne doit pas ouvrir
-- d escalade, et une valeur non booleenne ne doit rien accorder
-- ===========================================================================
-- Le serveur a `{"menu.edit": true}` en surcharge individuelle (assertion 2).
-- S il pouvait ECRIRE cette colonne sur sa propre ligne, il s accorderait
-- n importe quoi: la policy `Members update their own admin row` l autorise a
-- modifier SA ligne. Le verrou est au niveau des COLONNES
-- (20261128100000): `permission_overrides` n est pas dans la liste blanche
-- `GRANT UPDATE(colonne)` de `authenticated`.
set local request.jwt.claims = '{"sub":"d3333333-3333-3333-3333-333333333333"}';
select throws_ok(
  $$update public.admin_users set permission_overrides = '{"settings.edit": true}'::jsonb
    where user_id = 'd3333333-3333-3333-3333-333333333333'$$,
  '42501',
  null,
  'escalade: un waiter ne peut PAS ecrire son propre permission_overrides'
);

-- STRICT: seule la valeur booleenne `true` accorde, et la base refuse meme
-- d ENREGISTRER autre chose (contrainte sur `permission_overrides`). Tente en
-- tant que proprietaire de la base, puisque personne d autre ne peut ecrire
-- cette colonne - c est precisement ce que l assertion precedente prouve.
reset role;
select throws_ok(
  $$update public.admin_users
    set permission_overrides = '{"settings.edit": "oui"}'::jsonb
    where user_id = 'd2222222-2222-2222-2222-222222222222'$$,
  '23514',
  null,
  'stricte: une valeur non booleenne ("oui") est refusee a l ecriture'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"d2222222-2222-2222-2222-222222222222"}';
select ok(
  not public.has_tenant_write_permission('d5555555-5555-5555-5555-555555555555', 'settings.edit'),
  'stricte: une valeur non booleenne ("oui") n accorde RIEN'
);

select * from finish();
rollback;
