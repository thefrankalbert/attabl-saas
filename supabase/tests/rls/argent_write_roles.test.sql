-- Les ECRITURES D ARGENT exigent un ROLE, pas seulement l appartenance.
--
-- Suite de catalogue_write_roles.test.sql, pour les quatre tables ou le defaut
-- touche l argent. Mesure avant correction (2026-11-07), avec la seule cle anon
-- et le compte d un employe de role `waiter`:
--
--   marquer une commande PAYEE sans ligne de paiement => POSSIBLE
--   changer le TOTAL d une commande                    => POSSIBLE
--   mettre la TVA du restaurant a zero                 => POSSIBLE
--   SUPPRIMER une commande                             => POSSIBLE
--
-- Marquer payee sans ligne au ledger fait disparaitre une recette: la
-- comptabilite ne voit plus l encaissement, mais la commande est servie.
--
-- CE QUE CE TEST PROTEGE AUSSI (et c est la moitie du travail): le gerant doit
-- continuer a encaisser et a corriger une commande. Une policy trop serree
-- couperait le service en salle. Les taxes, elles, relevent de `settings.edit`
-- depuis 20261124110000 (audit B103). Depuis le lot 1 des roles le gerant detient
-- `settings.edit` par defaut: il les change, sauf si le proprietaire le lui retire.
--
-- Execution: psql "$LOCAL_DB" -f supabase/tests/rls/argent_write_roles.test.sql

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(14);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values
  ('c1111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'gerant.argent@test.local', 'x', now(), now()),
  ('c2222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'serveur.argent@test.local', 'x', now(), now());

insert into public.tenants (id, slug, name, is_active, tax_rate)
values ('c3333333-3333-3333-3333-333333333333', 'tenant-argent-roles', 'Tenant Argent', true, 18);

insert into public.admin_users (id, tenant_id, user_id, email, postes, is_active)
values
  (gen_random_uuid(), 'c3333333-3333-3333-3333-333333333333',
   'c1111111-1111-1111-1111-111111111111', 'gerant.argent@test.local', array['manager'], true),
  (gen_random_uuid(), 'c3333333-3333-3333-3333-333333333333',
   'c2222222-2222-2222-2222-222222222222', 'serveur.argent@test.local', array['waiter'], true);

insert into public.orders (id, tenant_id, order_number, status, payment_status, subtotal, total)
values ('c4444444-4444-4444-4444-444444444444', 'c3333333-3333-3333-3333-333333333333',
        'CMD-TEST-1', 'pending', 'pending', 29000, 29000);

insert into public.categories (id, tenant_id, name)
values ('c8888888-8888-8888-8888-888888888888', 'c3333333-3333-3333-3333-333333333333', 'Cat');
insert into public.menu_items (id, tenant_id, category_id, name, price)
values ('c7777777-7777-7777-7777-777777777777', 'c3333333-3333-3333-3333-333333333333',
        'c8888888-8888-8888-8888-888888888888', 'Plat', 29000);

-- Un SECOND restaurant, dont notre gerant n'est pas membre: c'est lui qui
-- prouve que le lien a la commande parente tient.
insert into public.tenants (id, slug, name, is_active)
values ('c5555555-5555-5555-5555-555555555555', 'tenant-argent-voisin', 'Voisin', true);
insert into public.orders (id, tenant_id, order_number, status, payment_status, subtotal, total)
values ('c6666666-6666-6666-6666-666666666666', 'c5555555-5555-5555-5555-555555555555',
        'CMD-VOISIN', 'pending', 'pending', 50000, 50000);

-- ===========================================================================
-- Le WAITER: il lit, il ne touche plus a l argent
-- ===========================================================================
-- RLS masque les lignes, elle ne leve pas d erreur sur un UPDATE ou un DELETE
-- sans correspondance: on assert sur l ETAT OBSERVE. Un INSERT refuse, lui,
-- leve bien 42501.
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2222222-2222-2222-2222-222222222222"}';

-- Depuis 20261109200000 le serveur detient orders.manage (il fait avancer les
-- commandes): la policy le laisse viser la ligne, et ce sont les declencheurs
-- qui refusent l'argent, en levant 42501 au lieu de masquer la ligne.
select throws_ok(
  $$update public.orders set payment_status = 'paid'
    where id = 'c4444444-4444-4444-4444-444444444444'$$,
  '42501',
  null,
  'argent: un waiter ne peut PAS marquer une commande payee'
);

select throws_ok(
  $$update public.orders set total = 1
    where id = 'c4444444-4444-4444-4444-444444444444'$$,
  '42501',
  null,
  'argent: un waiter ne peut PAS changer le total d une commande'
);

update public.tenants set tax_rate = 0 where id = 'c3333333-3333-3333-3333-333333333333';
select is(
  (select tax_rate::int from public.tenants where id = 'c3333333-3333-3333-3333-333333333333'),
  18,
  'argent: un waiter ne peut PAS mettre la TVA du restaurant a zero'
);

delete from public.orders where id = 'c4444444-4444-4444-4444-444444444444';
select is(
  (select count(*)::int from public.orders where id = 'c4444444-4444-4444-4444-444444444444'),
  1,
  'argent: un waiter ne peut PAS supprimer une commande'
);

select throws_ok(
  $$insert into public.payments (tenant_id, order_id, amount, method, status)
    values ('c3333333-3333-3333-3333-333333333333',
            'c4444444-4444-4444-4444-444444444444', 29000, 'cash', 'completed')$$,
  '42501',
  null,
  'argent: un waiter ne peut PAS ecrire au ledger des paiements'
);

-- Le serveur prend les commandes a la caisse (/api/orders/pos, client admin),
-- jamais par une insertion sous son propre jeton: depuis 20261109200000 la
-- policy INSERT exige orders.pay (section 8).
select throws_ok(
  $$insert into public.orders (tenant_id, order_number, subtotal, total)
    values ('c3333333-3333-3333-3333-333333333333', 'CMD-PIRATE', 1, 1)$$,
  '42501',
  null,
  'argent: un waiter ne peut PAS creer une commande en base directement'
);

-- Non-regression de LECTURE: le service a besoin de voir les commandes.
select is(
  (select count(*)::int from public.orders where id = 'c4444444-4444-4444-4444-444444444444'),
  1,
  'argent: un waiter LIT toujours les commandes de son restaurant'
);

-- ===========================================================================
-- Le MANAGER: il encaisse toujours
-- ===========================================================================
set local request.jwt.claims = '{"sub":"c1111111-1111-1111-1111-111111111111"}';

select lives_ok(
  $$insert into public.payments (tenant_id, order_id, amount, method, status)
    values ('c3333333-3333-3333-3333-333333333333',
            'c4444444-4444-4444-4444-444444444444', 29000, 'cash', 'completed')$$,
  'argent non-regression: un manager ecrit au ledger des paiements'
);

update public.orders set payment_status = 'paid'
 where id = 'c4444444-4444-4444-4444-444444444444';
select is(
  (select payment_status from public.orders where id = 'c4444444-4444-4444-4444-444444444444'),
  'paid',
  'argent non-regression: un manager marque la commande payee'
);

-- Depuis 20261124110000 (audit B103), la politique de `tenants` exige
-- `settings.edit`. Lot 1 des roles (conception B.4): le gerant le detient par
-- defaut, il change donc la TVA. Le refus (serveur, gerant a qui le
-- proprietaire le retire) est verrouille dans revue_lot_b2a.test.sql.
update public.tenants set tax_rate = 20 where id = 'c3333333-3333-3333-3333-333333333333';
select is(
  (select tax_rate::int from public.tenants where id = 'c3333333-3333-3333-3333-333333333333'),
  20,
  'argent: un manager (settings.edit par defaut) change la TVA du restaurant (B103)'
);

-- Depuis 20261124100200 (constat B150), plus aucun employe, gerant compris,
-- ne cree de commande par l'API directe: elles naissent au serveur
-- applicatif (create_order_with_items en service_role).
select throws_ok(
  $$insert into public.orders (tenant_id, order_number, subtotal, total)
    values ('c3333333-3333-3333-3333-333333333333', 'CMD-TEST-2', 5000, 5000)$$,
  '42501',
  null,
  'argent: un manager ne cree plus de commande par l API directe'
);

-- ===========================================================================
-- ISOLATION: on ne greffe pas une ligne sur la commande d un AUTRE restaurant
-- ===========================================================================
-- Les policies d'origine liaient la ligne a sa commande parente. Une premiere
-- version de la migration ne regardait que `order_items.tenant_id`, une colonne
-- que le CLIENT fournit: le declencheur ne la remplit que si elle est NULL
-- (BEFORE INSERT seulement), et aucune contrainte composite n'existe. Un gerant
-- pouvait donc declarer SON tenant en pointant la commande d'un autre.
select throws_ok(
  $$insert into public.order_items
      (tenant_id, order_id, menu_item_id, price_at_order, item_name)
    values ('c3333333-3333-3333-3333-333333333333',
            'c6666666-6666-6666-6666-666666666666',
            'c7777777-7777-7777-7777-777777777777', 1, 'Pirate')$$,
  '42501',
  null,
  'isolation: un manager ne greffe PAS une ligne sur la commande d un autre restaurant'
);

-- Et pas davantage sur SA commande (20261124100200): les articles naissent
-- avec la commande, au serveur applicatif.
select throws_ok(
  $$insert into public.order_items
      (tenant_id, order_id, menu_item_id, price_at_order, item_name)
    values ('c3333333-3333-3333-3333-333333333333',
            'c4444444-4444-4444-4444-444444444444',
            'c7777777-7777-7777-7777-777777777777', 29000, 'Plat')$$,
  '42501',
  null,
  'isolation: un manager n ajoute plus de ligne a SA commande par l API directe'
);

-- Parite avec l application: la permission RETIREE mord aussi en base.
reset role;
update public.admin_users
   set permission_overrides = '{"orders.take": false, "kitchen.track": false, "orders.cancel": false, "orders.discount": false, "orders.refund": false}'::jsonb
 where user_id = 'c1111111-1111-1111-1111-111111111111';

set local role authenticated;
set local request.jwt.claims = '{"sub":"c1111111-1111-1111-1111-111111111111"}';

update public.orders set total = 42 where id = 'c4444444-4444-4444-4444-444444444444';
select is(
  (select total::int from public.orders where id = 'c4444444-4444-4444-4444-444444444444'),
  29000,
  'parite: un manager dont orders.manage est RETIRE ne touche plus aux commandes'
);

select * from finish();
rollback;
