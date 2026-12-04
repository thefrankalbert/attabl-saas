-- ===========================================================================
-- Retrait des objets Flutterwave devenus inutiles.
--
-- POURQUOI. La PR #526 (fusionnee et servie) a retire tout le code d'abonnement
-- Flutterwave : les abonnements passent par Stripe seul. Il reste en base des
-- objets que plus aucun code n'appelle. Ce fichier les supprime.
--
-- ORDRE DE MISE EN PRODUCTION. Le code est DEJA servi (PR #526) : cette
-- migration s'applique directement apres la fusion de sa PR, avec une
-- sauvegarde avant. Aucun deploiement a attendre.
--
-- CE QUE FAIT CE FICHIER.
--   1. garde : refuse de continuer si une ligne existe encore dans
--      flutterwave_payments ou flutterwave_anomalies, ou si un restaurant porte
--      encore tenants.freeze_reason = 'flutterwave_unpaid' (verifie a 0 en
--      production le 2026-12-04) ;
--   2. supprime les trois fonctions apply_flutterwave_payment,
--      flutterwave_renewals_due et flutterwave_freeze_overdue ;
--   3. supprime les tables flutterwave_anomalies puis flutterwave_payments
--      (index, contraintes et politiques RLS partent avec elles) ;
--   4. supprime les pulsations des crons flutterwave dans cron_heartbeats.
--
-- A PROPOS DE tenants.freeze_reason. Aucune contrainte CHECK ne limite cette
-- colonne (verifie en production et dans schema.sql) : la valeur
-- 'flutterwave_unpaid' n'etait citee que dans le corps des fonctions supprimees
-- ici. Il n'y a donc pas de contrainte a recreer ; en ajouter une, sans liste
-- complete des causes de gel, risquerait de bloquer un gel legitime.
--
-- Retour arriere : supabase/retour-arriere/20261204160000_retour_retrait_objets_flutterwave.sql
-- (recree la structure VIDE ; les donnees n'existent pas, les comptes etaient a 0).
-- ===========================================================================

BEGIN;

DO $$
DECLARE
  v_paiements bigint;
  v_anomalies bigint;
  v_geles bigint;
BEGIN
  SELECT count(*) INTO v_paiements FROM public.flutterwave_payments;
  SELECT count(*) INTO v_anomalies FROM public.flutterwave_anomalies;
  SELECT count(*) INTO v_geles FROM public.tenants WHERE freeze_reason = 'flutterwave_unpaid';

  IF v_paiements > 0 OR v_anomalies > 0 OR v_geles > 0 THEN
    RAISE EXCEPTION
      'Retrait Flutterwave refuse: % paiement(s), % anomalie(s), % restaurant(s) gele(s) en flutterwave_unpaid. Traiter ces donnees avant de supprimer les objets.',
      v_paiements, v_anomalies, v_geles
      USING ERRCODE = 'check_violation';
  END IF;
END
$$;

DROP FUNCTION IF EXISTS public.apply_flutterwave_payment(uuid, bigint, bigint, bigint, boolean, timestamp with time zone);
DROP FUNCTION IF EXISTS public.flutterwave_renewals_due(timestamp with time zone, integer);
DROP FUNCTION IF EXISTS public.flutterwave_freeze_overdue(timestamp with time zone, interval, integer);

-- anomalies d'abord : elle reference flutterwave_payments.
DROP TABLE IF EXISTS public.flutterwave_anomalies;
DROP TABLE IF EXISTS public.flutterwave_payments;

DELETE FROM public.cron_heartbeats WHERE job IN ('flutterwave-reconcile', 'flutterwave-renewals');

COMMIT;
