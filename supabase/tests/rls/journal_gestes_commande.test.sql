-- Journal des gestes sur une commande (migration 20270101090000).
-- Articles modifies, annulation, annulation avec un code : une ligne exactement,
-- avec l'auteur et de quoi comprendre. Chemins normaux : rien en plus, rien ne casse.
-- Etat final : la base ecrit seule. Un bloc "intervalle" decrit la migration en
-- place avec un serveur qui ecrit encore sa propre ligne d'annulation.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(53);

\ir ../lot2_jeu_commun.sql

-- 11 a 25 : impayees de A, deux articles chacune, avec une note de client.
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status, server_id, customer_name)
select ('c2000000-0000-4000-8000-0000000003' || n)::uuid, 'c2000000-0000-4000-8000-00000000000a',
       'JG-' || n, 2000, 2000, 'pending', 'pending', 'c2000000-0000-4000-8000-000000000211', 'Awa Secrete'
  from generate_series(11, 25) n;
insert into public.order_items (id, order_id, menu_item_id, quantity, price_at_order, item_name, modifiers, customer_notes)
select ('c2000000-0000-4000-8000-0000000' || p.prefixe || n)::uuid, ('c2000000-0000-4000-8000-0000000003' || n)::uuid,
       'c2000000-0000-4000-8000-000000000611', p.quantite, p.prix, p.nom, '[]'::jsonb, 'note secrete'
  from generate_series(11, 25) n
 cross join (values ('004', 1, 1000, 'Plat'), ('007', 2, 500, 'Boisson')) p(prefixe, quantite, prix, nom);
insert into private.codes_responsables (admin_user_id, tenant_id, code_hash)
values ('c2000000-0000-4000-8000-000000000202', 'c2000000-0000-4000-8000-00000000000a',
        extensions.crypt('482913', extensions.gen_salt('bf', 4)));

-- Lectures du journal sans RLS.
create function pg_temp.lignes(p_n int, p_action text) returns int language sql security definer as $f$
  select count(*)::int from public.audit_log
   where entity_type = 'order' and action = p_action
     and entity_id = ('c2000000-0000-4000-8000-0000000003' || lpad(p_n::text, 2, '0'))::uuid;
$f$;
create function pg_temp.ligne(p_n int, p_action text) returns public.audit_log language sql security definer as $f$
  select a from public.audit_log a
   where a.entity_type = 'order' and a.action = p_action
     and a.entity_id = ('c2000000-0000-4000-8000-0000000003' || lpad(p_n::text, 2, '0'))::uuid;
$f$;
create function pg_temp.total() returns int language sql security definer as $f$
  select count(*)::int from public.audit_log where tenant_id = 'c2000000-0000-4000-8000-00000000000a';
$f$;
create function pg_temp.membre(p_n text) returns void language sql as $f$
  select set_config('request.jwt.claims', format(
    '{"sub":"c2000000-0000-4000-8000-0000000001%s","role":"authenticated","email":"lot2-%s@test.local"}',
    p_n, p_n::int), true);
$f$;
-- Un geste qui peut etre refuse (erreur) ou ne toucher aucune ligne.
create function pg_temp.essai(p_sql text) returns void language plpgsql as $f$
begin
  execute p_sql;
exception when insufficient_privilege then null;
end;
$f$;
grant execute on function pg_temp.membre(text), pg_temp.essai(text) to authenticated;

-- ------------------------------------------------------------ Forme et droits
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'private' and p.prosecdef and p.proconfig = array['search_path=""']
              and p.proname in ('journaliser_articles_commande', 'journaliser_commande_annulee')), 2,
          'fonctions du journal : security definer, search_path fixe');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            cross join (values ('anon'), ('authenticated')) r(nom)
            where n.nspname = 'private' and has_function_privilege(r.nom, p.oid, 'EXECUTE')
              and p.proname in ('journaliser_articles_commande', 'journaliser_commande_annulee',
                                'article_pour_journal', 'resume_article', 'consommer_autorisation')), 0,
          'fonctions du journal et du code : ni anon ni authenticated ne les executent');
select is((select count(*)::int from pg_trigger
            where tgname in ('trg_journal_articles_retires', 'trg_journal_articles_modifies', 'trg_journal_commande_annulee')
              and tgenabled = 'O' and (tgtype & 4) = 0), 3,
          'commandes et articles : trois declencheurs actifs, aucun sur une creation');
select is(pg_temp.total(), 0, 'depart : journal vide');

