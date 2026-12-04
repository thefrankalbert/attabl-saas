-- Un numero de commande ne se reutilise JAMAIS, meme apres suppression.
--
-- Ce que ce test prouve, et qu'aucun test applicatif ne peut prouver: la
-- sequence vit dans la base. Un test a Supabase simule verifierait seulement que
-- notre code appelle la bonne fonction, pas que la fonction ne rend jamais deux
-- fois le meme numero.
--
-- LE DEFAUT VERROUILLE ICI. `next_order_number` calculait le prochain numero par
-- un MAX sur `orders`. Supprimer la derniere commande du jour - un geste offert
-- par l'interface admin - faisait retomber le MAX, et la commande suivante
-- reprenait le numero libere: deux tickets imprimes avec le MEME numero, dont un
-- qui n'existe plus en base. L'index unique ne l'empechait pas, puisque la ligne
-- d'origine avait disparu.
--
-- Mesure en production avant correction (2026-11-07): aucun trou, aucun doublon
-- sur 732 commandes. Le defaut etait donc LATENT - on corrige avant l'incident.
--
-- Execution: psql "$LOCAL_DB" -f supabase/tests/rls/numerotation_commandes.test.sql

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(14);

insert into public.tenants (id, slug, name, is_active, currency, subscription_status)
values ('bbbb1111-0000-0000-0000-00000000000a', 'numerotation', 'Resto Numero', true, 'XOF', 'active');

-- Lot commandes (20261204100400): le numero porte la date LOCALE de la
-- journee de service du restaurant (fuseau, heure de debut), plus le jour UTC.
create temp table attendu on commit drop as
select to_char((private.debut_journee_service(t.id, now()) at time zone t.timezone)::date, 'YYYYMMDD') as jour,
       (private.debut_journee_service(t.id, now()) at time zone t.timezone)::date as date_jour
  from public.tenants t where t.id = 'bbbb1111-0000-0000-0000-00000000000a';

-- ===========================================================================
-- La sequence avance, et chaque numero est unique
-- ===========================================================================
select is(
  public.next_order_number('bbbb1111-0000-0000-0000-00000000000a'),
  'CMD-' || (select jour from attendu) || '-001',
  'le premier numero de la journee est 001');

select is(
  public.next_order_number('bbbb1111-0000-0000-0000-00000000000a'),
  'CMD-' || (select jour from attendu) || '-002',
  'le numero suivant est 002, sans lire la table des commandes');

-- ===========================================================================
-- LE CONSTAT: supprimer une commande ne libere pas son numero
-- ===========================================================================
insert into public.orders (tenant_id, order_number, status, payment_status, subtotal, total)
values ('bbbb1111-0000-0000-0000-00000000000a',
        'CMD-' || (select jour from attendu) || '-002',
        'pending', 'pending', 5000, 5000);

delete from public.orders
 where tenant_id = 'bbbb1111-0000-0000-0000-00000000000a';

select is(
  public.next_order_number('bbbb1111-0000-0000-0000-00000000000a'),
  'CMD-' || (select jour from attendu) || '-003',
  'apres suppression de TOUTES les commandes, la sequence continue a 003');

-- Et le compteur lui-meme n'a pas bouge vers le bas.
select is(
  (select dernier from public.order_number_counters
    where tenant_id = 'bbbb1111-0000-0000-0000-00000000000a'
      and jour = (select date_jour from attendu)),
  3,
  'le compteur ne redescend pas');

-- ===========================================================================
-- Journee de service: avant l'heure de debut, et autour de minuit UTC
-- ===========================================================================
-- Temoin "avant l'heure de debut": la journee commence dans une heure (heure
-- locale + 1). La commande appartient donc a la journee de la VEILLE (sauf a
-- 23 h locales, ou l'heure suivante est minuit: la journee commence alors a
-- 00 h et c'est aujourd'hui).
insert into public.tenants (id, slug, name, is_active, currency, subscription_status, timezone, service_day_start_hour)
values ('bbbb1111-0000-0000-0000-00000000000b', 'numerotation-b', 'Resto Numero B', true, 'XOF', 'active',
        'Africa/Douala', ((extract(hour from now() at time zone 'Africa/Douala')::int + 1) % 24));
