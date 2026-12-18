-- Retours des testeurs de la beta (20261205200000_retours_beta_additif).
--
-- Table de plateforme fermee a l'insertion pour anon et authenticated (le
-- serveur ecrit avec service_role apres limite de debit, pot de miel et zod).
-- Lecture et traitement: super administrateur en aal2 seulement. Temoins
-- positifs (super administrateur aal2 lit et modifie) ET negatifs (anon, membre
-- ordinaire, aal1, reecriture du texte, numero sans accord ou sans indicatif).
-- Declencheur: la date de traitement n'est posee qu'au PASSAGE vers traite ou
-- ecarte, le numero WhatsApp est efface a ce moment-la.
--
-- Execution: psql "$LOCAL_DB" -f supabase/tests/rls/beta_feedback_rls.test.sql
begin;
-- Super administrateur : un code TOTP recent est exige pour ecrire (20261214200000).
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(38);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values
  ('fb000000-0000-4000-8000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'beta-sa@test.local', 'x', now(), now()),
  ('fb000000-0000-4000-8000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'beta-proprio@test.local', 'x', now(), now());

insert into public.tenants (id, slug, name, is_active, subscription_plan, subscription_status)
values
  ('fb000000-0000-4000-8000-0000000000c1', 'beta-plateforme', 'Plateforme beta', true, 'business', 'active'),
  ('fb000000-0000-4000-8000-0000000000c2', 'beta-restaurant', 'Restaurant beta', true, 'business', 'active');

-- Un proprietaire par restaurant (index admin_users_un_proprietaire).
set local request.jwt.claim.role = 'service_role';
-- `postes` et non `role` : la colonne role sera retiree par MIG5 (refonte des roles).
insert into public.admin_users (tenant_id, user_id, email, postes, is_active, is_super_admin)
values
  ('fb000000-0000-4000-8000-0000000000c1', 'fb000000-0000-4000-8000-0000000000a1', 'beta-sa@test.local', '{owner}', true, true),
  ('fb000000-0000-4000-8000-0000000000c2', 'fb000000-0000-4000-8000-0000000000a2', 'beta-proprio@test.local', '{owner}', true, false);
set local request.jwt.claim.role = '';

-- Deux retours poses par le serveur (ici: le proprietaire de la base).
insert into public.beta_feedback (id, prenom, type_commerce, type_retour, note_globale, fonctions_testees, appareil, ce_qui_coince, gravite, ecran, recontact, whatsapp)
values
  ('fb000000-0000-4000-8000-0000000000f1', 'Awa', 'restaurant', 'experience', 4, '{caisse}', 'iphone', 'Le bouton Payer ne repond pas.', 'bloquant', 'Caisse', true, '+226 70 00 00 00');
insert into public.beta_feedback (id, prenom, type_commerce, type_retour, titre, description, importance, recontact)
values
  ('fb000000-0000-4000-8000-0000000000f2', 'Issa', 'hotel', 'fonctionnalite', 'Photo par plat', 'Ajouter une photo pour chaque plat.', 'bonus', false);

-- 1-2. anon: ni insertion directe par la cle publique, ni lecture.
set local role anon;
select throws_ok(
  $$insert into public.beta_feedback (prenom, type_commerce, type_retour, note_globale, appareil)
    values ('Spam', 'autre', 'experience', 1, 'iphone')$$,
  '42501', null, 'anon: insertion directe refusee');
select throws_ok('select count(*) from public.beta_feedback', '42501', null, 'anon: lecture refusee');
reset role;

-- 3-5. Membre ordinaire (proprietaire d'un restaurant, pas super administrateur), aal2.
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"fb000000-0000-4000-8000-0000000000a2","role":"authenticated","aal":"aal2"}';
select throws_ok(
  $$insert into public.beta_feedback (prenom, type_commerce, type_retour, note_globale, appareil)
    values ('Spam', 'autre', 'experience', 1, 'iphone')$$,
  '42501', null, 'membre ordinaire: insertion refusee');
select is((select count(*) from public.beta_feedback where id in ('fb000000-0000-4000-8000-0000000000f1', 'fb000000-0000-4000-8000-0000000000f2'))::int, 0, 'membre ordinaire: 0 ligne visible');
-- Un UPDATE filtre par la RLS ne leve rien: on constate l'effet apres coup, en proprietaire.
update public.beta_feedback set statut = 'traite';
reset role;
select is((select count(*) from public.beta_feedback where statut = 'traite' and id in ('fb000000-0000-4000-8000-0000000000f1', 'fb000000-0000-4000-8000-0000000000f2'))::int, 0,
  'membre ordinaire: 0 ligne modifiee');
set local role authenticated;

-- 6-7. Super administrateur en aal1 (mot de passe seul): aucun droit.
set local "request.jwt.claims" = '{"sub":"fb000000-0000-4000-8000-0000000000a1","role":"authenticated","aal":"aal1"}';
select is((select count(*) from public.beta_feedback where id in ('fb000000-0000-4000-8000-0000000000f1', 'fb000000-0000-4000-8000-0000000000f2'))::int, 0, 'super administrateur aal1: 0 ligne visible');
update public.beta_feedback set statut = 'traite';
reset role;
select is((select count(*) from public.beta_feedback where statut = 'traite' and id in ('fb000000-0000-4000-8000-0000000000f1', 'fb000000-0000-4000-8000-0000000000f2'))::int, 0,
  'super administrateur aal1: 0 ligne modifiee');
set local role authenticated;

-- 8-9. Super administrateur en aal2: temoins positifs.
select set_config('request.jwt.claims', jsonb_build_object('sub','fb000000-0000-4000-8000-0000000000a1','role','authenticated','aal','aal2','amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',floor(extract(epoch from now()))::bigint)))::text, true);
select is((select count(*) from public.beta_feedback where id in ('fb000000-0000-4000-8000-0000000000f1', 'fb000000-0000-4000-8000-0000000000f2'))::int, 2, 'super administrateur aal2: voit les 2 retours (temoin positif)');
update public.beta_feedback set statut = 'en_cours' where id = 'fb000000-0000-4000-8000-0000000000f1';
reset role;
select is((select statut from public.beta_feedback where id = 'fb000000-0000-4000-8000-0000000000f1'), 'en_cours',
  'super administrateur aal2: met a jour le statut (temoin positif)');