-- ------------------------------------------------------------------ Articles
set local role authenticated;
select pg_temp.membre('02');
delete from public.order_items where id = 'c2000000-0000-4000-8000-000000000411';
reset role;
select ok(not exists (select 1 from public.order_items where id = 'c2000000-0000-4000-8000-000000000411'),
          'gerant : l article est retire');
select is(pg_temp.lignes(11, 'update'), 1, 'article retire : une ligne exactement');
select is((select row(t.tenant_id, t.user_id, t.user_email, t.user_role)::text from pg_temp.ligne(11, 'update') t),
          '(c2000000-0000-4000-8000-00000000000a,c2000000-0000-4000-8000-000000000102,lot2-2@test.local,manager)',
          'article retire : restaurant, auteur, e-mail et poste');
select is((select jsonb_build_array(t.old_data, t.new_data) from pg_temp.ligne(11, 'update') t),
          '[{"articles": "1 x Plat (1000 XAF)"}, {"order_number": "JG-11", "articles": null}]'::jsonb,
          'article retire : resume avant et apres, numero visible a l ecran (new_data seul)');
select is((select t.metadata from pg_temp.ligne(11, 'update') t),
          '{"source": "base", "payment_status": "pending", "apres": [], "avant": [{
             "id": "c2000000-0000-4000-8000-000000000411", "menu_item_id": "c2000000-0000-4000-8000-000000000611",
             "variant_id": null, "item_name": "Plat", "item_name_en": null, "quantity": 1, "price_at_order": 1000, "modifiers": [],
             "selected_option": null, "selected_variant": null}]}'::jsonb,
          'article retire : detail exact');

set local role authenticated;
select pg_temp.membre('01');
update public.order_items set price_at_order = 1 where id = 'c2000000-0000-4000-8000-000000000412';
reset role;
select is(pg_temp.lignes(12, 'update'), 1, 'prix change : une ligne exactement');
select is((select row(t.user_id, t.user_role, t.old_data ->> 'articles', t.new_data ->> 'articles')::text
             from pg_temp.ligne(12, 'update') t),
          '(c2000000-0000-4000-8000-000000000101,owner,"1 x Plat (1000 XAF)","1 x Plat (1 XAF)")',
          'prix change par le proprietaire : auteur, ancien et nouveau prix');

-- Une instruction, deux commandes, trois articles. La 14 est en euros.
update public.orders set display_currency = 'EUR' where id = 'c2000000-0000-4000-8000-000000000314';
set local role authenticated;
select pg_temp.membre('02');
update public.order_items set quantity = quantity + 1
 where id in ('c2000000-0000-4000-8000-000000000413', 'c2000000-0000-4000-8000-000000000713',
              'c2000000-0000-4000-8000-000000000414');
reset role;
select is(array[pg_temp.lignes(13, 'update'), pg_temp.lignes(14, 'update')], array[1, 1],
          'deux commandes dans une instruction : une ligne chacune');
select is((select t.new_data ->> 'articles' from pg_temp.ligne(13, 'update') t), '2 x Plat (1000 XAF), 3 x Boisson (500 XAF)',
          'deux articles d une commande : la meme ligne');
select is((select t.metadata #>> '{apres,0,id}' || '/' || jsonb_array_length(t.metadata -> 'apres')
             from pg_temp.ligne(14, 'update') t), 'c2000000-0000-4000-8000-000000000414/1',
          'chaque ligne ne porte que les articles de sa commande');
select is((select t.new_data ->> 'articles' from pg_temp.ligne(14, 'update') t), '2 x Plat (10.00 EUR)',
          'prix en centimes : ecrit en euros');

-- Suivi de cuisine, note du client, valeur identique : pas une modification.
set local role authenticated;
select lives_ok($$ update public.order_items set item_status = 'served', course = 'main', customer_notes = 'sel secret'
                    where order_id = 'c2000000-0000-4000-8000-000000000315' $$, 'suivi de cuisine : passe');
update public.order_items set price_at_order = price_at_order, quantity = quantity
 where order_id = 'c2000000-0000-4000-8000-000000000315';
reset role;
select is((select count(*)::int from public.order_items
            where order_id = 'c2000000-0000-4000-8000-000000000315' and item_status = 'served'), 2,
          'temoin : le suivi de cuisine est bien ecrit');
select is(pg_temp.lignes(15, 'update'), 0, 'suivi de cuisine, note, valeur identique : aucune ligne');

