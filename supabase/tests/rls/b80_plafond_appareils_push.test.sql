-- B80 (20261205190200) : au plus 5 appareils push par personne et par restaurant,
-- garanti en base, y compris par insertion directe PostgREST (role
-- authenticated, politique ALL user_id = auth.uid()).
-- Avant la correction : 6 lignes acceptees. Temoins : les appareils d'un
-- collegue restent intacts ; l'upsert d'un appareil deja connu n'evince rien ;
-- un autre restaurant de la meme personne a son propre plafond.
-- La course a deux sessions est prouvee hors pgTAP (rapport B80).
-- Contre-audit C1 : deplacer ses appareils d'un de ses restaurants a l'autre
-- (UPDATE tenant_id) contournait le plafond ; refuse (assertions 7 a 9).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(11);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values
  ('b8000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b80-membre@test.local', 'x', now(), now()),
  ('b8000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b80-collegue@test.local', 'x', now(), now());

insert into public.tenants (id, slug, name, is_active, subscription_plan, subscription_status)
values
  ('b8000000-0000-4000-8000-00000000000a', 'b80-a', 'A', true, 'business', 'active'),
  ('b8000000-0000-4000-8000-00000000000b', 'b80-b', 'B', true, 'business', 'active');

set local request.jwt.claim.role = 'service_role';
insert into public.admin_users (tenant_id, user_id, email, postes, is_active) values
  ('b8000000-0000-4000-8000-00000000000a', 'b8000000-0000-4000-8000-000000000001', 'b80-membre@test.local', '{owner}', true),
  ('b8000000-0000-4000-8000-00000000000a', 'b8000000-0000-4000-8000-000000000002', 'b80-collegue@test.local', '{waiter}', true),
  ('b8000000-0000-4000-8000-00000000000b', 'b8000000-0000-4000-8000-000000000001', 'b80-membre@test.local', '{owner}', true);
set local request.jwt.claim.role = '';

-- Le collegue a 3 appareils, tres anciens (ils seraient les premiers evinces
-- si la garde ignorait user_id).
insert into public.push_subscriptions (tenant_id, user_id, endpoint, p256dh, auth, last_used_at)
select 'b8000000-0000-4000-8000-00000000000a', 'b8000000-0000-4000-8000-000000000002',
       'https://push.test/collegue-' || i, 'k', 'a', now() - interval '30 days' - i * interval '1 hour'
  from generate_series(1, 3) as i;

-- Le membre, connecte, ecrit DIRECTEMENT (comme par PostgREST).
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"b8000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}';

insert into public.push_subscriptions (tenant_id, user_id, endpoint, p256dh, auth, last_used_at)
select 'b8000000-0000-4000-8000-00000000000a', 'b8000000-0000-4000-8000-000000000001',
       'https://push.test/membre-' || i, 'k', 'a', now() - (10 - i) * interval '1 day'
  from generate_series(1, 5) as i;

-- 1. Sixieme appareil : la personne garde 5 lignes (avant B80 : 6).
insert into public.push_subscriptions (tenant_id, user_id, endpoint, p256dh, auth)
values ('b8000000-0000-4000-8000-00000000000a', 'b8000000-0000-4000-8000-000000000001',
        'https://push.test/membre-6', 'k', 'a');
select is((select count(*)::int from public.push_subscriptions
            where tenant_id = 'b8000000-0000-4000-8000-00000000000a'
              and user_id = 'b8000000-0000-4000-8000-000000000001'), 5,
  'insertion directe d un 6e appareil : la personne garde 5 appareils (B80)');

-- 2. C'est le plus ancien qui est parti, le nouveau est la.
select is((select array_agg(endpoint order by endpoint) from public.push_subscriptions
            where user_id = 'b8000000-0000-4000-8000-000000000001'
              and tenant_id = 'b8000000-0000-4000-8000-00000000000a'),
  array['https://push.test/membre-2', 'https://push.test/membre-3', 'https://push.test/membre-4',
        'https://push.test/membre-5', 'https://push.test/membre-6'],
  'l appareil le moins recemment utilise (membre-1) est evince, le nouveau est garde');

