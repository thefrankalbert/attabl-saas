-- Privileges EXECUTE de chaque fonction du lot 1 des roles, pour anon,
-- authenticated et service_role, compares a un tableau d'attendus.
--
-- POURQUOI CE TEST EXISTE. Deux erreurs opposees, toutes deux deja rencontrees
-- dans ce depot :
--   - une fonction d'aide de RLS SANS EXECUTE pour `authenticated` casse toutes
--     les politiques qui l'appellent ("permission denied for function") ;
--   - une fonction interne AVEC EXECUTE pour `anon` devient un point d'entree
--     de l'API (`/rest/v1/rpc/...`), par exemple pour lire la matrice.
-- Et `REVOKE ... FROM PUBLIC` ne suffit pas a s'en assurer : les privileges
-- par defaut du schema (`ALTER DEFAULT PRIVILEGES ... GRANT ALL ON FUNCTIONS
-- TO anon, authenticated`) redonnent EXECUTE a la creation, et ils different
-- entre la production, la CI et un banc local. On ne suppose donc rien : on
-- mesure l'etat de CHAQUE fonction, schema `private` compris.
--
-- TEMOIN. Le tableau contient des attendus "oui" et des attendus "non" : une
-- verification qui rendrait toujours la meme reponse echouerait sur l'une des
-- deux moities. Le test verifie aussi qu'il a bien lu ses 18 fonctions (aucune
-- signature mal ecrite, qui ferait disparaitre une ligne).
--
-- Execution: scripts/run-pgtap.sh, ou psql "$LOCAL_DB" -f ce fichier.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(117);

-- signature, anon, authenticated, service_role
create temp table attendus (signature text, anon boolean, authenticated boolean, service_role boolean) on commit drop;
insert into attendus values
  -- Aides de RLS : appelees par des politiques, sous le role de l'appelant.
  -- Les trois premieres ne sont plus executables par anon en production
  -- depuis le 09/12 (20261212090000, alignement du depot sur la production).
  ('public.tenant_permission_level(uuid, text)',        false, true,  true),
  ('public.tenants_avec_droit(text, text)',             false, true,  true),
  ('public.is_tenant_owner(uuid)',                      false, true,  true),
  ('public.has_tenant_write_permission(uuid, text)',    true,  true,  true),
  ('public.has_tenant_money_permission(uuid)',          true,  true,  true),
  ('public.has_tenant_floor_permission(uuid)',          true,  true,  true),
  -- Appelee par un CHECK, sous le role de l'appelant.
  ('private.droits_valides(jsonb)',                     false, true,  true),
  -- Internes : appelees seulement depuis des fonctions SECURITY DEFINER.
  ('private.codes_droits()',                            false, false, false),
  ('private.matrice_postes()',                          false, false, false),
  ('private.postes_depuis_role(text)',                  false, false, false),
  ('private.role_depuis_postes(text[])',                false, false, false),
  ('private.postes_normalises(text[])',                 false, false, false),
  ('private.droits_hors_catalogue()',                   false, false, false),
  -- Fonctions de declencheur : jamais appelables en direct.
  ('private.sync_postes_admin_users()',                 false, false, false),
  ('private.sync_postes_invitations()',                 false, false, false),
  ('private.garder_proprietaire()',                     false, false, false),
  ('public.garder_prix_carte()',                        false, false, false),
  ('public.garder_statut_cuisine()',                    false, false, false);

select is((select count(*)::int from attendus a where to_regprocedure(a.signature) is not null), 18,
  'temoin: les 18 fonctions du tableau existent (aucune signature fausse)');
select ok((select count(*) filter (where a.authenticated) > 0 and count(*) filter (where not a.authenticated) > 0
           from attendus a), 'temoin: le tableau porte des attendus oui ET non');

select is(has_function_privilege('anon', a.signature, 'EXECUTE'), a.anon,
          a.signature || ' : anon ' || case when a.anon then 'execute' else 'n execute PAS' end)
