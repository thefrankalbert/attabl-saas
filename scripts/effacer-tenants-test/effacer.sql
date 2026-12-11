-- Effacement en UNE transaction, puis verification dans la meme session.
-- Lance par scripts/effacer-tenants-test.sh APRES la sauvegarde verifiee.
-- Variables psql : ids, slugs, dossiers. Aucun declencheur n'est desactive : si
-- l'un refuse, la transaction echoue et RIEN n'est efface.
-- La ligne `effacer: TRANSACTION VALIDEE` n'apparait qu'apres COMMIT : le script
-- s'en sert pour distinguer "rien efface" de "efface mais verification en ecart".
\set ON_ERROR_STOP 1
\pset footer off
\ir requetes.sql

begin;
select set_config('effacer.ids', :'ids', true), set_config('effacer.slugs', :'slugs', true) \g /dev/null
-- Verrou : personne ne modifie ces restaurants pendant la transaction.
select id from public.tenants where id = any(:'ids'::uuid[]) for update \g /dev/null

-- Garde 1 : l'ensemble vise est EXACTEMENT les deux restaurants attendus, aucun protege.
do $$
declare
  v_ids uuid[] := current_setting('effacer.ids')::uuid[];
  v_slugs text[] := current_setting('effacer.slugs')::text[];
  v_trouves uuid[];
begin
  if cardinality(v_ids) <> 2 or cardinality(v_slugs) <> 2
     or (select count(distinct x) from unnest(v_ids) x) <> 2 then
    raise exception 'GARDE: il faut exactement 2 identifiants et 2 slugs distincts (ids %, slugs %)', v_ids, v_slugs;
  end if;
  if v_slugs && array['atfood-demo-apple', '__platform'] then
    raise exception 'GARDE: slug protege dans la cible (%)', v_slugs;
  end if;
  if exists (select 1 from public.tenants where id = any(v_ids) and slug in ('atfood-demo-apple', '__platform')) then
    raise exception 'GARDE: un identifiant vise appartient a atfood-demo-apple ou __platform';
  end if;
  select array_agg(id order by id) into v_trouves from public.tenants where slug = any(v_slugs);
  if v_trouves is distinct from (select array_agg(x order by x) from unnest(v_ids) x) then
    raise exception 'GARDE: les slugs % ne resolvent pas exactement les identifiants vises (lu %)', v_slugs, v_trouves;
  end if;
end $$;

-- Garde 2 : aucune ligne d'un AUTRE restaurant ne vise une ligne qui va disparaitre
-- (elle serait effacee en cascade, mise a NULL, ou bloquerait).
create temp table refs_avant as :refs;
do $$
declare v text;
begin
  select string_agg(format('%s (%s -> %s, %s): %s', contrainte, referencante, referencee, action, autres), '; ')
    into v from refs_avant where autres > 0;
  if v is not null then
    raise exception 'GARDE: lignes d''autres restaurants liees aux restaurants vises: %', v;
  end if;
end $$;

create temp table avant as :photo;
-- Tables dont la cle vers tenants est ON DELETE SET NULL : leurs lignes des
-- restaurants vises restent, avec tenant_id a NULL (journal de plateforme).
create temp table vers_null as
select conrelid::regclass::text as tab from pg_constraint
 where contype = 'f' and confrelid = 'public.tenants'::regclass and confdeltype in ('n', 'd');

set client_min_messages = error;  -- un avertissement par commande effacee sinon (diffusion cuisine)
do $$
declare n int;
begin
  delete from public.tenants where id = any(current_setting('effacer.ids')::uuid[]);
  get diagnostics n = row_count;
  if n <> 2 then raise exception 'GARDE: % restaurant(s) efface(s), attendu 2', n; end if;
end $$;
reset client_min_messages;

-- Garde 3 : pour chaque table et chaque AUTRE restaurant, le meme nombre de lignes.
create temp table apres as :photo;
create function pg_temp.ecarts() returns table (tab text, loc text, attendu bigint, lu bigint)
language sql as $f$
  with ids as (select current_setting('effacer.ids')::uuid[]::text[] as v),
  att as (
    select a.tab, a.loc, a.n from avant a, ids where not (a.loc = any(ids.v))
    union all
    select a.tab, '(null)', a.n from avant a, ids where a.loc = any(ids.v) and a.tab in (select tab from vers_null)
  ), att2 as (select tab, loc, sum(n)::bigint as n from att group by 1, 2),
  obs as (select p.tab, p.loc, p.n from apres p, ids where not (p.loc = any(ids.v)))
  select coalesce(att2.tab, obs.tab), coalesce(att2.loc, obs.loc), coalesce(att2.n, 0), coalesce(obs.n, 0)
    from att2 full join obs on obs.tab = att2.tab and obs.loc = att2.loc
   where coalesce(att2.n, 0) <> coalesce(obs.n, 0)
$f$;
do $$
declare v text;
begin
  select string_agg(format('%s [%s] attendu %s lu %s', tab, loc, attendu, lu), '; ') into v from pg_temp.ecarts();
  if v is not null then
    raise exception 'GARDE: un autre restaurant perdrait ou gagnerait des lignes: %', v;
  end if;
end $$;

\echo '== lignes residuelles portant encore un identifiant efface (tables sans cle vers tenants, conservees)'
select tab, n from apres where loc = any(:'ids'::text[]) order by tab;
commit;
\echo 'effacer: TRANSACTION VALIDEE'

-- Verification apres COMMIT (meme session : la photo d'avant est encore la).
-- Une erreur ici = l'effacement EST fait, mais l'etat n'est pas celui attendu.
-- Les reglages locaux a la transaction sont perdus au COMMIT : reposes pour la session.
select set_config('effacer.ids', :'ids', false), set_config('effacer.slugs', :'slugs', false) \g /dev/null
truncate apres;
insert into apres :photo;
do $$
declare v text;
begin
  if exists (select 1 from public.tenants
              where id = any(current_setting('effacer.ids')::uuid[]) or slug = any(current_setting('effacer.slugs')::text[])) then
    raise exception 'VERIFICATION: un restaurant vise existe encore';
  end if;
  select string_agg(format('%s [%s] attendu %s lu %s', tab, loc, attendu, lu), '; ') into v from pg_temp.ecarts();
  if v is not null then raise exception 'VERIFICATION: comptes differents apres commit: %', v; end if;
end $$;
select 'effacer: verification comptes OK (' || count(distinct tab) || ' tables, autres restaurants identiques)' from apres;

-- Controle 9 de supabase/migrations-differees/preflight-mig5.sql (meme predicat).
select 'effacer: restaurants vivants sans proprietaire actif = ' || coalesce(string_agg(t.slug, ',' order by t.slug), '(aucun)') as controle9
  from public.tenants t
 where t.deleted_at is null
   and not exists (select 1 from public.admin_users o
                    where o.tenant_id = t.id and 'owner' = any (o.postes)
                      and o.is_active is true and o.deleted_at is null)
\gset
\echo :controle9
