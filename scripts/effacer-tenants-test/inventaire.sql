-- Inventaire en LECTURE SEULE (transaction READ ONLY, annulee a la fin).
-- Lance par scripts/effacer-tenants-test.sh. Variables psql : ids, slugs, dossiers.
-- Les lignes `controle: <nom> <n>` sont lues par le script (refus si anormal).
\set ON_ERROR_STOP 1
\pset footer off
begin transaction isolation level repeatable read read only;
\ir requetes.sql

\echo '== restaurants vises'
select id, slug, name, deleted_at, group_id from public.tenants where id = any(:'ids'::uuid[]) order by slug;
select 'controle: cibles_resolues ' || count(*) from public.tenants
 where id = any(:'ids'::uuid[]) and slug = any(:'slugs'::text[]);
select 'controle: cibles_protegees ' || count(*) from public.tenants
 where (id = any(:'ids'::uuid[]) or slug = any(:'slugs'::text[]))
   and slug in ('atfood-demo-apple', '__platform');

\echo '== lignes des restaurants vises, par table (tenant_id direct ou via la table parente)'
select tab, n from (:photo) p where loc = any(:'ids'::text[]) order by tab;

\echo '== cles etrangeres vers des lignes qui disparaitraient : SANS cascade (bloquent ou modifient), et toute ligne d un AUTRE restaurant'
select contrainte, referencante, referencee, action, pointant, autres from (:refs) r
 where action <> 'cascade' or autres > 0 order by action, contrainte;
select 'controle: references_autres_restaurants ' || coalesce(sum(autres), 0) from (:refs) r;
select 'controle: blocages_sans_cascade ' || coalesce(sum(pointant), 0) from (:refs) r
 where action in ('no action', 'restrict');

\echo '== fichiers Storage (dossier de premier niveau = id ou slug du restaurant)'
select bucket_id, split_part(name, '/', 1) as dossier, count(*) as fichiers
  from storage.objects where split_part(name, '/', 1) = any(:'dossiers'::text[])
 group by 1, 2 order by 1, 2;
\echo '== lignes d AUTRES restaurants qui citent un de ces fichiers (attendu : aucune)'
select tab, col, n from (:liens_fichiers) l where n > 0 order by 1, 2;
select 'controle: fichiers_cites_ailleurs ' || coalesce(sum(n), 0) from (:liens_fichiers) l;

\echo '== comptes de connexion rattaches UNIQUEMENT a ces restaurants (NON effaces, hors decision)'
select u.id, u.email from auth.users u
 where exists (select 1 from public.admin_users a where a.user_id = u.id and a.tenant_id = any(:'ids'::uuid[]))
   and not exists (select 1 from public.admin_users a where a.user_id = u.id and not (a.tenant_id = any(:'ids'::uuid[])))
 order by u.email;

\echo '== photo de reference : lignes par table pour TOUS les autres restaurants (tab | loc | n)'
select tab, loc, n from (:photo) p where not (loc = any(:'ids'::text[])) order by tab, loc;

rollback;
