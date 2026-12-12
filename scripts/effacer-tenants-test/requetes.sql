-- Requetes partagees par inventaire.sql et effacer.sql (inclus par \ir).
-- Variables psql attendues : ids ('{uuid,uuid}') et dossiers ('{id,slug,...}').
-- Ne modifie RIEN : chaque bloc construit le texte d'une requete et le range
-- dans une variable psql (\gset). Tout est calcule depuis le catalogue
-- (pg_class, pg_attribute, pg_constraint), aucune liste de tables en dur.
--
-- Schemas couverts : tous, sauf ceux de PostgreSQL et ceux geres par Supabase
-- (auth, storage, realtime, extensions, vault...). Le schema `archive` de la
-- production est donc couvert, comme public et private.
\set schemas_exclus '^(pg_|information_schema$|auth$|storage$|realtime$|_realtime$|extensions$|graphql|vault$|pgsodium|net$|supabase_|cron$|pgbouncer$|_analytics$|pgtle$|topology$|tiger)'

-- 1. :photo, une requete (tab, loc, n, h) : nombre de lignes de chaque table
--    applicative, par restaurant, et empreinte h (somme des hashtextextended des
--    lignes entieres) qui change si une ligne est MODIFIEE sans que le compte
--    bouge. loc vaut l'id du restaurant, '(null)' pour une ligne sans
--    restaurant, '(global)' pour une table sans lien avec tenants.
--    Table sans tenant_id mais rattachee par cle etrangere a une table qui en a
--    une (user_preferences -> admin_users) : comptee au restaurant du parent.
--    ponytail: un seul saut de parent ; aucune chaine de deux tables sans
--    tenant_id dans le schema (verifie le 2026-12-11), sinon '(null)'.
with t as (
  select c.oid, c.oid::regclass::text as nom,
         exists (select 1 from pg_attribute a
                  where a.attrelid = c.oid and a.attname = 'tenant_id' and a.attnum > 0 and not a.attisdropped) as a_tid
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where c.relkind in ('r', 'p') and not c.relispartition and n.nspname !~ :'schemas_exclus'
), parent as (
  select distinct on (f.conrelid) f.conrelid, f.confrelid,
         (select string_agg(format('e.%I = p.%I', a1.attname, a2.attname), ' and ')
            from unnest(f.conkey, f.confkey) as k(c1, c2)
            join pg_attribute a1 on a1.attrelid = f.conrelid and a1.attnum = k.c1
            join pg_attribute a2 on a2.attrelid = f.confrelid and a2.attnum = k.c2) as cond
    from pg_constraint f join t tp on tp.oid = f.confrelid and tp.a_tid
   where f.contype = 'f'
   order by f.conrelid, f.oid
)
select string_agg(case
         when t.a_tid then format('select %L::text as tab, coalesce(e.tenant_id::text, %L) as loc, count(*)::bigint as n, coalesce(sum(hashtextextended(e::text, 0)), 0) as h from %s e group by 2', t.nom, '(null)', t.nom)
         when t.oid = 'public.tenants'::regclass then format('select %L::text, e.id::text, count(*)::bigint, coalesce(sum(hashtextextended(e::text, 0)), 0) from public.tenants e group by 2', t.nom)
         when p.conrelid is not null then format('select %L::text, coalesce(p.tenant_id::text, %L), count(*)::bigint, coalesce(sum(hashtextextended(e::text, 0)), 0) from %s e left join %s p on %s group by 2', t.nom, '(null)', t.nom, p.confrelid::regclass, p.cond)
         else format('select %L::text, %L, count(*)::bigint, coalesce(sum(hashtextextended(e::text, 0)), 0) from %s e', t.nom, '(global)', t.nom)
       end, E'\nunion all ' order by t.nom) as photo
  from t left join parent p on p.conrelid = t.oid
\gset

