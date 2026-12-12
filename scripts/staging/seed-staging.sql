-- Donnees FACTICES pour la base de test des previews (jamais de donnee de production).
--
-- Lance par scripts/staging/seed-staging.sh, qui cree d'abord les deux comptes
-- proprietaires (Supabase Auth) puis passe leurs identifiants ici:
--   psql -v proprio_bistro="<uuid>" -v proprio_grill="<uuid>" -f seed-staging.sql
--
-- Deux restaurants de demonstration:
--   staging-bistro : "Chez Awa (test)", carte de 3 categories / 9 plats, 8 tables
--   staging-grill  : "Le Grill du Fleuve (test)", carte minimale, 4 tables
-- Deux restaurants, c'est voulu: on peut verifier qu'un proprietaire ne voit
-- jamais les donnees de l'autre (isolation entre clients).
--
-- Rejouable: identifiants fixes + ON CONFLICT DO NOTHING. Aucun mot de passe ici.
\set ON_ERROR_STOP on
begin;

-- ------------------------------------------------------------------ tenants
insert into public.tenants (id, slug, name, description, primary_color, secondary_color,
                            subscription_plan, subscription_status, onboarding_completed,
                            establishment_type, city, country, currency, table_count,
                            is_active, tax_rate, enable_tax, service_charge_rate, enable_service_charge)
values
  ('5ec00000-0000-4000-8000-000000000001', 'staging-bistro', 'Chez Awa (test)',
   'Restaurant factice pour les previews.', '#1A1A2E', '#CCFF00',
   'business', 'active', true, 'restaurant', 'Ouagadougou', 'Burkina Faso', 'XOF', 8,
   true, 0, false, 0, false),
  ('5ec00000-0000-4000-8000-000000000002', 'staging-grill', 'Le Grill du Fleuve (test)',
   'Deuxieme restaurant factice, pour tester l''isolation.', '#1A1A2E', '#CCFF00',
   'business', 'active', true, 'restaurant', 'N''Djamena', 'Tchad', 'XAF', 4,
   true, 0, false, 0, false)
on conflict (id) do nothing;

-- ------------------------------------------------------- proprietaires (admin)
-- Seuls les `postes` portent les droits (la colonne `role` est retiree depuis MIG5).
insert into public.admin_users (id, user_id, tenant_id, email, full_name, postes, is_active, is_super_admin)
values
  ('5ec00000-0000-4000-8000-0000000000a1', :'proprio_bistro', '5ec00000-0000-4000-8000-000000000001',
   'proprietaire.bistro@example.com', 'Awa Test', array['owner'], true, false),
  ('5ec00000-0000-4000-8000-0000000000a2', :'proprio_grill', '5ec00000-0000-4000-8000-000000000002',
   'proprietaire.grill@example.com', 'Moussa Test', array['owner'], true, false)
on conflict (id) do nothing;

-- ------------------------------------------------------------ salles et tables
insert into public.venues (id, tenant_id, slug, name, type, is_active)
values
  ('5ec00000-0000-4000-8000-0000000000b1', '5ec00000-0000-4000-8000-000000000001', 'salle-principale', 'Salle Principale', 'restaurant', true),
  ('5ec00000-0000-4000-8000-0000000000b2', '5ec00000-0000-4000-8000-000000000002', 'salle-principale', 'Salle Principale', 'restaurant', true)
on conflict (id) do nothing;

insert into public.zones (id, venue_id, tenant_id, name, prefix, display_order)
values
  ('5ec00000-0000-4000-8000-0000000000c1', '5ec00000-0000-4000-8000-0000000000b1', '5ec00000-0000-4000-8000-000000000001', 'Salle', 'S', 0),
  ('5ec00000-0000-4000-8000-0000000000c2', '5ec00000-0000-4000-8000-0000000000b2', '5ec00000-0000-4000-8000-000000000002', 'Salle', 'S', 0)
on conflict (id) do nothing;