-- Article deplace : la commande de depart et celle d'arrivee.
set local role authenticated;
update public.order_items set order_id = 'c2000000-0000-4000-8000-000000000321'
 where id = 'c2000000-0000-4000-8000-000000000420';
reset role;
select is((select jsonb_build_array(d.old_data -> 'articles', d.new_data -> 'articles',
                                    a.old_data -> 'articles', a.new_data -> 'articles')
             from pg_temp.ligne(20, 'update') d, pg_temp.ligne(21, 'update') a),
          '["1 x Plat (1000 XAF)", null, null, "1 x Plat (1000 XAF)"]'::jsonb,
          'article deplace : retire d un cote, ajoute de l autre');

-- Refus : serveur, cuisinier, gerant sur une commande payee ou d'un autre restaurant.
select pg_temp.total() as avant_refus \gset
set local role authenticated;
select pg_temp.membre('11');
select pg_temp.essai($$ delete from public.order_items where id = 'c2000000-0000-4000-8000-000000000422' $$) \g /dev/null
select pg_temp.essai($$ update public.order_items set price_at_order = 1 where id = 'c2000000-0000-4000-8000-000000000422' $$) \g /dev/null
select pg_temp.membre('04');
select pg_temp.essai($$ delete from public.order_items where id = 'c2000000-0000-4000-8000-000000000422' $$) \g /dev/null
select pg_temp.essai($$ update public.order_items set price_at_order = 1 where id = 'c2000000-0000-4000-8000-000000000422' $$) \g /dev/null
select pg_temp.membre('02');
select pg_temp.essai($$ delete from public.order_items where id = 'c2000000-0000-4000-8000-000000000406' $$) \g /dev/null
select pg_temp.essai($$ delete from public.order_items where id = 'c2000000-0000-4000-8000-000000000409' $$) \g /dev/null
reset role;
select is((select array_agg(price_at_order order by id) from public.order_items
            where id in ('c2000000-0000-4000-8000-000000000422', 'c2000000-0000-4000-8000-000000000406',
                         'c2000000-0000-4000-8000-000000000409')), array[1000, 1000, 1000]::bigint[],
          'gestes refuses : rien ne change');
select is(pg_temp.total(), :avant_refus, 'gestes refuses : aucune ligne');

-- Geste annule : la ligne part avec lui.
savepoint annule;
set local role authenticated;
delete from public.order_items where id = 'c2000000-0000-4000-8000-000000000423';
reset role;
select pg_temp.lignes(23, 'update') as pendant \gset
rollback to savepoint annule;
select is(array[:pendant, pg_temp.lignes(23, 'update')], array[1, 0], 'geste annule : la ligne disparait avec lui');

-- ---------------------------------------------------------------- Annulation
set local role authenticated;
select pg_temp.membre('02');
update public.orders set status = 'cancelled' where id = 'c2000000-0000-4000-8000-000000000316';
reset role;
select is((select status from public.orders where id = 'c2000000-0000-4000-8000-000000000316'), 'cancelled',
          'gerant : la commande est annulee');
select is(pg_temp.lignes(16, 'update'), 1, 'annulation : une ligne exactement');
select is((select jsonb_build_array(t.tenant_id, t.user_id, t.user_email, t.user_role, t.old_data, t.new_data, t.metadata)
             from pg_temp.ligne(16, 'update') t),
          '["c2000000-0000-4000-8000-00000000000a", "c2000000-0000-4000-8000-000000000102", "lot2-2@test.local", "manager",
            {"status": "pending"}, {"status": "cancelled", "order_number": "JG-16"},
            {"source": "base", "payment_status": "pending", "total": 2000}]'::jsonb,
          'annulation : auteur, ancien statut, montant, numero visible a l ecran (new_data seul)');
set local role authenticated;
update public.orders set status = 'cancelled' where id = 'c2000000-0000-4000-8000-000000000316';
reset role;
select is(pg_temp.lignes(16, 'update'), 1, 'deja annulee : pas de seconde ligne');

-- Etat final : annuler par la fonction, la base ecrit seule.
set local role authenticated;
select pg_temp.membre('01');
select is(public.annuler_commande('c2000000-0000-4000-8000-000000000317', 'c2000000-0000-4000-8000-00000000000a'),
          true, 'proprietaire : annulee par la fonction');
reset role;
select is(pg_temp.lignes(17, 'update'), 1, 'etat final, annuler : une ligne');

