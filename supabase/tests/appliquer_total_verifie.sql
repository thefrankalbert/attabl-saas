-- Applique la migration differee du total verifie (lot commandes, 3.10) DANS la
-- transaction du test qui l'inclut, juste apres son `begin;`. Le `rollback`
-- final l'efface ; le reste de la suite tourne sur l'etat reel du depot.
--
-- Le jour ou le fichier differe est deplace dans supabase/migrations/, il
-- n'existe plus ici : ce script ne fait alors plus rien, sans modifier les tests.
--
-- BEGIN et COMMIT du fichier sont retires a la volee : un COMMIT validerait la
-- transaction du test. A lancer depuis la racine du depot (run-pgtap.sh le fait).
\set total_present `test -f supabase/migrations-differees/A_DATER_creation_commande_total_verifie.sql && echo 1 || echo 0`
\if :total_present
\set total_sql `sed -e '/^BEGIN;$/d' -e '/^COMMIT;$/d' supabase/migrations-differees/A_DATER_creation_commande_total_verifie.sql`
:total_sql
\endif