insert into public.tables (id, zone_id, tenant_id, table_number, display_name, capacity, is_active)
select ('5ec00000-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid,
       '5ec00000-0000-4000-8000-0000000000c1', '5ec00000-0000-4000-8000-000000000001',
       n::text, 'Salle ' || n, case when n <= 4 then 2 else 4 end, true
  from generate_series(1, 8) as n
on conflict (id) do nothing;

insert into public.tables (id, zone_id, tenant_id, table_number, display_name, capacity, is_active)
select ('5ec00000-0000-4000-8000-0000000002' || lpad(n::text, 2, '0'))::uuid,
       '5ec00000-0000-4000-8000-0000000000c2', '5ec00000-0000-4000-8000-000000000002',
       n::text, 'Salle ' || n, 4, true
  from generate_series(1, 4) as n
on conflict (id) do nothing;

-- ------------------------------------------------------------------ cartes
insert into public.menus (id, tenant_id, venue_id, name, slug, is_active, display_order)
values
  ('5ec00000-0000-4000-8000-0000000000d1', '5ec00000-0000-4000-8000-000000000001', '5ec00000-0000-4000-8000-0000000000b1', 'La Carte', 'carte-principale', true, 0),
  ('5ec00000-0000-4000-8000-0000000000d2', '5ec00000-0000-4000-8000-000000000002', '5ec00000-0000-4000-8000-0000000000b2', 'La Carte', 'carte-principale', true, 0)
on conflict (id) do nothing;

insert into public.categories (id, tenant_id, menu_id, name, display_order, is_active, preparation_zone)
values
  ('5ec00000-0000-4000-8000-0000000000e1', '5ec00000-0000-4000-8000-000000000001', '5ec00000-0000-4000-8000-0000000000d1', 'Entrees', 0, true, 'kitchen'),
  ('5ec00000-0000-4000-8000-0000000000e2', '5ec00000-0000-4000-8000-000000000001', '5ec00000-0000-4000-8000-0000000000d1', 'Plats', 1, true, 'kitchen'),
  ('5ec00000-0000-4000-8000-0000000000e3', '5ec00000-0000-4000-8000-000000000001', '5ec00000-0000-4000-8000-0000000000d1', 'Boissons', 2, true, 'bar'),
  ('5ec00000-0000-4000-8000-0000000000e4', '5ec00000-0000-4000-8000-000000000002', '5ec00000-0000-4000-8000-0000000000d2', 'Grillades', 0, true, 'kitchen')
on conflict (id) do nothing;

insert into public.menu_items (id, tenant_id, category_id, name, description, price, is_available, is_featured)
values
  ('5ec00000-0000-4000-8000-000000000f01', '5ec00000-0000-4000-8000-000000000001', '5ec00000-0000-4000-8000-0000000000e1', 'Salade de tomates', 'Tomates, oignons, vinaigrette maison.', 1500, true, false),
  ('5ec00000-0000-4000-8000-000000000f02', '5ec00000-0000-4000-8000-000000000001', '5ec00000-0000-4000-8000-0000000000e1', 'Beignets de haricots', 'Quatre beignets croustillants.', 1000, true, false),
  ('5ec00000-0000-4000-8000-000000000f03', '5ec00000-0000-4000-8000-000000000001', '5ec00000-0000-4000-8000-0000000000e1', 'Brochettes de boeuf', 'Trois brochettes, sauce pimentee.', 2500, true, true),
  ('5ec00000-0000-4000-8000-000000000f04', '5ec00000-0000-4000-8000-000000000001', '5ec00000-0000-4000-8000-0000000000e2', 'Poulet braise', 'Poulet braise, attieke ou frites.', 4500, true, true),
  ('5ec00000-0000-4000-8000-000000000f05', '5ec00000-0000-4000-8000-000000000001', '5ec00000-0000-4000-8000-0000000000e2', 'Tilapia grille', 'Poisson entier, alloco, piment.', 5000, true, false),
  ('5ec00000-0000-4000-8000-000000000f06', '5ec00000-0000-4000-8000-000000000001', '5ec00000-0000-4000-8000-0000000000e2', 'Riz sauce arachide', 'Riz blanc, sauce arachide, viande.', 3000, true, false),
  ('5ec00000-0000-4000-8000-000000000f07', '5ec00000-0000-4000-8000-000000000001', '5ec00000-0000-4000-8000-0000000000e3', 'Eau minerale 1,5 L', null, 800, true, false),
  ('5ec00000-0000-4000-8000-000000000f08', '5ec00000-0000-4000-8000-000000000001', '5ec00000-0000-4000-8000-0000000000e3', 'Jus de bissap', 'Fait maison, bien frais.', 1200, true, false),
  ('5ec00000-0000-4000-8000-000000000f09', '5ec00000-0000-4000-8000-000000000001', '5ec00000-0000-4000-8000-0000000000e3', 'Biere locale 65 cl', null, 1500, true, false),
  ('5ec00000-0000-4000-8000-000000000f11', '5ec00000-0000-4000-8000-000000000002', '5ec00000-0000-4000-8000-0000000000e4', 'Capitaine grille', 'Poisson du fleuve, sauce tomate.', 6000, true, true),
  ('5ec00000-0000-4000-8000-000000000f12', '5ec00000-0000-4000-8000-000000000002', '5ec00000-0000-4000-8000-0000000000e4', 'Cote de mouton', 'Grillee au feu de bois.', 5500, true, false)
on conflict (id) do nothing;

commit;