set local role authenticated;

-- 10-11. Le texte du testeur et la date de traitement ne sont pas reecrivables.
select throws_ok(
  $$update public.beta_feedback set ce_qui_coince = 'Texte reecrit par un administrateur.' where id = 'fb000000-0000-4000-8000-0000000000f1'$$,
  '42501', null, 'super administrateur aal2: reecriture du texte du testeur refusee');
select throws_ok(
  $$update public.beta_feedback set traite_le = now() where id = 'fb000000-0000-4000-8000-0000000000f1'$$,
  '42501', null, 'super administrateur aal2: ecriture directe de traite_le refusee');

-- 12-14. Passage en traite: date et auteur poses, numero efface.
update public.beta_feedback set statut = 'traite', note_interne = 'Corrige' where id = 'fb000000-0000-4000-8000-0000000000f1';
select isnt((select traite_le from public.beta_feedback where id = 'fb000000-0000-4000-8000-0000000000f1'), null,
  'passage en traite: traite_le pose par le declencheur');
select is((select traite_par from public.beta_feedback where id = 'fb000000-0000-4000-8000-0000000000f1'),
  'fb000000-0000-4000-8000-0000000000a1'::uuid, 'passage en traite: traite_par = le super administrateur');
select is((select whatsapp from public.beta_feedback where id = 'fb000000-0000-4000-8000-0000000000f1'), null,
  'passage en traite: numero WhatsApp efface');

-- 15. Ajout de note sur un retour deja traite: la date d'origine reste.
-- now() est fige dans une transaction: on repose une date ancienne (en
-- proprietaire, sans toucher statut donc sans declencheur) pour que le temoin
-- distingue "conservee" de "reecrite a now()".
reset role;
update public.beta_feedback set traite_le = '2020-01-01 00:00:00+00' where id = 'fb000000-0000-4000-8000-0000000000f1';
set local role authenticated;
update public.beta_feedback set statut = 'traite', note_interne = 'Note ajoutee apres coup' where id = 'fb000000-0000-4000-8000-0000000000f1';
select is((select traite_le from public.beta_feedback where id = 'fb000000-0000-4000-8000-0000000000f1'),
  '2020-01-01 00:00:00+00'::timestamptz, 'ajout de note sur un retour traite: traite_le inchange');

