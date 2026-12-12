-- Effacement en UNE transaction, puis verification dans la meme session.
-- Lance par scripts/effacer-tenants-test.sh APRES la sauvegarde verifiee.
-- Variables psql : ids, slugs, dossiers. Aucun declencheur n'est desactive : si
-- l'un refuse, la transaction echoue et RIEN n'est efface.
-- La ligne `effacer: TRANSACTION VALIDEE` n'apparait qu'apres COMMIT : le script
-- s'en sert pour distinguer "rien efface" de "efface mais verification en ecart".
\set ON_ERROR_STOP 1
\pset footer off
\ir requetes.sql

-- Repeatable read : les photos avant et apres voient le MEME instantane, donc
-- l'activite des autres restaurants pendant ces secondes ne fausse pas la garde 3.
-- Une ecriture concurrente sur une ligne visee donne une erreur de
-- serialisation, donc ROLLBACK : rien efface.
begin isolation level repeatable read;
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

-- Lot C stock : le registre des mouvements de stock est en ajout seul. Son
-- effacement suit ici une voie tracee : une ligne par restaurant dans
-- platform_audit_log (qui survit, tenant_id a NULL), AVANT la photo pour que
-- la garde 3 compte cette ligne des deux cotes.
select public.autoriser_effacement_registre_stock(:'ids'::uuid[], 'effacer-tenants-test') \g /dev/null

create temp table avant as :photo;
-- Tables dont la cle vers tenants est ON DELETE SET NULL : leurs lignes des
-- restaurants vises restent, avec tenant_id a NULL (journal de plateforme).
create temp table vers_null as
select conrelid::regclass::text as tab from pg_constraint
 where contype = 'f' and confrelid = 'public.tenants'::regclass and confdeltype in ('n', 'd');
-- Groupes des restaurants vises : la ligne restaurant_groups n'est pas effacee
-- par la cascade (cle de tenants vers groupes), elle est signalee en fin de rapport.
create temp table groupes as
select distinct group_id from public.tenants where id = any(:'ids'::uuid[]) and group_id is not null;

set client_min_messages = error;  -- un avertissement par commande effacee sinon (diffusion cuisine)
do $$
declare n int;
begin
  delete from public.tenants where id = any(current_setting('effacer.ids')::uuid[]);
  get diagnostics n = row_count;
  if n <> 2 then raise exception 'GARDE: % restaurant(s) efface(s), attendu 2', n; end if;
end $$;
-- Declencheurs et contraintes DIFFERES : executes maintenant, pas au COMMIT,
-- pour que la garde 3 voie aussi leurs effets.
set constraints all immediate;
reset client_min_messages;

-- Garde 3 : pour chaque table et chaque AUTRE restaurant, le meme nombre de lignes
-- et la meme empreinte (aucune ligne modifiee). Les lignes des restaurants vises
-- passees a tenant_id NULL (cle SET NULL) sont attendues dans '(null)' ; leur
-- contenu change par construction, l'empreinte de ce groupe n'est pas comparee.
create temp table apres as :photo;
create function pg_temp.ecarts(empreinte boolean) returns table (tab text, loc text, attendu bigint, lu bigint, motif text)
language sql as $f$
  with ids as (select current_setting('effacer.ids')::uuid[]::text[] as v),
  att as (
    select a.tab, a.loc, a.n, a.h, true as comparable from avant a, ids where not (a.loc = any(ids.v))
    union all
    select a.tab, '(null)', a.n, 0, false from avant a, ids where a.loc = any(ids.v) and a.tab in (select tab from vers_null)
  ), att2 as (select tab, loc, sum(n)::bigint as n, sum(h) as h, bool_and(comparable) as comparable from att group by 1, 2),
  obs as (select p.tab, p.loc, p.n, p.h from apres p, ids where not (p.loc = any(ids.v)))
  select coalesce(att2.tab, obs.tab), coalesce(att2.loc, obs.loc), coalesce(att2.n, 0), coalesce(obs.n, 0),
         case when coalesce(att2.n, 0) <> coalesce(obs.n, 0) then 'lignes' else 'contenu modifie' end
    from att2 full join obs on obs.tab = att2.tab and obs.loc = att2.loc
   where coalesce(att2.n, 0) <> coalesce(obs.n, 0)
      or (empreinte and coalesce(att2.comparable, true) and att2.h is distinct from obs.h)
$f$;
do $$
declare v text;
begin
  select string_agg(format('%s [%s] %s : attendu %s lu %s', tab, loc, motif, attendu, lu), '; ') into v from pg_temp.ecarts(true);
  if v is not null then
    raise exception 'GARDE: un autre restaurant perdrait, gagnerait ou verrait modifiees des lignes: %', v;
  end if;
end $$;

\echo '== lignes residuelles portant encore un identifiant efface (tables sans cle vers tenants, conservees)'
select tab, n from apres where loc = any(:'ids'::text[]) order by tab;
commit;
\echo 'effacer: TRANSACTION VALIDEE'

-- Verification apres COMMIT (meme session : la photo d'avant est encore la).
-- Les reglages locaux a la transaction sont perdus au COMMIT : reposes pour la session.
select set_config('effacer.ids', :'ids', false), set_config('effacer.slugs', :'slugs', false) \g /dev/null
truncate apres;
insert into apres :photo;
do $$
begin
  if exists (select 1 from public.tenants
              where id = any(current_setting('effacer.ids')::uuid[]) or slug = any(current_setting('effacer.slugs')::text[])) then
    raise exception 'VERIFICATION: un restaurant vise existe encore';
  end if;
end $$;
-- Les comptes relus ici sont ceux de la production VIVANTE : l'activite normale
-- des autres restaurants depuis le debut peut les faire bouger. Un ecart est donc
-- un AVERTISSEMENT, pas une preuve de dommage : la garde 3 a prouve l'invariance
-- dans l'instantane de la transaction, juste avant le COMMIT.
select coalesce(
         'effacer: AVERTISSEMENT comptes differents apres commit (activite concurrente probable) : '
           || string_agg(format('%s [%s] attendu %s lu %s', tab, loc, attendu, lu), '; '),
         'effacer: verification comptes OK (autres restaurants identiques)') as verif
  from pg_temp.ecarts(false)
\gset
\echo :verif

-- Ce qui reste en base par construction (rapport final).
select 'effacer: residus conserves = ' || concat_ws(' ; ',
         (select string_agg(format('%s : %s ligne(s) portant encore un identifiant efface', tab, n), ', ' order by tab)
            from apres where loc = any(:'ids'::text[])),
         (select string_agg(format('%s : %s ligne(s) passees a tenant_id NULL', a.tab, a.n), ', ' order by a.tab)
            from avant a where a.loc = any(:'ids'::text[]) and a.tab in (select tab from vers_null)),
         (select string_agg(format('groupe %s : %s restaurant(s) restant(s)', g.group_id,
                                   (select count(*) from public.tenants t where t.group_id = g.group_id)), ', ')
            from groupes g),
         'comptes auth.users non effaces (hors decision)',
         'Stripe non touche (client ou abonnement de test eventuel)') as residus
\gset
\echo :residus

-- Controle 9 de l ancien pre-vol MIG5 (fichier retire apres l application de MIG5, meme predicat).
select 'effacer: restaurants vivants sans proprietaire actif = ' || coalesce(string_agg(t.slug, ',' order by t.slug), '(aucun)') as controle9
  from public.tenants t
 where t.deleted_at is null
   and not exists (select 1 from public.admin_users o
                    where o.tenant_id = t.id and 'owner' = any (o.postes)
                      and o.is_active is true and o.deleted_at is null)
\gset
\echo :controle9
