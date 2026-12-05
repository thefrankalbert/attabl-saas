-- Lot 3 des roles : code du responsable, autorisation a usage unique, blocages.
-- conception-lot3 E.1 (lot3_niveau_membre_parite, lot3_code_responsable,
-- lot3_blocage_code, lot3_autorisation_usage_unique). Chaque regle a un temoin
-- positif ET un temoin negatif.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(50);

\ir ../lot2_jeu_commun.sql

-- Identifiants du jeu commun (restaurant A) :
--   01 owner, 02 manager, 06 cashier, 07 reception, 11 waiter S1, 04 cook.
-- Reglages pour la parite : un reglage par personne et un reglage par poste.
update public.admin_users set permission_overrides = '{"orders.refund": true, "orders.cancel": false}'::jsonb
 where id = 'c2000000-0000-4000-8000-000000000208';
insert into public.poste_permissions (tenant_id, poste, permissions)
values ('c2000000-0000-4000-8000-00000000000a', 'bartender', '{"orders.discount": true}'::jsonb);

-- Niveau resolu PAR LA SESSION du membre (tenant_permission_level) : on pose
-- son jeton, comme PostgREST.
create function pg_temp.niveau_session(p_user uuid, p_tenant uuid, p_perm text) returns text
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
                     json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  return public.tenant_permission_level(p_tenant, p_perm);
end $$;

-- 1. Parite : niveau_droit_membre = tenant_permission_level pour tous les
-- membres des deux restaurants et les 22 droits.
select is(
  (select count(*)::int from public.admin_users au cross join unnest(private.codes_droits()) c(code)
    where au.tenant_id in ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-00000000000b')
      and private.niveau_droit_membre(au.id, c.code)
          is distinct from pg_temp.niveau_session(au.user_id, au.tenant_id, c.code)),
  0, 'parite : niveau_droit_membre = tenant_permission_level (15 membres x 22 droits)');
-- Temoin : la comparaison VOIT une difference (matrice seule, sans reglage).
select ok(
  (select count(*) from public.admin_users au cross join unnest(private.codes_droits()) c(code)
    where au.id in ('c2000000-0000-4000-8000-000000000208', 'c2000000-0000-4000-8000-000000000209')
      and (select m.niveau from private.matrice_postes() m
            where m.poste = au.postes[1] and m.droit = c.code)
          is distinct from private.niveau_droit_membre(au.id, c.code)) > 0,
  'temoin : sans les reglages, la comparaison trouve des differences');
select is(private.niveau_droit_membre('c2000000-0000-4000-8000-000000000208', 'orders.refund'), 'full',
          'reglage par personne lu (vente : rembourser en entier)');
select is(private.niveau_droit_membre('c2000000-0000-4000-8000-000000000208', 'orders.cancel'), null,
          'reglage par personne lu (vente : annuler retire)');
update public.admin_users set is_active = false where id = 'c2000000-0000-4000-8000-000000000205';
select is(private.niveau_droit_membre('c2000000-0000-4000-8000-000000000205', 'menu.view'), null,
          'membre desactive : aucun niveau');
select is(private.niveau_droit_membre('c2000000-0000-4000-8000-000000000204', 'menu.view'), 'full',
          'temoin : membre actif a son niveau');
reset role;
select set_config('request.jwt.claims', '', true);

-- 2. Definir son code.
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000102","role":"authenticated"}';
select lives_ok($$ select public.definir_mon_code('c2000000-0000-4000-8000-00000000000a', '482913') $$,
                'le gerant definit son code');
select throws_ok($$ select public.definir_mon_code('c2000000-0000-4000-8000-00000000000a', '123456') $$,
                 '22023', null, 'suite croissante refusee');
select throws_ok($$ select public.definir_mon_code('c2000000-0000-4000-8000-00000000000a', '777777') $$,
                 '22023', null, 'chiffre repete refuse');
select throws_ok($$ select public.definir_mon_code('c2000000-0000-4000-8000-00000000000a', '98a765') $$,
                 '22023', null, 'code non numerique refuse');
