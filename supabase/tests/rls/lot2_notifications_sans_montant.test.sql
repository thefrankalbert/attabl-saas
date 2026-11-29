-- Notifications communes sans montant apres L2-B (conception-lot2 C.6 point 4,
-- F.1).
--
-- POURQUOI CE TEST EXISTE. La notification "Nouvelle commande" etait ecrite
-- pour TOUT le restaurant (user_id nul) avec le total dans le corps
-- ("Table T1, 3 articles - 12 500 FCFA"). Tout membre la lit, cuisine
-- comprise, et la table est dans la publication temps reel : c'etait un canal
-- d'argent. L2-B retire le montant des lignes existantes (le code du lot 2
-- n'en ecrit plus). Le nettoyage est NON REVERSIBLE : il ne doit toucher que
-- ce qui est vise.
--
-- COMMENT. Le test REJOUE le bloc de nettoyage tel qu'il est ecrit dans L2-B
-- (entre ses marques @nettoyage-notifications), sur des lignes inserees ici.
-- Il ne depend donc pas du moment ou L2-B est appliquee : le fichier est lu
-- dans supabase/migrations-differees/ tant qu'il y attend, puis dans
-- supabase/migrations/ une fois deplace (nom en *_lot2_b_fermeture_lectures_argent.sql).
--
-- TEMOINS. Une notification personnelle (user_id renseigne) avec le meme
-- titre et le meme corps, et une notification commune d'un autre titre avec un
-- montant : toutes deux restent intactes. Le compte avant nettoyage prouve que
-- la notification visee portait bien un montant.
--
-- Execution: scripts/run-pgtap.sh, ou psql "$LOCAL_DB" -f ce fichier depuis la
-- racine du depot.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
\ir ../lot2_jeu_commun.sql

insert into public.notifications (id, tenant_id, user_id, type, title, body) values
  ('c2000000-0000-4000-8000-000000000701', 'c2000000-0000-4000-8000-00000000000a', null, 'info',
   'Nouvelle commande', 'Table T1, 3 articles - 12 500 FCFA'),
  ('c2000000-0000-4000-8000-000000000702', 'c2000000-0000-4000-8000-00000000000a',
   'c2000000-0000-4000-8000-000000000101', 'info', 'Nouvelle commande', 'Table T1, 3 articles - 12 500 FCFA'),
  ('c2000000-0000-4000-8000-000000000703', 'c2000000-0000-4000-8000-00000000000a', null, 'info',
   'Commande prete', 'Table T1 - 12 500 FCFA'),
  ('c2000000-0000-4000-8000-000000000704', 'c2000000-0000-4000-8000-00000000000a', null, 'info',
   'Nouvelle commande a emporter', 'Comptoir - 3 500 FCFA');

create temp table lot2_avant as
select count(*) as n from public.notifications
 where user_id is null and title like 'Nouvelle commande%' and body like '%FCFA%';

\set l2b_fichier `ls supabase/migrations-differees/A_DATER_lot2_b_fermeture_lectures_argent.sql supabase/migrations/*_lot2_b_fermeture_lectures_argent.sql 2>/dev/null | head -1`
\set nettoyage `sed -n '/@nettoyage-notifications:debut/,/@nettoyage-notifications:fin/p' "$(ls supabase/migrations-differees/A_DATER_lot2_b_fermeture_lectures_argent.sql supabase/migrations/*_lot2_b_fermeture_lectures_argent.sql 2>/dev/null | head -1)"`
:nettoyage

select plan(8);

select isnt(:'l2b_fichier'::text, ''::text, 'le fichier de L2-B est trouve (differe ou deplace)');
select is((select n from lot2_avant), 2::bigint,
  'temoin : avant le nettoyage, deux notifications communes "Nouvelle commande" portaient un montant');
select is((select count(*) from public.notifications
            where user_id is null and title like 'Nouvelle commande%' and body like '%FCFA%'), 0::bigint,
  'apres le nettoyage : aucune notification commune "Nouvelle commande" ne porte de montant');
select is((select body from public.notifications where id = 'c2000000-0000-4000-8000-000000000701'),
  'Table T1, 3 articles', 'notification commune : le montant est retire, le reste du corps est garde');
select is((select body from public.notifications where id = 'c2000000-0000-4000-8000-000000000704'),
  'Comptoir', 'notification commune "Nouvelle commande a emporter" : le montant est retire aussi');
select is((select body from public.notifications where id = 'c2000000-0000-4000-8000-000000000702'),
  'Table T1, 3 articles - 12 500 FCFA', 'temoin : une notification personnelle (user_id renseigne) est intacte');
select is((select body from public.notifications where id = 'c2000000-0000-4000-8000-000000000703'),
  'Table T1 - 12 500 FCFA', 'temoin : une notification commune d''un autre titre est intacte');
select is((select count(*) from public.notifications where tenant_id = 'c2000000-0000-4000-8000-00000000000a'), 4::bigint,
  'le nettoyage ne supprime aucune notification');

select * from finish();
rollback;
