-- Especes encaissees hors service (migration 20261229090000, D3 et D4).
-- Aucune espece ne disparait : elle est dans l'attendu d'une caisse, ou montree
-- au gerant sur la caisse suivante. Le caissier n'en sait rien.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(24);

\ir ../lot2_jeu_commun.sql

-- Trois caisses de A, a l'ecart des paiements du jeu commun : S1 (il y a 30
-- jours, 2 000 encaisses sur un fond de 5 000), S2 (29 jours, rien), S3 (28
-- jours, encore ouverte). Chaque caisse est comptee 8 h apres, cloturee 9 h apres.
insert into public.cash_sessions (id, tenant_id, status, opened_by, opened_at, opening_float,
                                  counted_by, counted_at, counted_amount, closed_by, closed_at, expected_amount, variance)
select ('c2000000-0000-4000-8000-00000000070' || x.n)::uuid, 'c2000000-0000-4000-8000-00000000000a', x.statut,
       'c2000000-0000-4000-8000-000000000206', now() - make_interval(days => 31 - x.n), 5000,
       case when x.n < 3 then 'c2000000-0000-4000-8000-000000000206'::uuid end,
       case when x.n < 3 then now() - make_interval(days => 31 - x.n) + interval '8 hours' end, x.attendu,
       case when x.n < 3 then 'c2000000-0000-4000-8000-000000000202'::uuid end,
       case when x.n < 3 then now() - make_interval(days => 31 - x.n) + interval '9 hours' end, x.attendu,
       case when x.n < 3 then 0 end
  from (values (1, 'closed', 7000), (2, 'closed', 5000), (3, 'open', null)) as x(n, statut, attendu);

create function pg_temp.payer(p_t text, p_montant bigint, p_moyen text, p_statut text, p_jours int, p_heures int)
returns void language sql as $f$
  insert into public.payments (tenant_id, order_id, amount, method, status, created_by, created_at, reference)
  values (('c2000000-0000-4000-8000-00000000000' || p_t)::uuid,
          case p_t when 'a' then 'c2000000-0000-4000-8000-000000000307' else 'c2000000-0000-4000-8000-000000000309' end::uuid,
          p_montant, p_moyen, p_statut,
          case p_t when 'a' then 'c2000000-0000-4000-8000-000000000206' else 'c2000000-0000-4000-8000-000000000223' end::uuid,
          now() - make_interval(days => p_jours) + make_interval(hours => p_heures),
          case when p_moyen <> 'cash' then 'HS-' || p_montant end);
$f$;
create function pg_temp.hors(p_n int) returns bigint language sql as $f$
  select h.montant from public.cash_sessions s, private.especes_hors_service(s.tenant_id, s.opened_at) h
   where s.id = ('c2000000-0000-4000-8000-00000000070' || p_n)::uuid;
$f$;

select pg_temp.payer('a', 2000, 'cash', 'completed', 30, 1);
select is(pg_temp.hors(2), 0::bigint, 'temoin : especes comptees dans S1, rien hors service');

select pg_temp.payer('a', 100, 'cash', 'completed', 30, 7);
select is(pg_temp.hors(2), 100::bigint, 'D3 : datee dans S1 mais validee apres sa cloture');
select pg_temp.payer('a', 300, 'cash', 'completed', 30, 8);
select is(pg_temp.hors(2), 400::bigint, 'D4 : a l heure du comptage et avant la cloture');
select pg_temp.payer('a', 200, 'cash', 'completed', 30, 12);
select is(pg_temp.hors(2), 600::bigint, 'D4 : apres la cloture, aucune caisse ouverte');
select pg_temp.payer('a', 900, 'card', 'completed', 30, 12);
select is(pg_temp.hors(2), 600::bigint, 'temoin : la carte ne compte pas');
select pg_temp.payer('b', 350, 'cash', 'completed', 30, 12);
select is(pg_temp.hors(2), 600::bigint, 'temoin : un autre restaurant ne compte pas');
select pg_temp.payer('a', 250, 'cash', 'refunded', 29, 12);
select is(pg_temp.hors(3), -250::bigint, 'remboursement en especes hors service : negatif');
select is(pg_temp.hors(2), 600::bigint, 'temoin : il ne touche pas la caisse d avant');

