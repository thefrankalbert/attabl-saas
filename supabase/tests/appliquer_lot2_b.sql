-- Applique L2-B (fichier differe) DANS la transaction du test qui l'inclut.
--
-- POURQUOI. L2-B retire des acces et ne peut s'appliquer qu'apres le code : il
-- attend dans supabase/migrations-differees/, qu'aucun outil ne lit. Ses tests
-- doivent pourtant tourner des maintenant. Chaque test `lot2_*` qui en depend
-- inclut ce fichier juste apres son `begin;` : L2-B est joue, le test passe,
-- le `rollback` final l'efface. Le reste de la suite continue de tourner sur
-- l'etat reel du depot (L2-A seule).
--
-- Le jour ou L2-B est deplace dans supabase/migrations/, le fichier differe
-- n'existe plus : ce script ne fait alors plus rien, sans modifier les tests.
--
-- BEGIN et COMMIT du fichier sont retires a la volee : un COMMIT validerait la
-- transaction du test. A lancer depuis la racine du depot (run-pgtap.sh le fait).
\set l2b_present `test -f supabase/migrations-differees/A_DATER_lot2_b_fermeture_lectures_argent.sql && echo 1 || echo 0`
\if :l2b_present
\set l2b_sql `sed -e '/^BEGIN;$/d' -e '/^COMMIT;$/d' supabase/migrations-differees/A_DATER_lot2_b_fermeture_lectures_argent.sql`
:l2b_sql
\endif
