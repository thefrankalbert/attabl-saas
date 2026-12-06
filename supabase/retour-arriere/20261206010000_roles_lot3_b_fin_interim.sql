-- ===========================================================================
-- RETOUR ARRIERE de 20261206010000_roles_lot3_b_fin_interim.sql (L3-B, fin de
-- l'interim du lot 1). Meme horodatage que L3-B.
-- Appliquer avec : psql "$URL" -X -v ON_ERROR_STOP=1 --single-transaction -f <fichier>
-- ===========================================================================
-- Remet le corps de public.refuser_argent_sans_orders_pay() pose par L3-A
-- (20261204190000), tel que stocke en production avant L3-B (corps de
-- supabase/schema.sql au marqueur 20261205170000). Effet : un caissier annule
-- de nouveau par `orders.pay` seul (interim du lot 1). Aucun code ne depend de
-- L3-B pour fonctionner : le code du lot 3 demande le code d'un responsable et
-- reste compatible avec l'interim.
--
-- Gardes : refus hors d'une transaction unique ; refus si le corps en place
-- n'est pas celui pose par L3-B (empreinte e8b2de97ab06ad6bd71dd232ad93d57c),
-- pour ne jamais ecraser une modification posterieure ; controle final de
-- l'empreinte restauree (f73382354098a6cb8c7993325d585439). Le test pgTAP
-- roles_lot3_b_fin_interim.test.sql joue ce fichier.

SET LOCAL attabl.retour_l3b_en_transaction = 'on';
-- Hors transaction (autocommit), SET LOCAL est sans effet. Deux blocs, comme
-- MIG5 : le premier passe la SESSION en lecture seule (et reussit, donc le
-- reglage tient : sans ON_ERROR_STOP, les instructions suivantes echouent
-- toutes en lecture seule), le second leve l'exception (arret net sous
-- ON_ERROR_STOP). Une exception dans le premier bloc annulerait aussi le
-- passage en lecture seule. Prouve par scripts/__tests__/retour-l3b-transaction.test.sh.
DO $transaction$
BEGIN
  IF coalesce(current_setting('attabl.retour_l3b_en_transaction', true), '') <> 'on' THEN
    PERFORM pg_catalog.set_config('default_transaction_read_only', 'on', false);
    RAISE WARNING 'REFUS : hors transaction, session passee en lecture seule, rien ne sera applique.';
  END IF;
END
$transaction$;
DO $garde$
BEGIN
  IF coalesce(current_setting('attabl.retour_l3b_en_transaction', true), '') <> 'on' THEN
    RAISE EXCEPTION 'REFUS : fichier a appliquer en UNE transaction (psql -v ON_ERROR_STOP=1 --single-transaction). Rien n''est applique.';
  END IF;
  IF (SELECT md5(prosrc) FROM pg_catalog.pg_proc
       WHERE oid = 'public.refuser_argent_sans_orders_pay()'::regprocedure)
     IS DISTINCT FROM 'e8b2de97ab06ad6bd71dd232ad93d57c' THEN
    RAISE EXCEPTION 'REFUS : refuser_argent_sans_orders_pay n''est pas le corps pose par L3-B (modifie depuis ?). Rien n''est applique.';
  END IF;
END
$garde$;