-- Intervalle : le serveur ecrit encore la sienne. Rien n'est ecarte.
savepoint intervalle;
set local request.jwt.claims = '{"role":"service_role"}';
set local role service_role;
insert into public.audit_log (tenant_id, user_id, user_email, user_role, action, entity_type, entity_id, old_data, new_data)
values ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000101', 'lot2-1@test.local', 'owner',
        'update', 'order', 'c2000000-0000-4000-8000-000000000317', '{"status": "pending"}',
        '{"status": "cancelled", "order_number": "JG-17"}');
reset role;
select pg_temp.lignes(17, 'update') as intervalle \gset
rollback to savepoint intervalle;
select is(:intervalle, 2, 'intervalle, annuler : deux lignes, aucune perdue');

-- Etat final : annuler puis supprimer.
set local role authenticated;
select pg_temp.membre('02');
select is(public.annuler_commande('c2000000-0000-4000-8000-000000000323', 'c2000000-0000-4000-8000-00000000000a'),
          true, 'annuler puis supprimer : annulee d abord');
delete from public.orders where id = 'c2000000-0000-4000-8000-000000000323';
reset role;
select is(array[(select count(*)::int from public.orders where id = 'c2000000-0000-4000-8000-000000000323'),
                pg_temp.lignes(23, 'update'), pg_temp.lignes(23, 'delete')], array[0, 1, 1],
          'annuler puis supprimer : une annulation et une suppression');
select is((select jsonb_build_array(a.user_id, a.new_data, d.user_id, d.old_data #> '{orders,0,order_number}',
                                    d.old_data #> '{orders,0,status}')
             from pg_temp.ligne(23, 'update') a, pg_temp.ligne(23, 'delete') d),
          '["c2000000-0000-4000-8000-000000000102", {"status": "cancelled", "order_number": "JG-23"},
            "c2000000-0000-4000-8000-000000000102", "JG-23", "cancelled"]'::jsonb,
          'annuler puis supprimer : auteur et numero sur les deux lignes');

-- Supprimer une commande deja annulee (la 16, plus haut).
select pg_temp.total() as avant_deja_annulee \gset
set local role authenticated;
delete from public.orders where id = 'c2000000-0000-4000-8000-000000000316';
reset role;
select is(array[pg_temp.lignes(16, 'delete'), pg_temp.total() - :avant_deja_annulee], array[1, 1],
          'supprimer une commande deja annulee : une seule ligne en plus, la suppression');

-- ------------------------------------------ Annulation avec le code du gerant
set local role authenticated;
select pg_temp.membre('11');
select pg_temp.essai($$ update public.orders set status = 'cancelled' where id = 'c2000000-0000-4000-8000-000000000318' $$) \g /dev/null
reset role;
select is(pg_temp.lignes(18, 'update'), 0, 'serveur sans code : aucune ligne');
set local role authenticated;
select is(public.annuler_commande('c2000000-0000-4000-8000-000000000318', 'c2000000-0000-4000-8000-00000000000a',
            (public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'cancel',
               'c2000000-0000-4000-8000-000000000202', '482913', 'c2000000-0000-4000-8000-000000000318')
             ->> 'autorisation_id')::uuid), true, 'serveur avec le code : annulee');
reset role;
select is(array[pg_temp.lignes(18, 'manager_override_used'), pg_temp.lignes(18, 'update')], array[1, 0],
          'etat final, annuler avec un code : une seule ligne, celle du code');
select is((select row(t.user_id, t.metadata ->> 'order_number', t.metadata ->> 'acte', t.metadata ->> 'approbateur_nom')::text
             from pg_temp.ligne(18, 'manager_override_used') t),
          '(c2000000-0000-4000-8000-000000000111,JG-18,cancel,"Membre 2")',
          'avec un code : employe, numero de commande, acte, responsable');
select ok((select t.metadata ?& array['autorisation_id', 'approbateur_id', 'demandeur_id', 'demandeur_nom', 'montant']
             from pg_temp.ligne(18, 'manager_override_used') t), 'avec un code : le reste de la ligne est garde');

-- Un code accorde mais pas utilise ne masque rien : le gerant annule lui-meme.
set local role authenticated;
select pg_temp.membre('11');
select ok((public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'cancel',
             'c2000000-0000-4000-8000-000000000202', '482913', 'c2000000-0000-4000-8000-000000000322')
           ->> 'ok')::boolean, 'code accorde au serveur');
