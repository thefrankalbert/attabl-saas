-- Lot "commandes et argent" (audit 2026-12-03, tableau 5 "Offert", decision D9).
--
-- POURQUOI. "Offrir" une commande etait definitif : une erreur de manipulation
-- (mauvaise table, mauvais bouton) ne se corrigeait pas, et la commande sortait
-- du chiffre pour de bon.
--
-- REGLE DU PROPRIETAIRE. L'offert s'annule par le PROPRIETAIRE ou le GERANT
-- (poste `owner` ou `manager`, membre actif), et seulement pendant la journee de
-- service ou il a ete fait (meme borne que les ecrans de caisse :
-- `private.debut_journee_service`). Refus clair sinon. Chaque annulation est
-- ecrite au journal d'audit DANS la meme transaction : pas d'annulation sans
-- trace.
--
-- SECURITY DEFINER : la garde `refuser_argent_sans_orders_pay` (20261124150000)
-- refuse a tout membre de faire sortir une commande de l'etat `comp` ; c'est
-- voulu pour une ecriture directe. Cette fonction est le seul chemin, et elle
-- porte ses propres controles. Le role service n'y a pas acces : une annulation
-- doit avoir un auteur humain identifie.
--
-- ADDITIF : fonction nouvelle.
-- Retour arriere : DROP FUNCTION public.cancel_comp(uuid, uuid, text);

BEGIN;

CREATE OR REPLACE FUNCTION public.cancel_comp(p_order_id uuid, p_tenant_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_membre record;
  v_o record;
  v_motif text := btrim(coalesce(p_reason, ''));
BEGIN
  IF auth.role() = 'service_role' OR (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Annulation de l''offert reservee a un membre connecte' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_super_admin() THEN
    SELECT a.id, a.email, array_to_string(a.postes, '+') AS postes
      INTO v_membre
      FROM public.admin_users a
     WHERE a.user_id = (SELECT auth.uid())
       AND a.tenant_id = p_tenant_id
       AND a.is_active IS TRUE
       AND a.deleted_at IS NULL
       AND a.postes && ARRAY['owner', 'manager']::text[]
     LIMIT 1;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Seuls le proprietaire et le gerant peuvent annuler un offert'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF length(v_motif) < 3 OR length(v_motif) > 500 THEN
    RAISE EXCEPTION 'Motif d''annulation requis (3 a 500 caracteres)' USING ERRCODE = '22023';
  END IF;

  SELECT o.payment_status, o.comp_reason, o.comped_by, o.comped_at, o.comp_amount
    INTO v_o
    FROM public.orders o
   WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Commande introuvable' USING ERRCODE = 'P0002';
  END IF;

  -- Rejeu (double appui) : deja remise a encaisser, rien a faire.
  IF v_o.payment_status IS DISTINCT FROM 'comp' THEN
    RETURN jsonb_build_object('cancelled', false, 'payment_status', v_o.payment_status);
  END IF;

  IF v_o.comped_at IS NULL
     OR v_o.comped_at < private.debut_journee_service(p_tenant_id, now()) THEN
    RAISE EXCEPTION 'Un offert ne s''annule que pendant la journee de service ou il a ete fait'
      USING ERRCODE = '22023', HINT = 'offert_hors_journee';
  END IF;

  UPDATE public.orders o
     SET payment_status = 'pending',
         is_comp = false,
         comp_reason = NULL,
         comped_by = NULL,
         comped_at = NULL,
         comp_amount = NULL
   WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id;

  -- Le declencheur d'auteur du journal ne joue pas en DEFINER (il lit
  -- current_user) : l'auteur est ecrit ici, depuis la session.
  INSERT INTO public.audit_log (tenant_id, user_id, user_email, user_role, action,
                                entity_type, entity_id, old_data, metadata)
  VALUES (p_tenant_id, (SELECT auth.uid()),
          coalesce(nullif((SELECT auth.jwt()) ->> 'email', ''), v_membre.email),
          coalesce(v_membre.postes, 'super_admin'),
          'update', 'order', p_order_id,
          jsonb_build_object('payment_status', 'comp', 'comp_reason', v_o.comp_reason,
                             'comped_by', v_o.comped_by, 'comped_at', v_o.comped_at,
                             'comp_amount', v_o.comp_amount),
          jsonb_build_object('comp_cancelled', true, 'reason', v_motif));

  RETURN jsonb_build_object('cancelled', true, 'payment_status', 'pending');
END;
$function$;

REVOKE ALL ON FUNCTION public.cancel_comp(uuid, uuid, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.cancel_comp(uuid, uuid, text) TO authenticated;

COMMIT;