select is(public.mon_code_defini('c2000000-0000-4000-8000-00000000000a'), true, 'mon_code_defini vrai pour le gerant');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000101","role":"authenticated"}';
select lives_ok($$ select public.definir_mon_code('c2000000-0000-4000-8000-00000000000a', '731946') $$,
                'le proprietaire definit son code');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select throws_ok($$ select public.definir_mon_code('c2000000-0000-4000-8000-00000000000a', '482913') $$,
                 '42501', null, 'caissier (actes bornes) : pas de code');
select is(public.mon_code_defini('c2000000-0000-4000-8000-00000000000a'), false, 'temoin : le caissier n a pas de code');
reset role;
select ok((select code_hash <> '482913' and code_hash like '$2%' from private.codes_responsables
            where admin_user_id = 'c2000000-0000-4000-8000-000000000202'),
          'le code est stocke hache (bcrypt), jamais en clair');
select ok(exists (select 1 from public.audit_log where action = 'manager_code_set'
                    and entity_id = 'c2000000-0000-4000-8000-000000000202'
                    and not (metadata::text like '%482913%')),
          'journal manager_code_set, sans le code');

-- 3. Liste des responsables pour le caissier.
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select is((select count(*)::int from public.responsables_pour('c2000000-0000-4000-8000-00000000000a', 'cancel')),
          2, 'responsables pour annuler : proprietaire et gerant (ceux qui ont un code)');
select throws_ok($$ select * from public.responsables_pour('c2000000-0000-4000-8000-00000000000b', 'cancel') $$,
                 '42501', null, 'responsables d un autre restaurant : refus');

-- 4. Demander une autorisation.
select is((public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'cancel',
             'c2000000-0000-4000-8000-000000000202', '482913',
             'c2000000-0000-4000-8000-000000000302') ->> 'ok')::boolean,
          true, 'bon code : autorisation accordee');
select is(public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'cancel',
            'c2000000-0000-4000-8000-000000000202', '000001',
            'c2000000-0000-4000-8000-000000000302') ->> 'raison',
          'code_faux', 'mauvais code : refus code_faux (sans erreur)');
select throws_ok($$ select public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'cancel',
                     'c2000000-0000-4000-8000-000000000206', '482913', 'c2000000-0000-4000-8000-000000000302') $$,
                 '42501', null, 'employe = responsable : refus');
select throws_ok($$ select public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'cancel',
                     'c2000000-0000-4000-8000-000000000207', '482913', 'c2000000-0000-4000-8000-000000000302') $$,
                 '42501', null, 'responsable sans l acte en entier (reception) : refus meme avec un code');
select throws_ok($$ select public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'cancel',
                     'c2000000-0000-4000-8000-000000000202', '482913', 'c2000000-0000-4000-8000-000000000309') $$,
                 'P0002', null, 'commande d un autre restaurant : refus');
-- Serveur : rembourser est "Non", un code ne le lui ouvre pas.
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000111","role":"authenticated"}';
select throws_ok($$ select public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'refund',
                     'c2000000-0000-4000-8000-000000000202', '482913', 'c2000000-0000-4000-8000-000000000301', null, 100) $$,
                 '42501', null, 'serveur + rembourser : refus (droit Non)');
select is((public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'cancel',
             'c2000000-0000-4000-8000-000000000202', '482913',
             'c2000000-0000-4000-8000-000000000301') ->> 'ok')::boolean,
          true, 'temoin : serveur + annuler (borne) : accorde');
-- Gerant : il a l'acte en entier, pas besoin de code.
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000102","role":"authenticated"}';
select throws_ok($$ select public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'cancel',
                     'c2000000-0000-4000-8000-000000000201', '731946', 'c2000000-0000-4000-8000-000000000302') $$,
                 '22023', null, 'acte deja en entier : code inutile');
-- Responsable desactive : son code n'ouvre plus rien (le chef recoit
-- "Annuler" en entier et un code, puis il est desactive).
reset role;
update public.admin_users set permission_overrides = '{"orders.cancel": true}'::jsonb
 where id = 'c2000000-0000-4000-8000-000000000203';
