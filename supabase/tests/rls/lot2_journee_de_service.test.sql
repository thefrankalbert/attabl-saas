-- Lot 2 (decisions 5 et 7) : la journee de service de chaque restaurant,
-- calculee par la base.
--
-- POURQUOI CE TEST EXISTE. La politique de lecture de la caisse (L2-B) et les
-- ecrans des postes de caisse lisent la meme borne : private.journees_caisse()
-- et public.get_service_day_start(). Si la borne se trompe de fuseau, d'heure
-- de bascule ou de jour, la caisse perd ou gagne des heures de commandes. On
-- ne peut pas deplacer now() : on raisonne sur la borne rendue (inferieure ou
-- egale a now(), a moins de 24 heures, heure locale = heure reglee, minutes et
-- secondes nulles) et on la compare a une formule independante. "Juste avant"
-- et "juste apres" la bascule sont obtenus en reglant l'heure de bascule sur
-- l'heure locale courante (bascule passee il y a moins d'une heure) puis sur
-- l'heure suivante (bascule dans moins d'une heure, la borne recule de 23 h).
--
-- TEMOINS. Sans orders.pay en entier (chef, serveur a 'limited') : rien. Un
-- fuseau valide est accepte la ou un invalide est refuse.
--
-- Jeu commun : supabase/tests/lot2_jeu_commun.sql (la journee n'a pas besoin
-- de L2-B : ces fonctions sont dans L2-A).

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
\ir ../lot2_jeu_commun.sql

select plan(38);

-- Debut attendu, calcule SANS private.journees_caisse().
create function pg_temp.debut_attendu(p_tz text, p_heure int) returns timestamptz
language sql stable as $$
  select (((now() at time zone p_tz)::date
           - case when extract(hour from now() at time zone p_tz) < p_heure then 1 else 0 end)
          + make_interval(hours => p_heure)) at time zone p_tz;
$$;
-- Proprietes d'une borne : passee, a moins de 24 heures, pile a l'heure locale.
create function pg_temp.borne_coherente(p_borne timestamptz, p_tz text, p_heure int) returns boolean
language sql stable as $$
  select p_borne <= now()
     and p_borne > now() - interval '24 hours'
     and extract(hour from p_borne at time zone p_tz) = p_heure
     and extract(minute from p_borne at time zone p_tz) = 0
     and extract(second from p_borne at time zone p_tz) = 0;
$$;
grant execute on function pg_temp.debut_attendu(text, int), pg_temp.borne_coherente(timestamptz, text, int) to authenticated;

-- Un membre caissier dans A ET dans B (journee_caisse_min).
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values ('c2000000-0000-4000-8000-000000000141', '00000000-0000-0000-0000-000000000000', 'authenticated',
        'authenticated', 'lot2-41@test.local', 'x', now(), now());
insert into public.admin_users (id, tenant_id, user_id, email, full_name, postes, is_active) values
  ('c2000000-0000-4000-8000-000000000241', 'c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000141',
   'lot2-41@test.local', 'Caissier deux restaurants', array['cashier'], true),
  ('c2000000-0000-4000-8000-000000000242', 'c2000000-0000-4000-8000-00000000000b', 'c2000000-0000-4000-8000-000000000141',
   'lot2-41@test.local', 'Caissier deux restaurants', array['cashier'], true);

\set borne_a '((private.journees_caisse() ->> ''c2000000-0000-4000-8000-00000000000a'')::timestamptz)'

