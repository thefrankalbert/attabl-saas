-- Lot 3 des roles : sessions de caisse et comptage a l'aveugle (F.7 a F.9).
-- conception-lot3 E.1 (lot3_caisse_aveugle). Le caissier ne lit jamais
-- l'attendu ni l'ecart ; une seule declaration ; seul le gerant change le fond,
-- relance un comptage et cloture. Temoins positifs et negatifs.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(29);

\ir ../lot2_jeu_commun.sql

create temp table t_caisse (id uuid) on commit drop;
grant all on t_caisse to authenticated;

-- Fond par defaut : le gerant seulement.
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select is(public.ma_caisse('c2000000-0000-4000-8000-00000000000a') -> 'session', 'null'::jsonb,
          'aucune caisse ouverte');
select throws_ok($$ select public.regler_fond_caisse('c2000000-0000-4000-8000-00000000000a', 9000) $$,
                 '42501', null, 'le caissier ne regle pas le fond par defaut');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000102","role":"authenticated"}';
select lives_ok($$ select public.regler_fond_caisse('c2000000-0000-4000-8000-00000000000a', 5000) $$,
                'le gerant regle le fond par defaut');

-- Ouverture par le caissier, au fond par defaut seulement.
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select throws_ok($$ select public.ouvrir_caisse('c2000000-0000-4000-8000-00000000000a', 1000) $$,
                 '42501', null, 'le caissier ne change pas le fond du jour');
insert into t_caisse select public.ouvrir_caisse('c2000000-0000-4000-8000-00000000000a');
select is((public.ma_caisse('c2000000-0000-4000-8000-00000000000a') -> 'session' ->> 'opening_float')::bigint,
          5000::bigint, 'ouverte au fond par defaut');
select throws_ok($$ select public.ouvrir_caisse('c2000000-0000-4000-8000-00000000000a') $$,
                 '22023', null, 'une seule caisse ouverte par restaurant');
select is((select count(*)::int from public.cash_sessions), 0,
          'le caissier ne lit pas la table des sessions (ni attendu, ni ecart)');
select ok(not (public.ma_caisse('c2000000-0000-4000-8000-00000000000a') -> 'session' ?| array['expected_amount', 'variance', 'attendu', 'ecart']),
          'ma_caisse ne rend aucune colonne d attendu ni d ecart');
select throws_ok($$ select public.apercu_caisse((select id from t_caisse)) $$,
                 '42501', null, 'le caissier n a pas l apercu du gerant');
select throws_ok($$ insert into public.cash_sessions (tenant_id, opened_by, opening_float)
                    values ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000206', 0) $$,
                 '42501', null, 'aucune ecriture directe dans la table');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000104","role":"authenticated"}';
select throws_ok($$ select public.ma_caisse('c2000000-0000-4000-8000-00000000000a') $$,
                 '42501', null, 'cuisinier : caisse refusee');
select throws_ok($$ select public.ouvrir_caisse('c2000000-0000-4000-8000-00000000000b') $$,
                 '42501', null, 'autre restaurant : refus');
reset role;

-- Jeu connu : caisse ouverte il y a 2 heures. Dans la fenetre : especes 2 000,
-- remboursement especes 500, carte 1 500. Hors fenetre : especes 700 il y a
-- 3 heures, et le paiement especes de 400 du jeu commun pose a now() (borne
-- haute exclue : le comptage se fait a now()).
update public.cash_sessions set opened_at = now() - interval '2 hours';
insert into public.payments (tenant_id, order_id, amount, method, status, created_by, created_at, reference) values
  ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000305', 1000, 'card', 'completed', 'c2000000-0000-4000-8000-000000000206', now() - interval '30 minutes', 'TPE-0305');
insert into public.payments (tenant_id, order_id, amount, method, status, created_by, created_at) values
  ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000302', 1000, 'cash', 'completed', 'c2000000-0000-4000-8000-000000000206', now() - interval '1 hour'),
  ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000303', 1000, 'cash', 'completed', 'c2000000-0000-4000-8000-000000000206', now() - interval '50 minutes'),
  ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000303', 500, 'cash', 'refunded', 'c2000000-0000-4000-8000-000000000202', now() - interval '40 minutes'),
  ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000307', 700, 'cash', 'completed', 'c2000000-0000-4000-8000-000000000206', now() - interval '3 hours'),
  ('c2000000-0000-4000-8000-00000000000b', 'c2000000-0000-4000-8000-000000000309', 900, 'cash', 'completed', 'c2000000-0000-4000-8000-000000000223', now() - interval '1 hour');