insert into private.codes_responsables (admin_user_id, tenant_id, code_hash)
values ('c2000000-0000-4000-8000-000000000203', 'c2000000-0000-4000-8000-00000000000a',
        extensions.crypt('358201', extensions.gen_salt('bf', 4)));
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select is((public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'cancel',
             'c2000000-0000-4000-8000-000000000203', '358201',
             'c2000000-0000-4000-8000-000000000303') ->> 'ok')::boolean,
          true, 'temoin : chef avec Annuler en entier et un code : accorde');
reset role;
update public.admin_users set is_active = false where id = 'c2000000-0000-4000-8000-000000000203';
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select throws_ok($$ select public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'cancel',
                     'c2000000-0000-4000-8000-000000000203', '358201', 'c2000000-0000-4000-8000-000000000302') $$,
                 '42501', null, 'responsable desactive : refus');
reset role;
select ok(exists (select 1 from public.audit_log where action = 'manager_code_failed'
                    and entity_id = 'c2000000-0000-4000-8000-000000000302'
                    and user_id = 'c2000000-0000-4000-8000-000000000106'
                    and metadata ->> 'approbateur_nom' = 'Membre 2'),
          'echec journalise : employe en auteur, responsable vise nomme');

-- 5. Usage unique.
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
create temp table t_aut (nom text primary key, id uuid) on commit drop;
reset role;
grant all on t_aut to authenticated;
-- La consommation n'est jamais appelable par un client.
set local role authenticated;
select throws_ok($$ select private.consommer_autorisation(gen_random_uuid(), 'cancel',
                     'c2000000-0000-4000-8000-00000000000a', null, null, null) $$,
                 '42501', null, 'consommer_autorisation : non executable par authenticated');
reset role;
-- Suite en superutilisateur avec le jeton de l'employe (la fonction lit auth.uid()).
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
insert into t_aut values ('rembourser', (public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'refund',
  'c2000000-0000-4000-8000-000000000202', '482913', 'c2000000-0000-4000-8000-000000000301', null, 300) ->> 'autorisation_id')::uuid);
select is(private.consommer_autorisation((select id from t_aut where nom = 'rembourser'), 'refund',
            'c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000302', null, 300),
          null, 'autre commande : refus');
select is(private.consommer_autorisation((select id from t_aut where nom = 'rembourser'), 'refund',
            'c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000301', null, 301),
          null, 'montant au-dessus du plafond : refus');
select is(private.consommer_autorisation((select id from t_aut where nom = 'rembourser'), 'cancel',
            'c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000301', null, null),
          null, 'autre acte : refus');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000107","role":"authenticated"}';
select is(private.consommer_autorisation((select id from t_aut where nom = 'rembourser'), 'refund',
            'c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000301', null, 300),
          null, 'autre employe : refus');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select is(private.consommer_autorisation((select id from t_aut where nom = 'rembourser'), 'refund',
            'c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000301', null, 300),
          'c2000000-0000-4000-8000-000000000202'::uuid, 'premier usage : accepte, rend le responsable');
select is(private.consommer_autorisation((select id from t_aut where nom = 'rembourser'), 'refund',
            'c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000301', null, 300),
          null, 'deuxieme usage : refus');
select ok(private.autorisation_de_la_transaction('refund', 'c2000000-0000-4000-8000-000000000301'),
          'la preuve vaut dans la transaction du geste');
reset role;
update private.autorisations set utilisee_txid = utilisee_txid - 1
 where id = (select id from t_aut where nom = 'rembourser');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select ok(not private.autorisation_de_la_transaction('refund', 'c2000000-0000-4000-8000-000000000301'),
          'une autre transaction ne la voit pas');
insert into t_aut values ('expiree', (public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'cancel',
  'c2000000-0000-4000-8000-000000000202', '482913', 'c2000000-0000-4000-8000-000000000303') ->> 'autorisation_id')::uuid);
reset role;
update private.autorisations set expire_le = now() - interval '1 second'
 where id = (select id from t_aut where nom = 'expiree');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select throws_ok($$ select public.utiliser_autorisation((select id from t_aut where nom = 'expiree'), 'cancel',
                     'c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000303') $$,
                 '42501', null, 'autorisation expiree : refus');
select ok(exists (select 1 from public.audit_log where action = 'manager_override_used'
                    and metadata ->> 'autorisation_id' = (select id::text from t_aut where nom = 'rembourser')
                    and metadata ->> 'approbateur_nom' = 'Membre 2'
                    and user_id = 'c2000000-0000-4000-8000-000000000106'),
          'usage journalise : employe en auteur, responsable nomme (deux noms)');
