-- Lot 2 (L2-A) : la journee de service lue par TOUS les ecrans, et la garde de
-- son reglage.
--
-- POURQUOI CE TEST EXISTE.
--   1. Chaque ecran avait son "aujourd'hui" : minuit de la tablette pour la
--      cuisine, minuit du restaurant pour "Mes ventes", la journee de service
--      pour la caisse (audit de regression M3, M4). Une seule fonction les
--      aligne : public.get_restaurant_day_start, lisible par tout membre actif.
--      Elle doit rendre la MEME borne que la caisse (get_service_day_start),
--      sinon deux ecrans du meme restaurant se contredisent de nouveau.
--   2. private.debut_journee_service et fin_journee_service bornent aussi les
--      rapports de la carte (S4). Leurs valeurs sont verifiees sur des instants
--      FIXES, les memes que le test Vitest de src/lib/service-day.ts.
--   3. L'heure et le fuseau deplacent la fenetre de lecture de la caisse : les
--      changer demande settings.edit ET reports.money (audit de securite S2).
--
-- TEMOINS. Un non membre recoit NULL la ou un membre recoit la borne ; le
-- gerant prive de reports.money est refuse la ou le gerant normal passe, et
-- passe lui-meme tant que l'heure ne change pas.
--
-- Jeu commun : supabase/tests/lot2_jeu_commun.sql (L2-A suffit).

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
\ir ../lot2_jeu_commun.sql

select plan(24);

create function pg_temp.debut_attendu(p_tz text, p_heure int) returns timestamptz
language sql stable as $$
  select (((now() at time zone p_tz)::date
           - case when extract(hour from now() at time zone p_tz) < p_heure then 1 else 0 end)
          + make_interval(hours => p_heure)) at time zone p_tz;
$$;
grant execute on function pg_temp.debut_attendu(text, int) to authenticated;

-- Un gerant SANS reports.money (settings.edit garde), pour la garde du reglage.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values ('c2000000-0000-4000-8000-000000000151', '00000000-0000-0000-0000-000000000000', 'authenticated',
        'authenticated', 'lot2-51@test.local', 'x', now(), now());
insert into public.admin_users (id, tenant_id, user_id, email, full_name, postes, is_active, permission_overrides)
values ('c2000000-0000-4000-8000-000000000251', 'c2000000-0000-4000-8000-00000000000a',
        'c2000000-0000-4000-8000-000000000151', 'lot2-51@test.local', 'Gerant sans argent',
        array['manager'], true, '{"reports.money": false}'::jsonb);

-- ===========================================================================
-- 1. Instants fixes (parite avec src/lib/__tests__/service-day.test.ts)
-- ===========================================================================
-- A : Africa/Douala (UTC+1), 6 h. 04:30 UTC = 05:30 locale : la journee a
-- commence la veille a 06:00 locale, soit 05:00 UTC.
select is(private.debut_journee_service('c2000000-0000-4000-8000-00000000000a', '2026-11-29T04:30:00Z'),
  '2026-11-28T05:00:00Z'::timestamptz, 'debut : 05:30 locale, bascule 6 h -> la veille a 06:00 locale');
select is(private.debut_journee_service('c2000000-0000-4000-8000-00000000000a', '2026-11-29T05:00:00Z'),
  '2026-11-29T05:00:00Z'::timestamptz, 'debut : pile sur la bascule -> l''instant lui-meme');
select is(private.debut_journee_service('c2000000-0000-4000-8000-00000000000a', '2026-11-29T22:15:00Z'),
  '2026-11-29T05:00:00Z'::timestamptz, 'debut : 23:15 locale -> le jour meme a 06:00 locale');
select is(private.fin_journee_service('c2000000-0000-4000-8000-00000000000a', '2026-11-29T04:30:00Z'),
  '2026-11-29T05:00:00Z'::timestamptz, 'fin : 05:30 locale -> 06:00 locale du jour');
select is(private.fin_journee_service('c2000000-0000-4000-8000-00000000000a', '2026-11-29T05:00:00Z'),
  '2026-11-29T05:00:00Z'::timestamptz, 'fin : pile sur la bascule -> l''instant lui-meme (pas un jour de plus)');
select is(private.fin_journee_service('c2000000-0000-4000-8000-00000000000a', '2026-11-29T05:00:01Z'),
  '2026-11-30T05:00:00Z'::timestamptz, 'fin : une seconde apres la bascule -> la bascule suivante');
