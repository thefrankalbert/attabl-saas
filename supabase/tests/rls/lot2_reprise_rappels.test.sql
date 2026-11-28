-- Reprise des cles de sujet des rappels (conception-lot2 C.11, N1, F.1).
--
-- POURQUOI CE TEST EXISTE. reminders.subject_key est lue par son destinataire,
-- et la cuisine recoit le rappel "commande pas commencee". La cle portait
-- orders.id ('<orders.id>' ou '<orders.id>@<ready_at>') : un poste de cuisine
-- lisait donc la cle qui ouvre les montants au convive. L2-A reprend les cles
-- ouvertes sur kitchen_id ; L2-B rejoue la MEME instruction pour les cles que
-- l'ancien code aura encore ecrites entre-temps. Elle doit donc etre exacte
-- (suffixe '@<date>' garde, autres regles intactes) et sans effet a la
-- seconde passe.
--
-- Le bloc rejoue est extrait TEL QUEL de la migration, entre ses marqueurs
-- @reprise-rappels:debut et @reprise-rappels:fin.
--
-- TEMOINS. Avant la reprise, la recherche trouve bien les deux orders.id dans
-- les cles. Une regle d'une autre nature (pre_service_stock) dont la cle
-- commence pourtant par un orders.id n'est pas touchee : la reprise est bornee
-- par la regle, pas seulement par la forme de la cle.
--
-- Execution: scripts/run-pgtap.sh, ou psql "$LOCAL_DB" -f ce fichier depuis la
-- racine du depot.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
\ir ../lot2_jeu_commun.sql

select plan(8);

insert into public.reminders (id, tenant_id, rule, subject_key, recipient_id) values
  ('c2000000-0000-4000-8000-000000000801', 'c2000000-0000-4000-8000-00000000000a', 'order_not_started',
   'c2000000-0000-4000-8000-000000000301', 'c2000000-0000-4000-8000-000000000204'),
  ('c2000000-0000-4000-8000-000000000802', 'c2000000-0000-4000-8000-00000000000a', 'order_ready_not_served',
   'c2000000-0000-4000-8000-000000000302@2026-11-28T10:00:00.000Z', 'c2000000-0000-4000-8000-000000000211'),
  ('c2000000-0000-4000-8000-000000000803', 'c2000000-0000-4000-8000-00000000000a', 'pre_service_stock',
   'c2000000-0000-4000-8000-000000000303', 'c2000000-0000-4000-8000-000000000201'),
  ('c2000000-0000-4000-8000-000000000804', 'c2000000-0000-4000-8000-00000000000a', 'weekly_coach',
   '2026-W48', 'c2000000-0000-4000-8000-000000000201');

create temp table lot2_ids as select o.id::text as id, o.kitchen_id from public.orders o;

select is((select count(*) from public.reminders r
            where r.rule in ('order_not_started', 'order_ready_not_served')
              and exists (select 1 from lot2_ids i where strpos(r.subject_key, i.id) > 0)), 2::bigint,
  'temoin : avant la reprise, les deux cles de commande contiennent un orders.id');

-- Bloc de la migration, tel quel.
\set bloc `sed -n '/@reprise-rappels:debut/,/@reprise-rappels:fin/p' supabase/migrations/20261128130000_lot2_a_lectures_argent_additif.sql`
:bloc

select is((select count(*) from public.reminders r
            where r.rule in ('order_not_started', 'order_ready_not_served')
              and exists (select 1 from lot2_ids i where strpos(r.subject_key, i.id) > 0)), 0::bigint,
  'apres la reprise : aucune cle des deux regles de commande ne contient un orders.id');
select is((select subject_key from public.reminders where id = 'c2000000-0000-4000-8000-000000000801'),
          (select kitchen_id::text from lot2_ids where id = 'c2000000-0000-4000-8000-000000000301'),
  'order_not_started : la cle est le kitchen_id de la commande');
select is((select subject_key from public.reminders where id = 'c2000000-0000-4000-8000-000000000802'),
          (select kitchen_id::text from lot2_ids where id = 'c2000000-0000-4000-8000-000000000302') || '@2026-11-28T10:00:00.000Z',
  'order_ready_not_served : la cle commence par le kitchen_id et garde le suffixe @<date>');
select is((select subject_key from public.reminders where id = 'c2000000-0000-4000-8000-000000000803'),
          'c2000000-0000-4000-8000-000000000303',
  'temoin : une autre regle dont la cle commence par un orders.id est intacte');
select is((select subject_key from public.reminders where id = 'c2000000-0000-4000-8000-000000000804'), '2026-W48',
  'une autre regle (weekly_coach) est intacte');

-- Seconde passe : rien ne change (L2-B rejoue la meme instruction).
create temp table lot2_apres1 as select id, subject_key from public.reminders;
:bloc
select set_eq('select id, subject_key from public.reminders', 'select id, subject_key from lot2_apres1',
  'seconde passe : aucune cle ne change');
select is((select count(*) from public.reminders), 4::bigint, 'la reprise ne cree ni ne supprime aucun rappel');

select * from finish();
rollback;