-- Declaration unique.
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select lives_ok($$ select public.declarer_comptage((select id from t_caisse), 6400) $$, 'le caissier declare son comptage');
select throws_ok($$ select public.declarer_comptage((select id from t_caisse), 6500) $$,
                 '22023', null, 'deuxieme declaration refusee');
select is((public.ma_caisse('c2000000-0000-4000-8000-00000000000a') -> 'session' ->> 'compte')::boolean, true,
          'ma_caisse dit seulement "deja comptee"');
select throws_ok($$ select public.cloturer_caisse((select id from t_caisse)) $$,
                 '42501', null, 'le caissier ne cloture pas');
select throws_ok($$ select public.refaire_comptage((select id from t_caisse), 'ecart') $$,
                 '42501', null, 'le caissier ne relance pas le comptage');
reset role;
select ok(exists (select 1 from public.audit_log where action = 'cash_counted'
                    and (metadata ->> 'montant_declare')::bigint = 6400
                    and not (metadata ? 'attendu')),
          'journal cash_counted : montant declare, sans attendu');

-- Gerant : apercu, relance, cloture.
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000102","role":"authenticated"}';
select is((select count(*)::int from public.cash_sessions), 1, 'le gerant lit la session');
select results_eq($$ select (a ->> 'attendu')::bigint, (a ->> 'compte')::bigint, (a ->> 'ecart')::bigint
                       from public.apercu_caisse((select id from t_caisse)) a $$,
                  $$ values (6500::bigint, 6400::bigint, -100::bigint) $$,
                  'attendu = fond 5 000 + especes 2 000 - remboursement 500 (carte et hors fenetre exclus)');
select lives_ok($$ select public.refaire_comptage((select id from t_caisse), 'billets mal comptes') $$,
                'le gerant demande un nouveau comptage');
reset role;
select ok(exists (select 1 from public.audit_log where action = 'cash_recount_requested'
                    and (old_data ->> 'counted_amount')::bigint = 6400),
          'relance journalisee avec l ancienne valeur');
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select lives_ok($$ select public.declarer_comptage((select id from t_caisse), 6500) $$,
                'apres la relance, le caissier declare a nouveau');
reset role;
-- Un encaissement especes arrive APRES le comptage (file hors ligne).
insert into public.payments (tenant_id, order_id, amount, method, status, created_by, created_at) values
  ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000302', 250, 'cash', 'completed', 'c2000000-0000-4000-8000-000000000206', now() + interval '1 minute');
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000102","role":"authenticated"}';
-- 650 = ces 250 + les 400 du jeu commun poses a now(), l'instant du comptage
-- (borne basse incluse : ils n'ont pas ete comptes dans l'attendu).
select is((public.apercu_caisse((select id from t_caisse)) ->> 'especes_apres_comptage')::bigint, 650::bigint,
          'le gerant voit les especes arrivees apres le comptage');
select throws_ok($$ select public.cloturer_caisse((select id from t_caisse), 9999) $$,
                 '22023', null, 'caisse deja comptee : le gerant ne remplace pas le compte a la cloture');
select results_eq($$ select (c ->> 'attendu')::bigint, (c ->> 'compte')::bigint, (c ->> 'ecart')::bigint
                       from public.cloturer_caisse((select id from t_caisse), null, 'RAS') c $$,
                  $$ values (6500::bigint, 6500::bigint, 0::bigint) $$,
                  'cloture : attendu, compte, ecart');
select is((select status from public.cash_sessions where id = (select id from t_caisse)), 'closed', 'session cloturee');
-- Cloture d'une caisse non comptee : le gerant saisit le compte.
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
insert into t_caisse select public.ouvrir_caisse('c2000000-0000-4000-8000-00000000000a');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000102","role":"authenticated"}';
select throws_ok($$ select public.cloturer_caisse((select s.id from public.cash_sessions s where s.status = 'open')) $$,
                 '22023', null, 'non comptee : le montant est exige');
select is((select count(*)::int from public.sessions_caisse('c2000000-0000-4000-8000-00000000000a')), 2,
          'historique des sessions pour le gerant');

select * from finish();
rollback;