select pg_temp.payer('a', 800, 'cash', 'completed', 40, 0);
select is(pg_temp.hors(1), null::bigint, 'premiere caisse : rien a montrer malgre des especes anterieures');

-- Conservation : attendus figes + hors service = registre, de S1 a S3.
select is((select sum(s.expected_amount - s.opening_float) from public.cash_sessions s where s.tenant_id = 'c2000000-0000-4000-8000-00000000000a' and s.status = 'closed')::bigint
          + pg_temp.hors(2) + pg_temp.hors(3),
          (select private.especes_nettes(s.tenant_id, s.opened_at, (select opened_at from public.cash_sessions where tenant_id = 'c2000000-0000-4000-8000-00000000000a' and status = 'open'))
             from public.cash_sessions s where s.id = 'c2000000-0000-4000-8000-000000000701'),
          'aucune espece perdue ni comptee deux fois');
select is(private.especes_nettes('c2000000-0000-4000-8000-00000000000a', now() - interval '30 days', now() - interval '28 days'),
          2350::bigint, 'temoin : le registre vaut bien 2 350 sur la periode');

-- Lecture par le gerant.
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000102","role":"authenticated"}';
select is(public.apercu_caisse('c2000000-0000-4000-8000-000000000702') ->> 'hors_service', '600', 'apercu, caisse cloturee');
select is(public.apercu_caisse('c2000000-0000-4000-8000-000000000703') ->> 'hors_service', '-250', 'apercu, caisse en cours');
select is((public.apercu_caisse('c2000000-0000-4000-8000-000000000702') ->> 'hors_service_depuis')::timestamptz,
          now() - interval '30 days' + interval '8 hours', 'la date est celle du comptage precedent');
select is(public.apercu_caisse('c2000000-0000-4000-8000-000000000701') ->> 'hors_service', '0', 'apercu, premiere caisse : 0');
select is(public.apercu_caisse('c2000000-0000-4000-8000-000000000702') ->> 'attendu', '5000', 'l attendu fige ne bouge pas');
select results_eq(
  $$ select hors_service, hors_service_depuis is null from public.sessions_caisse('c2000000-0000-4000-8000-00000000000a') $$,
  $$ values (-250::bigint, false), (600::bigint, false), (0::bigint, true) $$,
  'historique : de la plus recente a la premiere');
select throws_ok($$ select * from private.especes_hors_service('c2000000-0000-4000-8000-00000000000a', now()) $$,
                 '42501', null, 'la fonction privee est fermee aux clients');

-- Le caissier reste aveugle.
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select throws_ok($$ select public.apercu_caisse('c2000000-0000-4000-8000-000000000703') $$, '42501', null, 'caissier : pas d apercu');
select throws_ok($$ select * from public.sessions_caisse('c2000000-0000-4000-8000-00000000000a') $$, '42501', null, 'caissier : pas d historique');
select ok(public.ma_caisse('c2000000-0000-4000-8000-00000000000a')::text not like '%hors_service%', 'caissier : ma_caisse n en dit rien');
set local role anon;
select throws_ok($$ select * from public.sessions_caisse('c2000000-0000-4000-8000-00000000000a') $$, '42501', null, 'anonyme : refus apres le DROP');

-- Ouverture de S3 croisee avec la cloture de S2 : une vente dans l'intervalle est
-- deja dans l'attendu de S2. Sans greatest(), on lirait -1 250 ("rendus").
reset role;
select pg_temp.payer('a', 1000, 'cash', 'completed', 29, 7);
update public.cash_sessions set expected_amount = 6000 where id = 'c2000000-0000-4000-8000-000000000702';
select is(pg_temp.hors(3), -250::bigint, 'temoin : la vente comptee dans S2 ne change rien');
update public.cash_sessions set opened_at = now() - interval '29 days' + interval '7 hours'
 where id = 'c2000000-0000-4000-8000-000000000703';
select is(pg_temp.hors(3), 0::bigint, 'ouverture croisee : aucun faux remboursement');

select * from finish();
rollback;