-- 2. :refs, une requete (contrainte, referencante, referencee, action, pointant, autres)
--    pour CHAQUE cle etrangere qui vise une table pouvant perdre des lignes
--    (tenants et tout ce qui en descend par ON DELETE CASCADE).
--    pointant : lignes qui visent une ligne d'un restaurant vise ;
--    autres   : parmi elles, celles qui n'appartiennent PAS a un restaurant vise.
--    autres > 0 = l'effacement toucherait (cascade, SET NULL) ou serait bloque
--    par une ligne d'un AUTRE restaurant.
with recursive ferm(oid) as (
  select 'public.tenants'::regclass::oid
  union
  select f.conrelid from pg_constraint f join ferm on f.confrelid = ferm.oid
   where f.contype = 'f' and f.confdeltype = 'c'
), t as (
  select c.oid,
         exists (select 1 from pg_attribute a
                  where a.attrelid = c.oid and a.attname = 'tenant_id' and a.attnum > 0 and not a.attisdropped) as a_tid
    from pg_class c
), parent as (
  select distinct on (f.conrelid) f.conrelid, f.confrelid,
         (select string_agg(format('x.%I = y.%I', a1.attname, a2.attname), ' and ')
            from unnest(f.conkey, f.confkey) as k(c1, c2)
            join pg_attribute a1 on a1.attrelid = f.conrelid and a1.attnum = k.c1
            join pg_attribute a2 on a2.attrelid = f.confrelid and a2.attnum = k.c2) as cond
    from pg_constraint f join t tp on tp.oid = f.confrelid and tp.a_tid
   where f.contype = 'f'
   order by f.conrelid, f.oid
), fk as (
  select f.oid, f.conname, f.conrelid, f.confrelid, f.confdeltype,
         (select string_agg(format('r.%I = p.%I', a1.attname, a2.attname), ' and ')
            from unnest(f.conkey, f.confkey) as k(c1, c2)
            join pg_attribute a1 on a1.attrelid = f.conrelid and a1.attnum = k.c1
            join pg_attribute a2 on a2.attrelid = f.confrelid and a2.attnum = k.c2) as cond
    from pg_constraint f
   where f.contype = 'f' and f.confrelid in (select oid from ferm)
), ids as (select format('%L::uuid[]', :'ids') as v)
select string_agg(format(
         'select %L::text as contrainte, %L::text as referencante, %L::text as referencee, %L::text as action, count(*)::bigint as pointant, (count(*) filter (where %s))::bigint as autres from %s r join %s p on %s where %s',
         fk.conname, fk.conrelid::regclass, fk.confrelid::regclass,
         case fk.confdeltype when 'a' then 'no action' when 'r' then 'restrict' when 'c' then 'cascade'
                             when 'n' then 'set null' when 'd' then 'set default' end,
         -- la ligne referencante n'est PAS a un restaurant vise
         case when tr.a_tid then format('r.tenant_id is null or not (r.tenant_id = any(%s))', ids.v)
              when fk.conrelid = 'public.tenants'::regclass then format('not (r.id = any(%s))', ids.v)
              when pr.conrelid is not null then format('not exists (select 1 from %s y where %s and y.tenant_id = any(%s))',
                                                       pr.confrelid::regclass, replace(pr.cond, 'x.', 'r.'), ids.v)
              else 'true' end,
         fk.conrelid::regclass, fk.confrelid::regclass, fk.cond,
         -- la ligne referencee est a un restaurant vise
         case when tp.a_tid then format('p.tenant_id = any(%s)', ids.v)
              when fk.confrelid = 'public.tenants'::regclass then format('p.id = any(%s)', ids.v)
              when pp.conrelid is not null then format('exists (select 1 from %s y where %s and y.tenant_id = any(%s))',
                                                       pp.confrelid::regclass, replace(pp.cond, 'x.', 'p.'), ids.v)
              else 'true' end),
       E'\nunion all ' order by fk.conname, fk.oid) as refs
  from fk cross join ids
  join t tr on tr.oid = fk.conrelid
  join t tp on tp.oid = fk.confrelid
  left join parent pr on pr.conrelid = fk.conrelid and not tr.a_tid
  left join parent pp on pp.conrelid = fk.confrelid and not tp.a_tid
\gset

-- 3. :liens_fichiers, une requete (tab, col, n) : lignes d'AUTRES restaurants dont
--    une colonne texte contient l'adresse d'un fichier Storage des restaurants
--    vises (dossier de premier niveau = id ou slug, cf. src/app/api/upload/route.ts
--    et scripts/seed-demo.ts).
with t as (
  select c.oid, c.oid::regclass::text as nom,
         exists (select 1 from pg_attribute a
                  where a.attrelid = c.oid and a.attname = 'tenant_id' and a.attnum > 0 and not a.attisdropped) as a_tid
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where c.relkind in ('r', 'p') and not c.relispartition and n.nspname !~ :'schemas_exclus'
), motifs as (
  select format('%L::text[]', array_agg('%/storage/v1/%/' || d || '/%')) as v
    from unnest(:'dossiers'::text[]) as d
), ids as (select format('%L::uuid[]', :'ids') as v)
select coalesce(string_agg(format(
         'select %L::text as tab, %L::text as col, count(*)::bigint as n from %s where (%s) and %I::text like any(%s)',
         t.nom, a.attname, t.nom,
         case when t.a_tid then format('tenant_id is null or not (tenant_id = any(%s))', ids.v)
              else format('not (id = any(%s))', ids.v) end,
         a.attname, motifs.v), E'\nunion all ' order by t.nom, a.attnum),
       'select null::text as tab, null::text as col, 0::bigint as n where false') as liens_fichiers
  from t
  join pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped
  join pg_type ty on ty.oid = a.atttypid
  cross join motifs cross join ids
 where (t.a_tid or t.oid = 'public.tenants'::regclass)
   and ty.typname in ('text', 'varchar', 'jsonb', 'json', '_text', '_varchar')
\gset