select pg_temp.membre('02');
update public.orders set status = 'cancelled' where id = 'c2000000-0000-4000-8000-000000000322';
reset role;
select is(array[pg_temp.lignes(22, 'manager_override_used'), pg_temp.lignes(22, 'update')], array[0, 1],
          'code non utilise : l annulation du gerant a sa propre ligne');

-- ------------------------------------------------------------ Chemins normaux
select pg_temp.total() as avant_normaux \gset
-- Suppression d'une commande entiere : sa seule ligne.
set local role authenticated;
select pg_temp.membre('02');
delete from public.orders where id = 'c2000000-0000-4000-8000-000000000319';
reset role;
select is((select count(*)::int from public.order_items where order_id = 'c2000000-0000-4000-8000-000000000319'), 0,
          'commande supprimee : ses articles aussi');
select is(array[pg_temp.lignes(19, 'delete'), pg_temp.lignes(19, 'update'), pg_temp.total() - :avant_normaux],
          array[1, 0, 1], 'commande supprimee : une seule ligne, pas une de plus pour ses articles');

-- Encaissement par la caisse.
select pg_temp.total() as avant_caisse \gset
set local role authenticated;
select pg_temp.membre('06');
select is(public.record_tender('c2000000-0000-4000-8000-000000000324', 'c2000000-0000-4000-8000-00000000000a',
                               2000, 'cash') ->> 'inserted', 'true', 'encaissement : passe');
reset role;
select is((select payment_status from public.orders where id = 'c2000000-0000-4000-8000-000000000324'), 'paid',
          'temoin : la commande est payee');
select is(pg_temp.total(), :avant_caisse, 'encaissement : aucune ligne');

-- Creation de commande par le serveur.
set local request.jwt.claims = '{"role":"service_role"}';
set local role service_role;
select lives_ok($$ select public.create_order_with_items(
    p_tenant_id => 'c2000000-0000-4000-8000-00000000000a', p_order_number => null, p_total => 2000, p_subtotal => 2000,
    p_service_type => 'takeaway',
    p_items => '[{"menu_item_id":"c2000000-0000-4000-8000-000000000611","item_name":"Riz gras","quantity":2,"price_at_order":1000}]'::jsonb) $$,
  'creation de commande : passe');
-- Entretien par le service : sa propre trace, aucune ligne ici.
update public.order_items set customer_notes = null, price_at_order = 900 where id = 'c2000000-0000-4000-8000-000000000425';
update public.orders set status = 'cancelled' where id = 'c2000000-0000-4000-8000-000000000325';
reset role;
select is(pg_temp.total(), :avant_caisse, 'creation et entretien par le service : aucune ligne');
select ok(not exists (select 1 from public.audit_log a where a.tenant_id = 'c2000000-0000-4000-8000-00000000000a'
                        and a::text ~* 'secret'), 'journal entier : aucune donnee du client');

-- Remise a zero, puis effacement, avec un jeton de service sans identifiant valide.
set local request.jwt.claims = '{"role":"service_role","sub":"service_role"}';
set local role service_role;
select ok((public.reset_tenant_data('c2000000-0000-4000-8000-00000000000a', 'all') ->> 'items_deleted')::int > 0,
          'remise a zero complete : passe, articles compris');
reset role;
select is(pg_temp.total(), :avant_caisse, 'remise a zero : aucune ligne');
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status)
values ('c2000000-0000-4000-8000-000000000326', 'c2000000-0000-4000-8000-00000000000a', 'JG-26', 1, 1, 'pending', 'pending');
insert into public.order_items (id, order_id, menu_item_id, quantity, price_at_order, item_name)
values ('c2000000-0000-4000-8000-000000000426', 'c2000000-0000-4000-8000-000000000326',
        'c2000000-0000-4000-8000-000000000611', 1, 1, 'Plat');
select public.autoriser_effacement_registre_stock(array['c2000000-0000-4000-8000-00000000000a']::uuid[], 'test') \g /dev/null
-- Meme ordre que l'effacement d'un restaurant : articles, puis restaurant.
select lives_ok($$ with a as (delete from public.order_items
                               where order_id = 'c2000000-0000-4000-8000-000000000326' returning 1) select count(*) from a $$,
                'effacement : les articles partent');
select lives_ok($$ delete from public.tenants where id = 'c2000000-0000-4000-8000-00000000000a' $$,
                'effacement d un restaurant : passe');
select is(pg_temp.total(), 0, 'effacement : le journal du restaurant part avec lui');

select * from finish();
rollback;