-- 16-17. Retour vers en_cours: date et auteur remis a NULL.
update public.beta_feedback set statut = 'en_cours' where id = 'fb000000-0000-4000-8000-0000000000f1';
select is((select traite_le from public.beta_feedback where id = 'fb000000-0000-4000-8000-0000000000f1'), null,
  'retour en en_cours: traite_le remis a NULL');
select is((select traite_par from public.beta_feedback where id = 'fb000000-0000-4000-8000-0000000000f1'), null,
  'retour en en_cours: traite_par remis a NULL');
reset role;

-- 18-20. CHECK de la table (en proprietaire: ils valent pour tout le monde, service_role compris).
select throws_ok(
  $$insert into public.beta_feedback (prenom, type_commerce, type_retour, note_globale, appareil, recontact, whatsapp)
    values ('Awa', 'restaurant', 'experience', 4, 'iphone', false, '+226 70 00 00 00')$$,
  '23514', null, 'CHECK: numero WhatsApp sans recontact refuse');
select throws_ok(
  $$insert into public.beta_feedback (prenom, type_commerce, type_retour, note_globale, appareil, recontact, whatsapp)
    values ('Awa', 'restaurant', 'experience', 4, 'iphone', true, '70 00 00 00')$$,
  '23514', null, 'CHECK: numero WhatsApp sans indicatif + refuse');
select throws_ok(
  $$insert into public.beta_feedback (prenom, type_commerce, type_retour, note_globale, appareil)
    values (E'Awa\nBa', 'restaurant', 'experience', 4, 'iphone')$$,
  '23514', null, 'CHECK: prenom avec retour a la ligne refuse');

-- 21. Temoin positif des CHECK: une experience valide avec numero et retours a la ligne passe.
select lives_ok(
  $$insert into public.beta_feedback (prenom, type_commerce, type_retour, note_globale, appareil, ce_qui_plait, recontact, whatsapp)
    values ('Awa', 'restaurant', 'experience', 5, 'iphone', E'Deux lignes.\nSeconde ligne.', true, '+226 70 00 00 00')$$,
  'CHECK: une experience valide avec indicatif et retours a la ligne passe');

-- 25-27. Champs par sorte: une experience sans note, une idee sans titre, une idee avec note sont refusees.
select throws_ok(
  $$insert into public.beta_feedback (prenom, type_commerce, type_retour, appareil) values ('A', 'autre', 'experience', 'iphone')$$,
  '23514', null, 'CHECK: experience sans note refusee');
select throws_ok(
  $$insert into public.beta_feedback (prenom, type_commerce, type_retour, description, importance) values ('A', 'autre', 'fonctionnalite', 'Une idee assez longue.', 'utile')$$,
  '23514', null, 'CHECK: idee sans titre refusee');
select throws_ok(
  $$insert into public.beta_feedback (prenom, type_commerce, type_retour, titre, description, importance, note_globale) values ('A', 'autre', 'fonctionnalite', 'Titre', 'Une idee assez longue.', 'utile', 3)$$,
  '23514', null, 'CHECK: idee portant une note refusee');
select throws_ok(
  $$insert into public.beta_feedback (prenom, type_commerce, type_retour, note_globale, appareil, fonctions_testees) values ('A', 'autre', 'experience', 3, 'iphone', '{inconnue}')$$,
  '23514', null, 'CHECK: fonction testee inconnue refusee');
select throws_ok(
  $$insert into public.beta_feedback (prenom, type_commerce, type_retour, titre, description, importance, appareil) values ('A', 'autre', 'fonctionnalite', 'Titre', 'Une idee assez longue.', 'utile', 'iphone')$$,
  '23514', null, 'CHECK: idee portant un appareil refusee');