select ok(
  extract(hour from now() at time zone 'Africa/Douala') = 23
  or public.next_order_number('bbbb1111-0000-0000-0000-00000000000b')
     = 'CMD-' || to_char((now() at time zone 'Africa/Douala')::date - 1, 'YYYYMMDD') || '-001',
  'avant l heure de debut de service, le numero porte la date de la veille');

-- Autour de minuit UTC, sur des instants fixes (la formule que la numerotation
-- applique a now()): Douala (UTC+1), journee a 00 h.
update public.tenants set service_day_start_hour = 0, timezone = 'Africa/Douala'
 where id = 'bbbb1111-0000-0000-0000-00000000000b';
select is(
  (private.debut_journee_service('bbbb1111-0000-0000-0000-00000000000b', '2026-12-04 23:30+00')
     at time zone 'Africa/Douala')::date,
  '2026-12-05'::date,
  'minuit UTC: 23 h 30 UTC = 00 h 30 a Douala, la journee locale est deja le 5');
select is(
  (private.debut_journee_service('bbbb1111-0000-0000-0000-00000000000b', '2026-12-04 22:30+00')
     at time zone 'Africa/Douala')::date,
  '2026-12-04'::date,
  'temoin: 22 h 30 UTC = 23 h 30 a Douala, encore le 4');
-- Et la numerotation suit bien cette formule a l'instant present.
select is(
  public.next_order_number('bbbb1111-0000-0000-0000-00000000000b'),
  'CMD-' || to_char((private.debut_journee_service('bbbb1111-0000-0000-0000-00000000000b', now())
                      at time zone 'Africa/Douala')::date, 'YYYYMMDD') || '-001',
  'la numerotation applique la journee de service du restaurant');

-- ===========================================================================
-- Un restaurant inconnu n obtient pas de numero
-- ===========================================================================
-- Sans ce controle, la fonction etant executable par `anon`, n'importe qui
-- pourrait faire monter le compteur d'un identifiant invente.
select throws_ok(
  $q$ select public.next_order_number('bbbb1111-0000-0000-0000-0000000000ff') $q$,
  '23503',
  null,
  'un identifiant de restaurant inconnu est refuse');

-- ===========================================================================
-- Le compteur est hors de portee des clients
-- ===========================================================================
-- RLS active SANS policy, et droits retires: ni lecture ni ecriture par
-- PostgREST. Seule la fonction SECURITY DEFINER y touche.
set local role authenticated;
set local request.jwt.claims = '{"sub":"bbbb1111-0000-0000-0000-0000000000aa"}';

select throws_ok(
  $q$ select count(*) from public.order_number_counters $q$,
  '42501',
  null,
  'un utilisateur connecte ne peut pas LIRE le compteur');

select throws_ok(
  $q$ update public.order_number_counters set dernier = 0 $q$,
  '42501',
  null,
  'un utilisateur connecte ne peut pas ECRIRE dans le compteur');

reset role;

-- ===========================================================================
-- LES DROITS: service_role SEULEMENT
-- ===========================================================================
-- L'ancienne fonction etait executable par `anon` et `authenticated`. Ces trois
-- assertions figent le resserrage: une PR qui rendrait les droits a un role
-- client les ferait tomber. Verifie chemin par chemin avant de resserrer: les
-- trois routes qui creent une commande passent toutes par service_role, et les
-- deux composants navigateur n'appellent que des lectures.
select is(
  has_function_privilege('anon', 'public.next_order_number(uuid)', 'execute'),
  false,
  'droits: anon ne peut PLUS appeler la numerotation');

select is(
  has_function_privilege('authenticated', 'public.next_order_number(uuid)', 'execute'),
  false,
  'droits: authenticated ne peut PLUS appeler la numerotation');

-- NON-REGRESSION, et elle compte autant: c'est le role par lequel passent les
-- trois routes de creation de commande. Sans elle, revoquer tout le monde
-- passerait le test.
select is(
  has_function_privilege('service_role', 'public.next_order_number(uuid)', 'execute'),
  true,
  'droits non-regression: service_role appelle toujours la numerotation');

select * from finish();
rollback;
