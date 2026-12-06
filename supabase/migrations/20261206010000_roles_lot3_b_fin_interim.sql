-- ===========================================================================
-- Lot 3 des roles, etape L3-B. Longtemps gardee dans
-- supabase/migrations-differees/ (sans horodatage), datee 20261206010000 et
-- rangee ici par la PR du jour J, APRES son application en production
-- (verifiee par existence). Elle fait partie de supabase/schema.sql (marqueur
-- 20261206020000) ; le test pgTAP roles_lot3_b_fin_interim.test.sql en verifie
-- l'effet sur la base construite.
-- ===========================================================================
--
-- FIN DE L'INTERIM DU LOT 1 (decision G.b.2) : RETRAIT D'ACCES.
--   1. Annuler une commande n'est plus ouvert par `orders.pay` seul : il faut
--      `orders.cancel` en entier, ou la validation d'un responsable (code)
--      consommee dans la transaction.
--   Le coupon de la caisse n'a pas besoin d'etape ici : `claim_coupon_usage` ne
--   s'execute que par le role service, et la route de caisse du lot 3 exige deja
--   `orders.discount` entier ou une autorisation (F.11 point 4).
--
-- EFFET LE JOUR J (F.11) : un caissier, barman, reception, equipier ou vente qui
-- annulait sans code devra appeler un responsable. Le proprietaire peut lui
-- donner "Annuler" en entier par le reglage par personne.
--
-- PREALABLES, tous requis.
--   1. L3-A (20261204190000) appliquee et verifiee en production.
--   2. Le code du lot 3 FUSIONNE ET SERVI (il demande deja le code au caissier :
--      apres cette migration, l'ancien code refuserait l'annulation au caissier
--      sans lui proposer le code).
--   3. 72 heures apres le service du code (onglets anciens recharges, comme le
--      lot 2).
--   4. Sauvegarde, accord ecrit du proprietaire.
--
-- Pas de BEGIN/COMMIT : appliquer avec `psql --single-transaction -f`.
-- Retour arriere : supabase/retour-arriere/20261206010000_roles_lot3_b_fin_interim.sql
-- (corps de refuser_argent_sans_orders_pay de 20261204190000, par empreinte).

CREATE OR REPLACE FUNCTION public.refuser_argent_sans_orders_pay()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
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

  IF OLD.status = 'cancelled' AND NEW.status IS DISTINCT FROM 'cancelled' THEN
    RAISE EXCEPTION
      'Une commande annulee ne peut pas revenir: creez une nouvelle commande'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.payment_status = 'paid'
     AND NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled' THEN
    RAISE EXCEPTION
      'Une commande payee ne peut pas etre annulee: utilisez un remboursement'
      USING ERRCODE = '42501';
  END IF;

  v_hors_cuisine :=
       (to_jsonb(NEW) - ARRAY['status', 'served_at', 'server_id', 'updated_at'])
         IS DISTINCT FROM
       (to_jsonb(OLD) - ARRAY['status', 'served_at', 'server_id', 'updated_at']);
  v_annulation := NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled';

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

  IF v_hors_cuisine AND NOT v_offert_autorise
     AND NOT public.has_tenant_write_permission(OLD.tenant_id, 'orders.pay')
  THEN
    RAISE EXCEPTION
      'Encaisser, annuler, changer la note d''une table ou mettre sur une ardoise exige le droit d''encaisser'
      USING ERRCODE = '42501';
  END IF;

  -- L3-B : `orders.pay` n'ouvre plus l'annulation.
  IF v_annulation
     AND NOT public.has_tenant_write_permission(OLD.tenant_id, 'orders.cancel')
     AND NOT private.autorisation_de_la_transaction('cancel', OLD.id)
  THEN
    RAISE EXCEPTION
      'Annuler une commande exige le droit d''annuler ou la validation d''un responsable'
      USING ERRCODE = '42501', HINT = 'annulation_exige_validation';
  END IF;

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
