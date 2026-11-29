-- Reprise des cles de sujet des rappels (conception-lot2 C.11, N1, F.1).
--
-- POURQUOI CE TEST EXISTE. reminders.subject_key est lue par son destinataire,
-- et la cuisine recoit le rappel "commande pas commencee". La cle portait
-- orders.id ('<orders.id>' ou '<orders.id>@<ready_at>') : un poste de cuisine
-- lisait donc la cle qui ouvre les montants au convive. La reprise est une
-- FONCTION (public.reprendre_cles_rappels, L2-A) : le nouveau code l'appelle a
-- chaque passage de la tache des rappels, L2-B une derniere fois. L2-A
-- elle-meme ne reprend rien : l'ancien code cherche ses rappels par orders.id,
-- et des cles reprises avant lui donnaient une alerte en double par rappel
-- ouvert (audits S6, F5). La reprise doit etre exacte (suffixe '@<date>'
-- garde, autres regles intactes), sans effet a la seconde passe, bornee par la
-- date quand on le lui demande, et ne jamais buter sur la contrainte d'unicite.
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

select plan(15);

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

-- L2-A seule n'a repris aucune cle (le temoin ci-dessus le dit : 2 cles sur
-- orders.id). Une ligne ANCIENNE, hors de la borne de date, pour le cas borne.
insert into public.reminders (id, tenant_id, rule, subject_key, recipient_id, created_at) values
  ('c2000000-0000-4000-8000-000000000805', 'c2000000-0000-4000-8000-00000000000a', 'order_not_started',
   'c2000000-0000-4000-8000-000000000304', 'c2000000-0000-4000-8000-000000000204', now() - interval '30 days');
select is(public.reprendre_cles_rappels(now() - interval '6 hours'), 2::bigint,
  'reprise bornee a 6 heures : les deux cles recentes, pas la ligne de 30 jours');
select is((select subject_key from public.reminders where id = 'c2000000-0000-4000-8000-000000000805'),
  'c2000000-0000-4000-8000-000000000304', 'temoin : la ligne ancienne garde sa cle tant que la reprise est bornee');
delete from public.reminders where id = 'c2000000-0000-4000-8000-000000000805';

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

-- Seconde passe : rien ne change (la tache des rappels l'appelle a chaque passage).
create temp table lot2_apres1 as select id, subject_key from public.reminders;
select is(public.reprendre_cles_rappels(), 0::bigint, 'seconde passe : zero ligne reprise');
select set_eq('select id, subject_key from public.reminders', 'select id, subject_key from lot2_apres1',
  'seconde passe : aucune cle ne change');
select is((select count(*) from public.reminders), 4::bigint, 'la reprise ne cree ni ne supprime aucun rappel');

-- Doublon : l'ancien code a ecrit une cle sur orders.id pour un rappel que le
-- nouveau code a deja (meme regle, meme destinataire, meme niveau). La reprise
-- ne bute pas sur reminders_once : elle laisse la ligne, L2-B la retirera.
insert into public.reminders (id, tenant_id, rule, subject_key, recipient_id) values
  ('c2000000-0000-4000-8000-000000000806', 'c2000000-0000-4000-8000-00000000000a', 'order_not_started',
   'c2000000-0000-4000-8000-000000000301', 'c2000000-0000-4000-8000-000000000204');
select lives_ok('select public.reprendre_cles_rappels()', 'un doublon ne fait pas echouer la reprise');
select is((select subject_key from public.reminders where id = 'c2000000-0000-4000-8000-000000000806'),
  'c2000000-0000-4000-8000-000000000301', 'le doublon est laisse tel quel (retire par L2-B)');

-- Droits : la tache planifiee seule (cle de service).
select ok(not has_function_privilege('authenticated', 'public.reprendre_cles_rappels(timestamptz)', 'execute')
      and not has_function_privilege('anon', 'public.reprendre_cles_rappels(timestamptz)', 'execute'),
  'ni anon ni authenticated n''executent la reprise');
select ok(has_function_privilege('service_role', 'public.reprendre_cles_rappels(timestamptz)', 'execute'),
  'temoin : service_role l''execute');

select * from finish();
rollback;
