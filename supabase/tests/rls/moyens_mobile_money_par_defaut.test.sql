-- D10: les quatre moyens mobile money sont proposes par defaut.
--   - le DEFAUT de tenants.enabled_payment_methods porte les six moyens;
--   - la migration etend les restaurants qui ont EXACTEMENT l'ancien defaut
--     {cash, card} (dans n'importe quel ordre), et seulement eux: un choix
--     explicite n'est jamais reduit ni touche (temoin negatif).
--
-- La migration est rejouee ici depuis le fichier (elle est idempotente et sans
-- BEGIN/COMMIT): le test prouve la REGLE de remplissage sur des lignes qui ont
-- l'ancienne liste, ce que le seul chargement du schema (base vide) ne montre pas.
--
-- Execution: psql "$LOCAL_DB" -f supabase/tests/rls/moyens_mobile_money_par_defaut.test.sql
-- (depuis la racine du depot: le chemin du \i est relatif)

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(9);

insert into public.tenants (id, slug, name, enabled_payment_methods)
values
  ('44444444-4444-4444-4444-4444444444d1', 'defaut-ancien-d10', 'Ancien defaut', array['cash', 'card']),
  ('44444444-4444-4444-4444-4444444444d2', 'defaut-ordre-d10', 'Ancien defaut inverse', array['card', 'cash']),
  ('44444444-4444-4444-4444-4444444444d3', 'cash-seul-d10', 'Cash seul', array['cash']),
  ('44444444-4444-4444-4444-4444444444d4', 'choix-wave-d10', 'Choix explicite', array['cash', 'card', 'wave']),
  ('44444444-4444-4444-4444-4444444444d5', 'carte-seule-d10', 'Carte seule', array['card']);

\i supabase/migrations/20261204120000_moyens_mobile_money_par_defaut.sql

select is(
  (select array(select unnest(enabled_payment_methods) order by 1)
   from public.tenants where slug = 'defaut-ancien-d10'),
  array['card', 'cash', 'free_money', 'mtn_momo', 'orange_money', 'wave'],
  'temoin positif: {cash, card} recoit les quatre mobile money');

select is(
  (select array(select unnest(enabled_payment_methods) order by 1)
   from public.tenants where slug = 'defaut-ordre-d10'),
  array['card', 'cash', 'free_money', 'mtn_momo', 'orange_money', 'wave'],
  'temoin positif: {card, cash} (autre ordre) est aussi etendu');

select is(
  (select enabled_payment_methods from public.tenants where slug = 'cash-seul-d10'),
  array['cash'],
  'temoin negatif: {cash} seul n est pas touche');

select is(
  (select enabled_payment_methods from public.tenants where slug = 'choix-wave-d10'),
  array['cash', 'card', 'wave'],
  'temoin negatif: un choix explicite {cash, card, wave} n est pas touche');

select is(
  (select enabled_payment_methods from public.tenants where slug = 'carte-seule-d10'),
  array['card'],
  'temoin negatif: {card} seul n est pas touche');

-- Rejouable sans effet.
\i supabase/migrations/20261204120000_moyens_mobile_money_par_defaut.sql
select is(
  (select enabled_payment_methods from public.tenants where slug = 'choix-wave-d10'),
  array['cash', 'card', 'wave'],
  'idempotente: rejouee, le choix explicite reste intact');

-- Le defaut d'un restaurant cree ensuite.
insert into public.tenants (id, slug, name)
values ('44444444-4444-4444-4444-4444444444d6', 'nouveau-d10', 'Nouveau restaurant');
select is(
  (select array(select unnest(enabled_payment_methods) order by 1)
   from public.tenants where slug = 'nouveau-d10'),
  array['card', 'cash', 'free_money', 'mtn_momo', 'orange_money', 'wave'],
  'un restaurant cree sans liste explicite recoit les six moyens');

select ok(
  (select enabled_payment_methods <@ array['cash', 'card', 'wave', 'orange_money', 'mtn_momo', 'free_money']
   from public.tenants where slug = 'nouveau-d10'),
  'le defaut respecte la contrainte tenants_enabled_payment_methods_known');

select is(
  (select count(*)::int from public.tenants
   where slug in ('defaut-ancien-d10', 'defaut-ordre-d10')
     and cardinality(enabled_payment_methods) = 6),
  2,
  'exactement les deux restaurants a l ancien defaut ont ete etendus');

select * from finish();
rollback;