update public.tenants set timezone = 'Africa/Abidjan', service_day_start_hour = 0
 where id = 'c2000000-0000-4000-8000-00000000000b';
select is(private.debut_journee_service('c2000000-0000-4000-8000-00000000000b', '2026-11-29T04:30:00Z'),
  '2026-11-29T00:00:00Z'::timestamptz, 'debut : Africa/Abidjan, bascule 0 h -> minuit UTC');
select is(private.debut_journee_service(gen_random_uuid(), now()), null::timestamptz,
  'restaurant inconnu : NULL');

-- ===========================================================================
-- 2. get_restaurant_day_start : tout membre actif, et lui seul
-- ===========================================================================
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000104"}';
select is(public.get_restaurant_day_start('c2000000-0000-4000-8000-00000000000a'),
  pg_temp.debut_attendu('Africa/Douala', 6), 'cuisinier : recoit le debut de la journee de service');
select is(public.get_service_day_start('c2000000-0000-4000-8000-00000000000a'), null::timestamptz,
  'temoin : la borne de CAISSE reste NULL pour le cuisinier (elle suivra la session de caisse)');
select is(public.get_restaurant_day_start('c2000000-0000-4000-8000-00000000000b'), null::timestamptz,
  'cuisinier de A : NULL pour le restaurant B (non membre)');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000111"}';
select is(public.get_restaurant_day_start('c2000000-0000-4000-8000-00000000000a'),
  pg_temp.debut_attendu('Africa/Douala', 6), 'serveur : meme borne');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106"}';
select is(public.get_restaurant_day_start('c2000000-0000-4000-8000-00000000000a'),
  public.get_service_day_start('c2000000-0000-4000-8000-00000000000a'),
  'caissier : la journee de tous les ecrans est celle de la caisse');
reset role;
update public.admin_users set is_active = false where id = 'c2000000-0000-4000-8000-000000000204';
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000104"}';
select is(public.get_restaurant_day_start('c2000000-0000-4000-8000-00000000000a'), null::timestamptz,
  'cuisinier desactive : NULL');
reset role;
select ok(not has_function_privilege('anon', 'public.get_restaurant_day_start(uuid)', 'execute'),
  'anon ne peut pas executer get_restaurant_day_start');
select ok(has_function_privilege('authenticated', 'public.get_restaurant_day_start(uuid)', 'execute'),
  'temoin : authenticated le peut');

-- ===========================================================================
-- 3. Garde du reglage : settings.edit ET reports.money (S2)
-- ===========================================================================
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000151"}';
select is(public.has_tenant_write_permission('c2000000-0000-4000-8000-00000000000a', 'settings.edit'), true,
  'temoin : le gerant sans argent a bien settings.edit');
select throws_ok(
  $$update public.tenants set service_day_start_hour = 3 where id = 'c2000000-0000-4000-8000-00000000000a'$$,
  '42501', null, 'settings.edit sans reports.money : changer l''heure de la journee est refuse');
select throws_ok(
  $$update public.tenants set timezone = 'Africa/Abidjan' where id = 'c2000000-0000-4000-8000-00000000000a'$$,
  '42501', null, 'settings.edit sans reports.money : changer le fuseau est refuse');
select lives_ok(
  $$update public.tenants set description = 'Nouveau texte', service_day_start_hour = 6, timezone = 'Africa/Douala'
     where id = 'c2000000-0000-4000-8000-00000000000a'$$,
  'temoin : le meme membre enregistre ses reglages tant que l''heure et le fuseau ne changent pas');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000102"}';
select lives_ok(
  $$update public.tenants set service_day_start_hour = 4 where id = 'c2000000-0000-4000-8000-00000000000a'$$,
  'temoin : le gerant (settings.edit et reports.money) change l''heure');
reset role;
select is((select service_day_start_hour::int from public.tenants where id = 'c2000000-0000-4000-8000-00000000000a'), 4,
  'l''heure vaut 4 : le refus n''a rien ecrit, le changement du gerant est applique');
select lives_ok(
  $$update public.tenants set timezone = 'Africa/Abidjan' where id = 'c2000000-0000-4000-8000-00000000000a'$$,
  'temoin : hors du role authenticated (cle de service : inscription, reprise des fuseaux), aucune garde');
select is((select tgenabled::text from pg_trigger where tgname = 'trg_tenants_journee_de_service'), 'O',
  'le declencheur trg_tenants_journee_de_service existe et est actif');

select * from finish();
rollback;