-- 3. Six appareils en UNE instruction : toujours 5.
-- Dates croissantes et distinctes : l'ordre d'eviction ne depend pas du hasard
-- des identifiants (sinon l'assertion 4 serait instable).
insert into public.push_subscriptions (tenant_id, user_id, endpoint, p256dh, auth, last_used_at)
select 'b8000000-0000-4000-8000-00000000000a', 'b8000000-0000-4000-8000-000000000001',
       'https://push.test/lot-' || i, 'k', 'a', now() + i * interval '1 minute'
  from generate_series(1, 6) as i;
select is((select count(*)::int from public.push_subscriptions
            where tenant_id = 'b8000000-0000-4000-8000-00000000000a'
              and user_id = 'b8000000-0000-4000-8000-000000000001'), 5,
  '6 appareils en une seule instruction : la personne garde 5 appareils');

-- 4. Upsert d'un appareil deja connu : rien n'est evince.
insert into public.push_subscriptions (tenant_id, user_id, endpoint, p256dh, auth)
values ('b8000000-0000-4000-8000-00000000000a', 'b8000000-0000-4000-8000-000000000001',
        'https://push.test/lot-6', 'k2', 'a2')
on conflict (tenant_id, user_id, endpoint) do update
  set p256dh = excluded.p256dh, auth = excluded.auth, last_used_at = now();
-- Une eviction a tort ferait disparaitre un des 5 appareils lot-*.
select is((select count(*)::int from public.push_subscriptions
            where user_id = 'b8000000-0000-4000-8000-000000000001'
              and endpoint like 'https://push.test/lot-%'), 5,
  'upsert d un appareil deja connu : les 5 memes lignes, aucune eviction');

-- 5. Un autre restaurant de la meme personne a son propre plafond.
insert into public.push_subscriptions (tenant_id, user_id, endpoint, p256dh, auth)
values ('b8000000-0000-4000-8000-00000000000b', 'b8000000-0000-4000-8000-000000000001',
        'https://push.test/b-1', 'k', 'a');
select is((select count(*)::int from public.push_subscriptions
            where tenant_id = 'b8000000-0000-4000-8000-00000000000a'
              and user_id = 'b8000000-0000-4000-8000-000000000001'), 5,
  'un appareil dans le restaurant B ne touche pas au plafond du restaurant A');

-- 6. Ecrire avec le user_id du collegue : refuse par le RLS, rien d'evince.
select throws_ok(
  $$insert into public.push_subscriptions (tenant_id, user_id, endpoint, p256dh, auth)
    values ('b8000000-0000-4000-8000-00000000000a', 'b8000000-0000-4000-8000-000000000002',
            'https://push.test/usurpe', 'k', 'a')$$,
  '42501', null,
  'inserer au nom du collegue reste refuse par la politique (WITH CHECK)');

-- 7. Deplacer un appareil de B vers A (meme personne, membre des deux) : refuse.
select throws_ok(
  $$update public.push_subscriptions set tenant_id = 'b8000000-0000-4000-8000-00000000000a'
     where endpoint = 'https://push.test/b-1'$$,
  '42501', null,
  'deplacer un appareil vers un autre de ses restaurants est refuse (contournement du plafond)');

-- 8. Changer la personne d'un appareil : refuse (le RLS le refuserait aussi,
-- la garde le dit avant).
select throws_ok(
  $$update public.push_subscriptions set user_id = 'b8000000-0000-4000-8000-000000000002'
     where endpoint = 'https://push.test/b-1'$$,
  '42501', null,
  'changer la personne d un appareil est refuse');

-- 9. Temoin : l'upsert de la route, tel que PostgREST l'ecrit (DO UPDATE SET
-- de toutes les colonnes envoyees, tenant_id et user_id compris, a l'identique).
select lives_ok(
  $$insert into public.push_subscriptions (tenant_id, user_id, endpoint, p256dh, auth, last_used_at)
    values ('b8000000-0000-4000-8000-00000000000b', 'b8000000-0000-4000-8000-000000000001',
            'https://push.test/b-1', 'k3', 'a3', now())
    on conflict (tenant_id, user_id, endpoint) do update
      set tenant_id = excluded.tenant_id, user_id = excluded.user_id, endpoint = excluded.endpoint,
          p256dh = excluded.p256dh, auth = excluded.auth, last_used_at = excluded.last_used_at$$,
  'upsert PostgREST d un appareil connu (tenant_id et user_id reecrits a l identique) : permis');

reset role;

-- 10 et 11. Temoins : les 3 appareils du collegue sont intacts.
select is((select count(*)::int from public.push_subscriptions
            where user_id = 'b8000000-0000-4000-8000-000000000002'), 3,
  'les appareils du collegue sont tous intacts (jamais evinces)');
select is((select count(*)::int from public.push_subscriptions
            where user_id = 'b8000000-0000-4000-8000-000000000002'
              and endpoint like 'https://push.test/collegue-%'), 3,
  'les 3 appareils du collegue sont ceux d origine');

select * from finish();
rollback;