select ok(not exists (select 1 from public.audit_log where action = 'manager_override_used'
                        and metadata ->> 'autorisation_id' = (select id::text from t_aut where nom = 'expiree')),
          'temoin : un usage refuse n ecrit pas manager_override_used');

-- 6. Blocage par employe : 5 erreurs = bloque, meme avec le bon code ; un AUTRE
-- employe valide encore avec ce responsable.
reset role;
update private.codes_responsables set echecs = 0 where admin_user_id = 'c2000000-0000-4000-8000-000000000202';
delete from private.essais_code_employes;
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000107","role":"authenticated"}';
select public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'cancel',
         'c2000000-0000-4000-8000-000000000202', '111112', 'c2000000-0000-4000-8000-000000000302')
  from generate_series(1, 5);
select is(public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'cancel',
            'c2000000-0000-4000-8000-000000000202', '482913', 'c2000000-0000-4000-8000-000000000302') ->> 'raison',
          'employe_bloque', '5 erreurs : le 6e essai est refuse meme avec le bon code');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select is((public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'cancel',
             'c2000000-0000-4000-8000-000000000202', '482913',
             'c2000000-0000-4000-8000-000000000302') ->> 'ok')::boolean,
          true, 'temoin : un autre employe valide encore avec ce responsable');
reset role;
update private.essais_code_employes set bloque_jusqu = now() - interval '1 second'
 where demandeur_id = 'c2000000-0000-4000-8000-000000000207';
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000107","role":"authenticated"}';
select is((public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'cancel',
             'c2000000-0000-4000-8000-000000000202', '482913',
             'c2000000-0000-4000-8000-000000000302') ->> 'ok')::boolean,
          true, 'apres l heure de fin : debloque');

-- 7. Blocage par responsable : 10 erreurs cumulees (plusieurs employes) =
-- code bloque 15 minutes, alerte au journal.
reset role;
delete from private.essais_code_employes;
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'cancel',
         'c2000000-0000-4000-8000-000000000202', '111112', 'c2000000-0000-4000-8000-000000000302')
  from generate_series(1, 4);
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000107","role":"authenticated"}';
select public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'cancel',
         'c2000000-0000-4000-8000-000000000202', '111112', 'c2000000-0000-4000-8000-000000000302')
  from generate_series(1, 4);
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000110","role":"authenticated"}';
select is(public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'cancel',
            'c2000000-0000-4000-8000-000000000202', '111112', 'c2000000-0000-4000-8000-000000000302') ->> 'raison',
          'code_faux', '9e erreur cumulee : encore code_faux');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000109","role":"authenticated"}';
select public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'cancel',
         'c2000000-0000-4000-8000-000000000202', '111112', 'c2000000-0000-4000-8000-000000000302');
select is(public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'cancel',
            'c2000000-0000-4000-8000-000000000202', '482913', 'c2000000-0000-4000-8000-000000000302') ->> 'raison',
          'code_bloque', '10 erreurs cumulees : le code du responsable est bloque, meme bon');
select is((public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'cancel',
             'c2000000-0000-4000-8000-000000000201', '731946',
             'c2000000-0000-4000-8000-000000000302') ->> 'ok')::boolean,
          true, 'temoin : le code d un AUTRE responsable marche');
reset role;
select ok(exists (select 1 from public.audit_log where action = 'manager_code_locked'
                    and entity_id = 'c2000000-0000-4000-8000-000000000202'),
          'alerte manager_code_locked au journal');

-- 8. Effacer le code : proprietaire seulement.
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000102","role":"authenticated"}';
select throws_ok($$ select public.effacer_code_membre('c2000000-0000-4000-8000-00000000000a',
                     'c2000000-0000-4000-8000-000000000201') $$,
                 '42501', null, 'le gerant n efface pas un code');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000101","role":"authenticated"}';
select is(public.effacer_code_membre('c2000000-0000-4000-8000-00000000000a',
            'c2000000-0000-4000-8000-000000000202'), true, 'le proprietaire efface le code du gerant');

select * from finish();
rollback;
