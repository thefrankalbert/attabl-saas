-- Verificateur de nuit du stock (cas 29 de la batterie, decision du
-- proprietaire du 12/12 : sans cout, par le cron existant).
--
-- Lecture seule. Liste, pour tous les restaurants, trois anomalies :
--   1. 'ecart'                 : stock d'un ingredient actif different de la
--                                somme de ses mouvements (meme calcul que
--                                verify_stock_ledger). objet = ingredient.
--   2. 'vente_non_deduite'     : commande non annulee et deja validee
--                                (une commande QR en attente de validation
--                                n'est deduite qu'a sa validation), passee
--                                depuis p_depuis, dont une ligne avait deja une
--                                fiche technique applicable, sans aucun
--                                mouvement 'order_destock'. objet = commande.
--                                Limite : set_recipe_tx reecrit la fiche a
--                                chaque modification, donc recipes.created_at
--                                est la date de la DERNIERE modification. Une
--                                vente faite avant une retouche de la fiche
--                                sort du controle (jamais de fausse alerte, au
--                                prix de cet angle mort). Le droit au stock de
--                                la formule est filtre cote serveur
--                                (stock-verification.service.ts).
--   3. 'annulation_sans_retour': commande annulee dont un ingredient deduit
--                                n'a pas de mouvement 'order_restock'
--                                (restock_order en ecrit un pour chaque
--                                ingredient, perte de plat servi comprise).
--                                objet = commande.
-- Les commandes plus recentes que p_marge (15 minutes par defaut) sont
-- ignorees : la deduction et la remise en stock tournent apres la reponse
-- (after()). Les tests passent une marge nulle.
--
-- Seul le serveur (service_role, route /api/cron/stock-verification) peut
-- l'appeler : elle lit tous les restaurants.

CREATE OR REPLACE FUNCTION public.verifier_registre_stock(
  p_depuis timestamptz,
  p_marge interval DEFAULT interval '15 minutes'
)
RETURNS TABLE(tenant_id uuid, anomalie text, objet uuid, valeur numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  -- 1. Ecart entre le stock et le registre.
  SELECT i.tenant_id, 'ecart'::text, i.id,
         (i.current_stock - COALESCE(SUM(sm.quantity), 0))::numeric
    FROM public.ingredients i
    LEFT JOIN public.stock_movements sm
      ON sm.ingredient_id = i.id AND sm.tenant_id = i.tenant_id
   WHERE i.is_active = true
   GROUP BY i.tenant_id, i.id, i.current_stock
  HAVING i.current_stock - COALESCE(SUM(sm.quantity), 0) <> 0

  UNION ALL

  -- 2. Vente jamais deduite. Meme correspondance que private.besoins_lignes,
  -- limitee aux fiches qui existaient deja au moment de la commande : une
  -- fiche ajoutee apres coup ne rend pas une ancienne vente fautive.
  SELECT o.tenant_id, 'vente_non_deduite'::text, o.id, 1::numeric
    FROM public.orders o
   WHERE o.status <> 'cancelled'
     AND o.awaiting_validation = false
     AND o.created_at >= p_depuis
     AND o.created_at < now() - p_marge
     AND EXISTS (
       SELECT 1
         FROM public.order_items oi
         JOIN public.recipes r
           ON r.menu_item_id = oi.menu_item_id AND r.tenant_id = o.tenant_id
        WHERE oi.order_id = o.id
          AND oi.tenant_id = o.tenant_id
          AND r.created_at <= o.created_at
          AND (r.variant_id IS NULL OR r.variant_id = oi.variant_id)
          AND (r.modifier_id IS NULL OR EXISTS (
                SELECT 1
                  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(oi.modifiers) = 'array'
                                                 THEN oi.modifiers ELSE '[]'::jsonb END) e
                 WHERE e->>'id' = r.modifier_id::text)))
     AND NOT EXISTS (
       SELECT 1 FROM public.stock_movements sm
        WHERE sm.tenant_id = o.tenant_id
          AND sm.reference_id = o.kitchen_id
          AND sm.movement_type = 'order_destock')

  UNION ALL

  -- 3. Annulation sans contre-ecriture : valeur = nombre d'ingredients oublies.
  SELECT o.tenant_id, 'annulation_sans_retour'::text, o.id,
         count(DISTINCT d.ingredient_id)::numeric
    FROM public.orders o
    JOIN public.stock_movements d
      ON d.tenant_id = o.tenant_id
     AND d.reference_id = o.kitchen_id
     AND d.movement_type = 'order_destock'
   WHERE o.status = 'cancelled'
     AND o.created_at >= p_depuis
     AND o.updated_at < now() - p_marge
     AND NOT EXISTS (
       SELECT 1 FROM public.stock_movements r
        WHERE r.tenant_id = o.tenant_id
          AND r.reference_id = o.kitchen_id
          AND r.movement_type = 'order_restock'
          AND r.ingredient_id = d.ingredient_id)
   GROUP BY o.tenant_id, o.id
$$;

REVOKE ALL ON FUNCTION public.verifier_registre_stock(timestamptz, interval) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verifier_registre_stock(timestamptz, interval) TO service_role;
