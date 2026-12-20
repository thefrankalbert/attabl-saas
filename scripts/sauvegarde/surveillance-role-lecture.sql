-- Surveillance du role sauvegarde_lecture. Lecture seule : a coller dans
-- l'editeur SQL de Supabase (fonctionne aussi avec le role lui-meme). Une ligne de sortie ; valeur saine :
--   objets_larges=0 jobs_cron_du_role=0 reglages_role=default_transaction_read_only=on
-- (jobs_cron_du_role=sans_pg_cron si l'extension pg_cron n'est pas installee).
-- Tout autre resultat = enqueter : objet large (casse le pg_dump du role),
-- tache pg_cron posee par le role (persistance d'un intrus), filet retire.
SELECT 'objets_larges=' || (SELECT count(*) FROM pg_largeobject_metadata)
  || ' jobs_cron_du_role=' || CASE
       WHEN to_regclass('cron.job') IS NULL THEN 'sans_pg_cron'
       ELSE (xpath('/row/n/text()', query_to_xml(
              'select count(*) as n from cron.job where username = ''sauvegarde_lecture''',
              false, true, '')))[1]::text
     END
  || ' reglages_role=' || coalesce(
       (SELECT array_to_string(rolconfig, ',') FROM pg_roles WHERE rolname = 'sauvegarde_lecture'),
       'aucun');