select throws_ok(
  $$insert into public.beta_feedback (prenom, type_commerce, type_retour, titre, description, importance, fonctions_testees) values ('A', 'autre', 'fonctionnalite', 'Titre', 'Une idee assez longue.', 'utile', '{caisse}')$$,
  '23514', null, 'CHECK: idee portant des fonctions testees refusee');
select throws_ok(
  $$insert into public.beta_feedback (prenom, type_commerce, type_retour, note_globale, appareil, titre) values ('A', 'autre', 'experience', 3, 'iphone', 'Titre')$$,
  '23514', null, 'CHECK: experience portant un titre refusee');

-- Avenir et prix (20261213120000_retours_beta_avenir_et_prix): listes fermees,
-- frein seulement sans "oui", rien sur une idee, et le super administrateur ne
-- reecrit pas ces reponses (droits de colonne inchanges).
select lives_ok(
  $$insert into public.beta_feedback (prenom, type_commerce, type_retour, note_globale, appareil, continuer, frein, avis_prix)
    values ('A', 'autre', 'experience', 3, 'iphone', 'peut_etre', 'prix', 'un_peu_cher')$$,
  'CHECK: experience avec avenir, frein et avis sur le prix passe');
select throws_ok(
  $$insert into public.beta_feedback (prenom, type_commerce, type_retour, note_globale, appareil, continuer) values ('A', 'autre', 'experience', 3, 'iphone', 'jamais')$$,
  '23514', null, 'CHECK: continuer hors liste refuse');
select throws_ok(
  $$insert into public.beta_feedback (prenom, type_commerce, type_retour, note_globale, appareil, avis_prix) values ('A', 'autre', 'experience', 3, 'iphone', 'gratuit')$$,
  '23514', null, 'CHECK: avis sur le prix hors liste refuse');
select throws_ok(
  $$insert into public.beta_feedback (prenom, type_commerce, type_retour, note_globale, appareil, continuer, frein) values ('A', 'autre', 'experience', 3, 'iphone', 'oui', 'prix')$$,
  '23514', null, 'CHECK: frein avec un oui refuse');
select throws_ok(
  $$insert into public.beta_feedback (prenom, type_commerce, type_retour, note_globale, appareil, frein) values ('A', 'autre', 'experience', 3, 'iphone', 'prix')$$,
  '23514', null, 'CHECK: frein sans continuer refuse');
select throws_ok(
  $$insert into public.beta_feedback (prenom, type_commerce, type_retour, titre, description, importance, avis_prix) values ('A', 'autre', 'fonctionnalite', 'Titre', 'Une idee assez longue.', 'utile', 'correct')$$,
  '23514', null, 'CHECK: idee portant un avis sur le prix refusee');
set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub','fb000000-0000-4000-8000-0000000000a1','role','authenticated','aal','aal2','amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',floor(extract(epoch from now()))::bigint)))::text, true);
select throws_ok(
  $$update public.beta_feedback set avis_prix = 'correct' where id = 'fb000000-0000-4000-8000-0000000000f1'$$,
  '42501', null, 'super administrateur aal2: reponse du testeur non reecrivable');
reset role;

-- 22-24. Suppression (effacement sur demande d'un testeur): super administrateur aal2 seulement.
set local role anon;
select throws_ok($$delete from public.beta_feedback where id = 'fb000000-0000-4000-8000-0000000000f2'$$,
  '42501', null, 'anon: suppression refusee');
reset role;
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"fb000000-0000-4000-8000-0000000000a2","role":"authenticated","aal":"aal2"}';
delete from public.beta_feedback where id = 'fb000000-0000-4000-8000-0000000000f2';
reset role;
select is((select count(*) from public.beta_feedback where id = 'fb000000-0000-4000-8000-0000000000f2')::int, 1,
  'membre ordinaire: suppression sans effet');
set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub','fb000000-0000-4000-8000-0000000000a1','role','authenticated','aal','aal2','amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',floor(extract(epoch from now()))::bigint)))::text, true);
delete from public.beta_feedback where id = 'fb000000-0000-4000-8000-0000000000f2';
reset role;
select is((select count(*) from public.beta_feedback where id = 'fb000000-0000-4000-8000-0000000000f2')::int, 0,
  'super administrateur aal2: suppression effective (temoin positif)');

select * from finish();
rollback;