-- ===========================================================================
-- 1. Valeurs par defaut (decision 7, fuseau du pays par defaut)
-- ===========================================================================
select is((select column_default from information_schema.columns
            where table_schema = 'public' and table_name = 'tenants' and column_name = 'timezone'),
  '''Africa/Douala''::text', 'tenants.timezone : defaut Africa/Douala (pays par defaut : Cameroun)');
select is((select column_default from information_schema.columns
            where table_schema = 'public' and table_name = 'tenants' and column_name = 'service_day_start_hour'),
  '6', 'tenants.service_day_start_hour : defaut 6 (decision 7)');
select is((select format('%s %s %s', t.timezone, t.service_day_start_hour, c.column_default)
             from public.tenants t
             cross join information_schema.columns c
            where t.id = 'c2000000-0000-4000-8000-00000000000a'
              and c.table_schema = 'public' and c.table_name = 'tenants' and c.column_name = 'country'),
  'Africa/Douala 6 ''Cameroun''::text',
  'restaurant cree sans rien preciser : Africa/Douala, 6 h ; le pays par defaut est bien le Cameroun');
select is((select is_nullable from information_schema.columns
            where table_schema = 'public' and table_name = 'tenants' and column_name = 'timezone'),
  'NO', 'tenants.timezone n''est jamais nul');

-- ===========================================================================
-- 2. Deux fuseaux, heures 0, 6 et 4 (heure reglee a la main)
-- ===========================================================================
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106"}';
select is((select array_agg(k) from jsonb_object_keys(private.journees_caisse()) k),
  array['c2000000-0000-4000-8000-00000000000a'], 'caissier de A : une journee, celle de A seulement');
select is(:borne_a, pg_temp.debut_attendu('Africa/Douala', 6), 'Africa/Douala 6 h (defaut) : borne attendue');
select ok(pg_temp.borne_coherente(:borne_a, 'Africa/Douala', 6), 'Africa/Douala 6 h : borne passee, de moins de 24 h, a 06:00 locale');

reset role;
update public.tenants set service_day_start_hour = 0 where id = 'c2000000-0000-4000-8000-00000000000a';
set local role authenticated;
select is(:borne_a, pg_temp.debut_attendu('Africa/Douala', 0), 'Africa/Douala 0 h : borne attendue');
select ok(pg_temp.borne_coherente(:borne_a, 'Africa/Douala', 0), 'Africa/Douala 0 h : borne passee, de moins de 24 h, a minuit locale');

reset role;
update public.tenants set service_day_start_hour = 4 where id = 'c2000000-0000-4000-8000-00000000000a';
set local role authenticated;
select is(:borne_a, pg_temp.debut_attendu('Africa/Douala', 4), 'Africa/Douala 4 h (heure reglee) : borne attendue');
select ok(pg_temp.borne_coherente(:borne_a, 'Africa/Douala', 4), 'Africa/Douala 4 h : borne passee, de moins de 24 h, a 04:00 locale');

reset role;
update public.tenants set timezone = 'Africa/Abidjan', service_day_start_hour = 0 where id = 'c2000000-0000-4000-8000-00000000000a';
set local role authenticated;
select is(:borne_a, pg_temp.debut_attendu('Africa/Abidjan', 0), 'Africa/Abidjan 0 h : borne attendue');
select ok(pg_temp.borne_coherente(:borne_a, 'Africa/Abidjan', 0), 'Africa/Abidjan 0 h : borne passee, de moins de 24 h, a minuit locale');

reset role;
update public.tenants set service_day_start_hour = 6 where id = 'c2000000-0000-4000-8000-00000000000a';
set local role authenticated;
select is(:borne_a, pg_temp.debut_attendu('Africa/Abidjan', 6), 'Africa/Abidjan 6 h : borne attendue');
select ok(pg_temp.borne_coherente(:borne_a, 'Africa/Abidjan', 6), 'Africa/Abidjan 6 h : borne passee, de moins de 24 h, a 06:00 locale');

-- ===========================================================================
-- 3. Juste apres et juste avant la bascule, dans les deux fuseaux
-- ===========================================================================
-- Heure de bascule = heure locale courante : la journee vient de commencer
-- (moins d'une heure). Heure suivante : la bascule n'a pas encore eu lieu, la
-- journee en cours a commence il y a plus de 23 heures. La borne recule de
-- 23 heures exactement entre les deux reglages.
reset role;
create temp table bascule (tz text, juste_apres timestamptz, juste_avant timestamptz) on commit drop;
grant select, insert, update on bascule to authenticated;

update public.tenants
   set timezone = 'Africa/Douala',
       service_day_start_hour = extract(hour from now() at time zone 'Africa/Douala')::int
 where id = 'c2000000-0000-4000-8000-00000000000a';
set local role authenticated;
insert into bascule (tz, juste_apres) values ('Africa/Douala', :borne_a);
reset role;
update public.tenants
   set service_day_start_hour = (extract(hour from now() at time zone 'Africa/Douala')::int + 1) % 24
 where id = 'c2000000-0000-4000-8000-00000000000a';
set local role authenticated;
update bascule set juste_avant = :borne_a where tz = 'Africa/Douala';

reset role;
update public.tenants
   set timezone = 'Africa/Abidjan',
       service_day_start_hour = extract(hour from now() at time zone 'Africa/Abidjan')::int
 where id = 'c2000000-0000-4000-8000-00000000000a';
set local role authenticated;
insert into bascule (tz, juste_apres) values ('Africa/Abidjan', :borne_a);
reset role;
update public.tenants
   set service_day_start_hour = (extract(hour from now() at time zone 'Africa/Abidjan')::int + 1) % 24
 where id = 'c2000000-0000-4000-8000-00000000000a';
set local role authenticated;
update bascule set juste_avant = :borne_a where tz = 'Africa/Abidjan';

select ok((select now() - juste_apres >= interval '0' and now() - juste_apres < interval '1 hour' from bascule where tz = 'Africa/Douala'),
  'Africa/Douala, bascule juste passee : la journee a commence il y a moins d''une heure');
select ok((select now() - juste_avant >= interval '23 hours' and now() - juste_avant < interval '24 hours' from bascule where tz = 'Africa/Douala'),
  'Africa/Douala, bascule imminente : la journee en cours a commence il y a 23 a 24 heures');
select is((select juste_apres - juste_avant from bascule where tz = 'Africa/Douala'), interval '23 hours',
  'Africa/Douala : avancer l''heure de bascule d''une heure recule la borne de 23 heures');
select ok((select now() - juste_apres >= interval '0' and now() - juste_apres < interval '1 hour' from bascule where tz = 'Africa/Abidjan'),
  'Africa/Abidjan, bascule juste passee : la journee a commence il y a moins d''une heure');
select ok((select now() - juste_avant >= interval '23 hours' and now() - juste_avant < interval '24 hours' from bascule where tz = 'Africa/Abidjan'),
  'Africa/Abidjan, bascule imminente : la journee en cours a commence il y a 23 a 24 heures');
select is((select juste_apres - juste_avant from bascule where tz = 'Africa/Abidjan'), interval '23 hours',
  'Africa/Abidjan : avancer l''heure de bascule d''une heure recule la borne de 23 heures');
-- ===========================================================================
-- 4. get_service_day_start, et rien sans orders.pay en entier
-- ===========================================================================
reset role;
update public.tenants set timezone = 'Africa/Douala', service_day_start_hour = 6
 where id in ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-00000000000b');
set local role authenticated;
select is(public.get_service_day_start('c2000000-0000-4000-8000-00000000000a'), :borne_a,
  'get_service_day_start : la meme borne que journees_caisse, pour le caissier');
select is(public.get_service_day_start('c2000000-0000-4000-8000-00000000000b'), null,
  'get_service_day_start : NULL pour un restaurant dont il n''est pas membre');

set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000103"}';
select is(private.journees_caisse(), '{}'::jsonb, 'chef (sans orders.pay) : aucune journee');
select is(public.get_service_day_start('c2000000-0000-4000-8000-00000000000a'), null,
  'chef : get_service_day_start rend NULL');
select is(private.journee_caisse_min(), null, 'chef : journee_caisse_min rend NULL');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000111"}';
select is(private.journees_caisse(), '{}'::jsonb, 'serveur (orders.pay limited) : aucune journee');
select is(public.get_service_day_start('c2000000-0000-4000-8000-00000000000a'), null,
  'serveur (orders.pay limited) : get_service_day_start rend NULL');

-- ===========================================================================
-- 5. journee_caisse_min : la plus ancienne borne d'un membre de deux restaurants
-- ===========================================================================
-- A : Douala 6 h ; B : Abidjan, heure suivant l'heure locale courante (borne
-- d'il y a plus de 23 heures, donc la plus ancienne des deux).
reset role;
update public.tenants
   set timezone = 'Africa/Abidjan',
       service_day_start_hour = (extract(hour from now() at time zone 'Africa/Abidjan')::int + 1) % 24
 where id = 'c2000000-0000-4000-8000-00000000000b';
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000141"}';
select is((select count(*) from jsonb_object_keys(private.journees_caisse())), 2::bigint,
  'caissier de A et de B : deux journees');
select is(private.journee_caisse_min(),
  least((private.journees_caisse() ->> 'c2000000-0000-4000-8000-00000000000a')::timestamptz,
        (private.journees_caisse() ->> 'c2000000-0000-4000-8000-00000000000b')::timestamptz),
  'journee_caisse_min : la plus ancienne des deux bornes');
select is(private.journee_caisse_min(),
  pg_temp.debut_attendu('Africa/Abidjan', (extract(hour from now() at time zone 'Africa/Abidjan')::int + 1) % 24),
  'journee_caisse_min : c''est bien la borne de B, calculee independamment');

-- ===========================================================================
-- 6. Fuseau et heure invalides refuses a l'ecriture
-- ===========================================================================
-- Le declencheur trg_tenants_fuseau_valide appelle public.assert_valid_timezone.
-- D'abord sans la question des droits (superutilisateur), puis sous le jeton
-- du proprietaire, qui a settings.edit et le droit de colonne UPDATE (timezone).
-- Le declencheur est SECURITY DEFINER : assert_valid_timezone n'est executable
-- que par service_role, et sans cela toute ecriture de timezone par un membre
-- levait 42501, fuseau valide compris (defaut trouve par ce test, corrige).
reset role;
select throws_ok($$update public.tenants set timezone = 'Mars/Olympus' where id = 'c2000000-0000-4000-8000-00000000000a'$$,
  '22023', null, 'declencheur : un fuseau inconnu est refuse (22023)');
select lives_ok($$update public.tenants set timezone = 'Africa/Abidjan' where id = 'c2000000-0000-4000-8000-00000000000a'$$,
  'temoin declencheur : un fuseau valide passe');

set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000101"}';
select throws_ok($$update public.tenants set timezone = 'Mars/Olympus' where id = 'c2000000-0000-4000-8000-00000000000a'$$,
  '22023', null, 'proprietaire : un fuseau inconnu est refuse (22023)');
select lives_ok($$update public.tenants set timezone = 'Africa/Ouagadougou' where id = 'c2000000-0000-4000-8000-00000000000a'$$,
  'temoin : le proprietaire enregistre un fuseau valide');
select lives_ok($$update public.tenants set service_day_start_hour = 4 where id = 'c2000000-0000-4000-8000-00000000000a'$$,
  'le proprietaire regle l''heure de bascule a 4 h');
select throws_ok($$update public.tenants set service_day_start_hour = 24 where id = 'c2000000-0000-4000-8000-00000000000a'$$,
  '23514', null, 'proprietaire : une heure de bascule hors de 0 a 23 est refusee');
reset role;
select is((select service_day_start_hour from public.tenants where id = 'c2000000-0000-4000-8000-00000000000a'),
  4::smallint, 'apres le refus : l''heure reglee (4) est gardee');

select * from finish();
rollback;
