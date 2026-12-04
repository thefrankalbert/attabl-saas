-- release_activation_event (migration 20261203140000): libere un creneau
-- reserve par claim_activation_event, pour qu'un rappel de fin d'essai refuse
-- net par le prestataire soit retente.
--
-- CE QUE CE TEST VERROUILLE:
--   - EXECUTE: ni anon ni authenticated, service_role oui;
--   - temoin positif: claim puis release, la cle disparait, renvoie true,
--     les autres cles restent;
--   - temoin negatif: cle absente, renvoie false, rien ne change;
--   - la ligne d'un autre restaurant n'est pas touchee.
--
-- Execution: scripts/run-pgtap.sh --local (ou --db-url)

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(9);

insert into public.tenants (id, slug, name, is_active)
values ('aaaaaaaa-0000-0000-0000-0000000000a1', 'rel-a', 'Rel A', true),
       ('aaaaaaaa-0000-0000-0000-0000000000b2', 'rel-b', 'Rel B', true);

select ok(not has_function_privilege('anon', 'public.release_activation_event(uuid, text)', 'EXECUTE'), 'anon: pas EXECUTE');
select ok(not has_function_privilege('authenticated', 'public.release_activation_event(uuid, text)', 'EXECUTE'), 'authenticated: pas EXECUTE');
select ok(has_function_privilege('service_role', 'public.release_activation_event(uuid, text)', 'EXECUTE'), 'service_role: EXECUTE');

select ok(public.claim_activation_event('aaaaaaaa-0000-0000-0000-0000000000a1', 'k1'), 'claim k1');
select ok(public.claim_activation_event('aaaaaaaa-0000-0000-0000-0000000000a1', 'k2'), 'claim k2');
select ok(public.claim_activation_event('aaaaaaaa-0000-0000-0000-0000000000b2', 'k1'), 'claim k1 chez B');

select ok(public.release_activation_event('aaaaaaaa-0000-0000-0000-0000000000a1', 'k1'), 'release k1: true');
select is(
  (select array_agg(k order by k) from public.tenants t, jsonb_object_keys(t.activation_events) k
    where t.id = 'aaaaaaaa-0000-0000-0000-0000000000a1'),
  array['k2'], 'k1 a disparu, k2 reste');

-- Temoin negatif et autre restaurant: cle absente = false; la ligne de B garde k1.
select ok(
  not public.release_activation_event('aaaaaaaa-0000-0000-0000-0000000000a1', 'k1')
  and (select activation_events ? 'k1' from public.tenants where id = 'aaaaaaaa-0000-0000-0000-0000000000b2'),
  'cle absente: false, et le restaurant B est intact');

select * from finish();
rollback;