from attendus a order by a.signature;
select is(has_function_privilege('authenticated', a.signature, 'EXECUTE'), a.authenticated,
          a.signature || ' : authenticated ' || case when a.authenticated then 'execute' else 'n execute PAS' end)
from attendus a order by a.signature;
select is(has_function_privilege('service_role', a.signature, 'EXECUTE'), a.service_role,
          a.signature || ' : service_role ' || case when a.service_role then 'execute' else 'n execute PAS' end)
from attendus a order by a.signature;

-- Aucune fonction CREEE par le lot 1 n'est executable par PUBLIC (les trois
-- gardes anterieures gardent leurs grants d'origine, hors de ce controle).
select is((select count(*)::int from attendus a
            join pg_proc p on p.oid = to_regprocedure(a.signature)
            cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
            where x.grantee = 0 and x.privilege_type = 'EXECUTE'
              and a.signature not like 'public.has_tenant_%'), 0,
  'aucune fonction nouvelle n est executable par PUBLIC');

-- Chaque fonction fixe son search_path (une fonction SECURITY DEFINER sans
-- search_path se detourne par un objet du meme nom dans un autre schema).
select is((select count(*)::int from attendus a
            join pg_proc p on p.oid = to_regprocedure(a.signature)
            where not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')), 0,
  'chaque fonction fixe son search_path');

-- Le mode de securite attendu : INVOKER pour les deux declencheurs qui lisent
-- current_user ou doivent subir la RLS de l'appelant, DEFINER pour les aides.
select is((select array_agg(a.signature order by a.signature) from attendus a
            join pg_proc p on p.oid = to_regprocedure(a.signature) where p.prosecdef),
  array['private.droits_valides(jsonb)',
        'private.garder_proprietaire()', 'private.sync_postes_admin_users()', 'private.sync_postes_invitations()',
        'public.has_tenant_floor_permission(uuid)', 'public.has_tenant_money_permission(uuid)',
        'public.has_tenant_write_permission(uuid, text)', 'public.is_tenant_owner(uuid)',
        'public.tenant_permission_level(uuid, text)', 'public.tenants_avec_droit(text, text)'],
  'SECURITY DEFINER : exactement ces dix fonctions (les deux declencheurs INVOKER n y sont pas)');

-- Effet reel, pas seulement le catalogue : anon n'appelle pas une fonction interne.
set local role anon;
select throws_ok('select private.matrice_postes()', '42501', null, 'anon: lire la matrice est refuse');
reset role;
set local role authenticated;
select throws_ok('select private.codes_droits()', '42501', null, 'authenticated: lire le catalogue interne est refuse');
select lives_ok($$select public.tenant_permission_level(gen_random_uuid(), 'menu.view')$$,
  'temoin: authenticated appelle bien une aide de RLS');
reset role;

-- ===========================================================================
-- LOT 2 des roles (L2-A) : meme mesure pour chaque fonction creee par L2-A
-- (conception-lot2 C.1, C.4, C.5, C.12). Tableau a part : les attendus du
-- lot 1 ci-dessus restent tels quels.
--   - aides des politiques de L2-B et des vues : authenticated et service_role ;
--   - get_my_sales : authenticated seul (elle lit auth.uid(), la cle de
--     service n'a pas de "ses ventes") ;
--   - fonctions de declencheur : personne.
-- ===========================================================================
create temp table attendus_lot2 (signature text, anon boolean, authenticated boolean, service_role boolean) on commit drop;
insert into attendus_lot2 values
  ('private.tenants_lecture_argent()',                 false, true,  true),
  ('private.tenants_caisse()',                         false, true,  true),
  ('private.tenants_salle()',                          false, true,  true),
  ('private.mes_lignes_membre()',                      false, true,  true),
  ('private.mes_tables_servies()',                     false, true,  true),
  ('private.journees_caisse()',                        false, true,  true),
  ('private.journee_caisse_min()',                     false, true,  true),
  ('private.montants_visibles(uuid)',                  false, true,  true),
  ('private.sans_prix(jsonb)',                         false, true,  true),
  ('public.get_service_day_start(uuid)',               false, true,  true),
  ('public.assert_tenant_reports_menu(uuid)',          false, true,  true),
  ('public.assert_tenant_business_reports_menu(uuid)', false, true,  true),
  ('public.get_my_sales(uuid, timestamp with time zone, timestamp with time zone)', false, true, false),
  ('private.valider_fuseau_restaurant()',              false, false, false),
  ('public.marquer_geste_caisse()',                    false, false, false),
  ('public.diffuser_commande_cuisine()',               false, false, false);

select is((select count(*)::int from attendus_lot2 a where to_regprocedure(a.signature) is not null), 16,
  'lot 2 temoin: les 16 fonctions du tableau existent (aucune signature fausse)');
select ok((select count(*) filter (where a.authenticated) > 0 and count(*) filter (where not a.authenticated) > 0
                  and count(*) filter (where a.service_role) > 0 and count(*) filter (where not a.service_role) > 0
           from attendus_lot2 a), 'lot 2 temoin: le tableau porte des attendus oui ET non');

select is(has_function_privilege('anon', a.signature, 'EXECUTE'), a.anon,
          'lot 2: ' || a.signature || ' : anon ' || case when a.anon then 'execute' else 'n execute PAS' end)
from attendus_lot2 a order by a.signature;
select is(has_function_privilege('authenticated', a.signature, 'EXECUTE'), a.authenticated,
          'lot 2: ' || a.signature || ' : authenticated ' || case when a.authenticated then 'execute' else 'n execute PAS' end)
from attendus_lot2 a order by a.signature;
select is(has_function_privilege('service_role', a.signature, 'EXECUTE'), a.service_role,
          'lot 2: ' || a.signature || ' : service_role ' || case when a.service_role then 'execute' else 'n execute PAS' end)
from attendus_lot2 a order by a.signature;

select is((select count(*)::int from attendus_lot2 a
            join pg_proc p on p.oid = to_regprocedure(a.signature)
            cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
            where x.grantee = 0 and x.privilege_type = 'EXECUTE'), 0,
  'lot 2: aucune fonction de L2-A n est executable par PUBLIC');
select is((select count(*)::int from attendus_lot2 a
            join pg_proc p on p.oid = to_regprocedure(a.signature)
            where not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')), 0,
  'lot 2: chaque fonction de L2-A fixe son search_path');
-- INVOKER voulu pour deux : sans_prix ne lit aucune table ; marquer_geste_caisse
-- lit current_user (une version DEFINER verrait toujours son proprietaire et ne
-- poserait jamais la marque). Le declencheur de fuseau est DEFINER : il appelle
-- assert_valid_timezone, executable par service_role seulement.
select is((select array_agg(a.signature order by a.signature) from attendus_lot2 a
            join pg_proc p on p.oid = to_regprocedure(a.signature) where p.prosecdef),
  array['private.journee_caisse_min()', 'private.journees_caisse()', 'private.mes_lignes_membre()',
        'private.mes_tables_servies()', 'private.montants_visibles(uuid)', 'private.tenants_caisse()',
        'private.tenants_lecture_argent()', 'private.tenants_salle()', 'private.valider_fuseau_restaurant()',
        'public.assert_tenant_business_reports_menu(uuid)', 'public.assert_tenant_reports_menu(uuid)',
        'public.diffuser_commande_cuisine()', 'public.get_my_sales(uuid, timestamp with time zone, timestamp with time zone)',
        'public.get_service_day_start(uuid)'],
  'lot 2: SECURITY DEFINER pour ces quatorze, INVOKER pour sans_prix et marquer_geste_caisse');

set local role authenticated;
select lives_ok('select private.journees_caisse()', 'lot 2 effet: authenticated appelle une aide des politiques');
select throws_ok('select public.marquer_geste_caisse()', '42501', null,
  'lot 2 effet: authenticated n appelle pas une fonction de declencheur');
reset role;

select * from finish();
rollback;
