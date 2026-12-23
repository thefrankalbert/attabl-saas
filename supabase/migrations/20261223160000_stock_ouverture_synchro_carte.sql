-- Stock d'ouverture : la carte suit enfin le stock (angle mort inscrit le 20/12).
--
-- Constat : `set_opening_stock` ecrit le stock et le registre, mais n'appelle
-- pas `sync_menu_availability`, contrairement a toutes les autres ecritures du
-- registre (ajustement, reception, perte, vente, annulation). Un stock
-- d'ouverture mis a 0 ne masquait donc aucun plat, et un stock d'ouverture
-- remis au-dessus de 0 ne remettait pas sur la carte un plat masque par le stock.
--
-- Correction : corps repris a l'identique du corps STOCKE en production (lu le
-- 23/12, egal a 20261123100100_stock_rpc_inventory_edit.sql), avec une seule
-- ligne ajoutee a la fin : l'appel a `sync_menu_availability(avant, apres)`,
-- et le verrou de lecture passe de FOR UPDATE a FOR NO KEY UPDATE (regle F1).
-- Signature, droits, auteur et registre inchanges. `sync_menu_availability` ne
-- fait rien si le stock reste du meme cote de 0, ne masque que les plats en
-- rupture reelle (`private.plat_en_rupture`) et ne remet jamais un plat masque
-- a la main (`masque_par_stock`).
CREATE OR REPLACE FUNCTION public.set_opening_stock(
  p_tenant_id uuid, p_ingredient_id uuid, p_quantity numeric, p_created_by uuid DEFAULT NULL::uuid
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_before NUMERIC(10,3);
  v_author uuid := CASE WHEN auth.role() = 'service_role' THEN p_created_by ELSE auth.uid() END;
BEGIN
  PERFORM public.assert_inventory_edit(p_tenant_id);
  -- Lock the row and read the prior value so the ledger records the DELTA,
  -- keeping SUM(stock_movements.quantity) == ingredients.current_stock.
  SELECT current_stock INTO v_before
  FROM public.ingredients
  WHERE id = p_ingredient_id AND tenant_id = p_tenant_id
  -- Regle F1 du lot B (revue Opus 23/12): FOR NO KEY UPDATE, comme l'UPDATE
  -- qui suit; il ne bloque pas les verrous KEY SHARE des cles etrangeres.
  FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'INGREDIENT_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.ingredients
  SET current_stock = p_quantity, updated_at = now()
  WHERE id = p_ingredient_id AND tenant_id = p_tenant_id;

  INSERT INTO public.stock_movements (tenant_id, ingredient_id, movement_type, quantity, notes, created_by)
  VALUES (p_tenant_id, p_ingredient_id, 'opening', p_quantity - v_before, 'Stock d''ouverture', v_author);

  PERFORM public.sync_menu_availability(p_tenant_id, p_ingredient_id, v_before, p_quantity);
END;
$$;
REVOKE ALL ON FUNCTION public.set_opening_stock(uuid, uuid, numeric, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_opening_stock(uuid, uuid, numeric, uuid) TO authenticated, service_role;
