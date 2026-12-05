-- Lot 4 des roles, PR B : la colonne tenants.taille_equipe.
--
-- POURQUOI CE TEST EXISTE. La taille de l'equipe (1-2, 3-7, 8+) est ecrite par
-- l'onboarding et Reglages. Elle ne donne aucun droit, mais elle doit :
--   1. exister, en texte, ecrivable par authenticated et illisible par anon ;
--   2. refuser toute valeur hors liste (contrainte en base, pas seulement Zod) ;
--   3. n'etre ecrite que par qui a le droit de reglage (proprietaire, gerant),
--      jamais par un serveur, et jamais d'un restaurant a l'autre.
-- TEMOINS. Chaque refus est mesure avec un cas voisin qui doit reussir : la
-- valeur valide passe, la valeur hors liste echoue ; le proprietaire ecrit, le
-- serveur et le proprietaire de l'autre restaurant laissent la valeur intacte.
--
-- Jeu commun : supabase/tests/lot2_jeu_commun.sql (restaurant A : 01
-- proprietaire, 02 gerant, 11 serveur ; restaurant B : 21 proprietaire).

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
\ir ../lot2_jeu_commun.sql

select plan(16);

-- Structure
select has_column('public', 'tenants', 'taille_equipe', 'la colonne existe');
select col_type_is('public', 'tenants', 'taille_equipe', 'text', 'type text');
select ok(has_column_privilege('authenticated', 'public.tenants', 'taille_equipe', 'UPDATE'),
          'authenticated peut ecrire la colonne (bornee par la politique settings.edit)');
select ok(not has_column_privilege('anon', 'public.tenants', 'taille_equipe', 'SELECT'),
          'anon ne lit pas la colonne');

-- Proprietaire de A : ecrit une tranche valide (positif), refuse hors liste (negatif)
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000101","role":"authenticated"}';
select lives_ok($$update public.tenants set taille_equipe = '3-7'
                   where id = 'c2000000-0000-4000-8000-00000000000a'$$,
                'le proprietaire de A ecrit 3-7');
select throws_ok($$update public.tenants set taille_equipe = '10'
                    where id = 'c2000000-0000-4000-8000-00000000000a'$$,
                 '23514', NULL, 'valeur hors liste refusee');
select is((select taille_equipe from public.tenants where id = 'c2000000-0000-4000-8000-00000000000a'),
          '3-7', 'le proprietaire relit sa valeur');

-- Serveur de A : lit la valeur (temoin positif), l'ecriture ne touche aucune ligne
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000111","role":"authenticated"}';
select is((select taille_equipe from public.tenants where id = 'c2000000-0000-4000-8000-00000000000a'),
          '3-7', 'le serveur de A lit la taille');
update public.tenants set taille_equipe = '8+' where id = 'c2000000-0000-4000-8000-00000000000a';
reset role;
select is((select taille_equipe from public.tenants where id = 'c2000000-0000-4000-8000-00000000000a'),
          '3-7', 'le serveur de A n a pas change la valeur (pas de settings.edit)');

-- Proprietaire de B : lit et ecrit son restaurant (temoins), ne voit ni ne touche A
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000121","role":"authenticated"}';
select is((select count(*)::int from public.tenants where id = 'c2000000-0000-4000-8000-00000000000b'),
          1, 'temoin : le proprietaire de B voit B');
select is((select count(*)::int from public.tenants where id = 'c2000000-0000-4000-8000-00000000000a'),
          0, 'le proprietaire de B ne voit pas A');
update public.tenants set taille_equipe = '1-2' where id = 'c2000000-0000-4000-8000-00000000000a';
update public.tenants set taille_equipe = '1-2' where id = 'c2000000-0000-4000-8000-00000000000b';
reset role;
select is((select taille_equipe from public.tenants where id = 'c2000000-0000-4000-8000-00000000000a'),
          '3-7', 'le proprietaire de B n a pas change la valeur de A');
select is((select taille_equipe from public.tenants where id = 'c2000000-0000-4000-8000-00000000000b'),
          '1-2', 'temoin : le proprietaire de B ecrit bien son propre restaurant');

-- Gerant de A (settings.edit par defaut) : ecrit (positif du droit delegue)
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000102","role":"authenticated"}';
select lives_ok($$update public.tenants set taille_equipe = '8+'
                   where id = 'c2000000-0000-4000-8000-00000000000a'$$, 'le gerant ecrit');
reset role;
select is((select taille_equipe from public.tenants where id = 'c2000000-0000-4000-8000-00000000000a'),
          '8+', 'la valeur du gerant est enregistree');

-- anon : refus net
set local role anon;
select throws_ok($$select taille_equipe from public.tenants$$, '42501', NULL,
                 'anon ne lit pas la colonne (42501)');
reset role;

select * from finish();
rollback;
