-- Role en lecture seule pour la sauvegarde nocturne (pg_dump de toute la base)
-- et la veille des taches planifiees (lecture de public.cron_heartbeats).
-- Il remplace l'utilisateur postgres (tous les droits) dans le secret GitHub
-- BACKUP_DB_URL : une fuite de ce secret ne permet plus d'ecrire en base, et la
-- rotation du mot de passe postgres ne coupe plus la sauvegarde.
--
-- Cree NOLOGIN et SANS mot de passe : aucun secret dans le depot (public). Le
-- proprietaire active lui-meme le compte avec un VERIFIEUR SCRAM calcule sur sa
-- machine (generer-mot-de-passe-role.py), jamais avec le mot de passe en clair :
-- log_statement=ddl ecrit tout ALTER ROLE dans le journal de la base.
--
-- Prouve sur une base jetable supabase/postgres 17.6.1.081, migration executee
-- par le role postgres de Supabase (qui n'est PAS superutilisateur), comme en
-- production. Rejouable : rien ne casse si le role existe deja, et un LOGIN
-- pose par le proprietaire n'est pas retire.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sauvegarde_lecture') THEN
    CREATE ROLE sauvegarde_lecture NOLOGIN;
  END IF;
END
$$;

-- BYPASSRLS : pg_dump coupe row_security et s'arrete net sur la premiere table
-- protegee par RLS si le role ne la contourne pas. Lire sans RLS est le but
-- d'une sauvegarde complete ; le role ne peut toujours rien ecrire.
-- Pas de NOSUPERUSER / NOREPLICATION ici : postgres (non superutilisateur) n'a
-- pas le droit de les ecrire, meme pour les refuser (mesure). Ce sont les
-- valeurs par defaut de CREATE ROLE, verifiees par le test.
ALTER ROLE sauvegarde_lecture BYPASSRLS CONNECTION LIMIT 3;

-- pg_read_all_data (role predefini de PostgreSQL) : SELECT sur toutes les
-- tables, vues et sequences et USAGE sur tous les schemas, y compris les
-- objets crees plus tard, quel que soit leur proprietaire (auth, storage...).
-- Aucun droit d'ecriture sur les tables, ni de DDL. Ne couvre PAS les objets
-- larges : s'il en existe un jour, pg_dump du role echoue (bruyamment).
-- WITH INHERIT TRUE : depuis PostgreSQL 16, c'est l'option du GRANT (et non
-- l'attribut INHERIT du role) qui fait heriter des droits ; on l'ecrit.
GRANT pg_read_all_data TO sauvegarde_lecture WITH INHERIT TRUE;

-- Filet de securite : toute transaction du role est en lecture seule par
-- defaut. Ce n'est pas une barriere (le role peut le remettre a off dans sa
-- session) ; la barriere, ce sont les privileges ci-dessus.
ALTER ROLE sauvegarde_lecture SET default_transaction_read_only = on;

COMMENT ON ROLE sauvegarde_lecture IS
  'Lecture seule : sauvegarde pg_dump et veille des taches (secret BACKUP_DB_URL). Aucune ecriture.';