CREATE OR REPLACE FUNCTION "public"."refuser_argent_sans_orders_pay"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  -- B138: la commande est-elle offerte ou remboursee, avant et apres.
  v_argent_avant boolean :=
    coalesce(OLD.payment_status, '') IN ('comp', 'refunded') OR coalesce(OLD.is_comp, false);
  v_argent_apres boolean :=
    coalesce(NEW.payment_status, '') IN ('comp', 'refunded') OR coalesce(NEW.is_comp, false);
  v_hors_cuisine boolean;
  v_annulation boolean;
  v_offert_autorise boolean := false;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  -- B144: une commande annulee ne revient pas. L'annulation a rendu le stock et
  -- le coupon; la sortir de `cancelled` ne les reprend pas. Aucun client, quel
  -- que soit son droit (l'application ne fait jamais cette transition).
  IF OLD.status = 'cancelled' AND NEW.status IS DISTINCT FROM 'cancelled' THEN
    RAISE EXCEPTION
      'Une commande annulee ne peut pas revenir: creez une nouvelle commande'
      USING ERRCODE = '42501';
  END IF;

  -- B68: une commande payee ne s'annule pas; elle se rembourse.
  IF OLD.payment_status = 'paid'
     AND NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled' THEN
    RAISE EXCEPTION
      'Une commande payee ne peut pas etre annulee: utilisez un remboursement'
      USING ERRCODE = '42501';
  END IF;

  -- LISTE BLANCHE, comme la section 10 pour `order_items`. Sans `orders.pay`,
  -- seules ces colonnes peuvent changer: faire avancer la commande (`status`,
  -- `served_at`), la prendre en charge (`server_id`), et `updated_at` que le
  -- declencheur update_orders_updated_at reecrit de toute facon. Une premiere
  -- version listait au contraire les colonnes INTERDITES: toute colonne
  -- oubliee restait ouverte au serveur par l'API directe, y compris
  -- `wave_checkout_id` et `orange_money_pay_token`, qui relient un paiement
  -- mobile a SA commande (les reecrire fait payer une commande par l'argent
  -- d'une autre). Une colonne ajoutee plus tard est gardee par defaut.
  -- Les seuls UPDATE applicatifs sous jeton d'employe sans `orders.pay`
  -- (order-lifecycle: status + served_at; assignment.service: server_id)
  -- n'ecrivent que ces colonnes. Seule exception (lot 3) : l'offert autorise
  -- ci-dessous, borne a ses propres colonnes.
  v_hors_cuisine :=
       (to_jsonb(NEW) - ARRAY['status', 'served_at', 'server_id', 'updated_at'])
         IS DISTINCT FROM
       (to_jsonb(OLD) - ARRAY['status', 'served_at', 'server_id', 'updated_at']);
  -- Annuler une note impayee apres avoir pris l'argent est le detournement
  -- classique: l'annulation reste une operation d'argent (droit d'annuler,
  -- ou validation d'un responsable, plus bas).
  v_annulation := NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled';

  -- Offrir : une commande non reglee passe a 'comp' et SEULES les colonnes de
  -- l'offert changent (plus celles du suivi de cuisine).
  IF OLD.payment_status = 'pending' AND NOT v_argent_avant
     AND NEW.payment_status = 'comp' AND NOT v_annulation
     AND (to_jsonb(NEW) - ARRAY['status', 'served_at', 'server_id', 'updated_at', 'caisse_at',
                                'payment_status', 'is_comp', 'comp_reason', 'comped_by',
                                'comped_at', 'comp_amount'])
         IS NOT DISTINCT FROM
         (to_jsonb(OLD) - ARRAY['status', 'served_at', 'server_id', 'updated_at', 'caisse_at',
                                'payment_status', 'is_comp', 'comp_reason', 'comped_by',
                                'comped_at', 'comp_amount'])
  THEN
    v_offert_autorise :=
         public.has_tenant_money_permission(OLD.tenant_id)
      OR public.has_tenant_write_permission(OLD.tenant_id, 'orders.discount')
      OR private.autorisation_de_la_transaction('discount', OLD.id);
  END IF;

  -- Jugee sur le restaurant PROPRIETAIRE (OLD), comme les autres gardes.
  IF v_hors_cuisine AND NOT v_offert_autorise
     AND NOT public.has_tenant_write_permission(OLD.tenant_id, 'orders.pay')
  THEN
    RAISE EXCEPTION
      'Encaisser, annuler, changer la note d''une table ou mettre sur une ardoise exige le droit d''encaisser'
      USING ERRCODE = '42501';
  END IF;

  IF v_annulation
     AND NOT public.has_tenant_write_permission(OLD.tenant_id, 'orders.pay')
     AND NOT public.has_tenant_write_permission(OLD.tenant_id, 'orders.cancel')
     AND NOT private.autorisation_de_la_transaction('cancel', OLD.id)
  THEN
    RAISE EXCEPTION
      'Annuler une commande exige le droit d''annuler ou la validation d''un responsable'
      USING ERRCODE = '42501', HINT = 'annulation_exige_validation';
  END IF;

  -- B138: offrir ou rembourser exige l'autorite sur l'argent (regle reprise de
  -- l'ancien WITH CHECK de la politique UPDATE), sauf l'offert autorise du lot
  -- 3. Sur une commande deja offerte ou remboursee, seul le suivi de cuisine
  -- reste libre: toute autre colonne, ou l'annulation, exige aussi cette
  -- autorite.
  IF (v_argent_avant OR v_argent_apres)
     AND (NOT v_argent_avant OR v_hors_cuisine OR v_annulation)
     AND NOT v_offert_autorise
     AND NOT public.has_tenant_money_permission(OLD.tenant_id)
  THEN
    RAISE EXCEPTION
      'Offrir, rembourser ou modifier une commande offerte ou remboursee exige l''autorite sur l''argent'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;


DO $controle$
BEGIN
  IF (SELECT md5(prosrc) FROM pg_catalog.pg_proc
       WHERE oid = 'public.refuser_argent_sans_orders_pay()'::regprocedure)
     IS DISTINCT FROM 'f73382354098a6cb8c7993325d585439' THEN
    RAISE EXCEPTION 'ECHEC : le corps restaure n''a pas l''empreinte attendue (f7338235...). Transaction annulee.';
  END IF;
END
$controle$;
