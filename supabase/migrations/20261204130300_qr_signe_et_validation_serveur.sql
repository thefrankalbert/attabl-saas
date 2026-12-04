-- Lot "commandes et argent" (audit 2026-12-03, constat 3.3, decision D5).
--
-- POURQUOI. Une commande QR anonyme partait en cuisine sur la seule foi d'un
-- numero de table devinable ("1", "2"...) : depuis chez lui, un plaisantin
-- envoyait 20 tickets par minute a la cuisine.
--
-- CE QUE FAIT CE FICHIER (ADDITIF) :
--   1. `tables.qr_version` : numero de rotation signe dans le jeton du QR. Le
--      renouveler invalide l'ancien QR (photographie, recopie).
--   2. `tenants.qr_orders_require_validation` (defaut false) : les commandes
--      QR attendent la validation d'un serveur avant la cuisine.
--   3. `orders.awaiting_validation` (defaut false) : commande "a valider".
--      `tenants.qr_reimpression_requise` : restaurants existants avec des
--      tables, a qui le tableau de bord rappelle de reimprimer leurs QR.
--      `public.marquer_qr_reimprimes` le remet a false (proprietaire ou gerant
--      qui telecharge ou imprime ses QR signes).
--   4. Vues cuisine : une commande a valider en est absente (meme corps que
--      20261128130000, une condition en plus).
--   5. Diffusion cuisine : aussi a la validation, pour que l'ecran se recharge.
--   6. `public.validate_qr_order` : le geste du serveur (droit `orders.take`).
--   7. Garde : une commande a valider ne change pas de statut (sauf annulation)
--      tant qu'un serveur ne l'a pas validee, quel que soit le role.
--
-- La verification du jeton lui-meme est cote serveur applicatif (secret HMAC
-- dans une variable d'environnement, jamais en base).
--
-- `ADD COLUMN ... NOT NULL DEFAULT <constante>` ne reecrit pas la table
-- (Postgres 11+) : applicable en service.
--
-- Retour arriere : supprimer validate_qr_order et marquer_qr_reimprimes, remettre les vues et le
-- declencheur de 20261128130000, puis DROP COLUMN des trois colonnes.

BEGIN;

-- 1-3. Colonnes -----------------------------------------------------------

ALTER TABLE public.tables ADD COLUMN IF NOT EXISTS qr_version integer NOT NULL DEFAULT 1;
ALTER TABLE public.tables DROP CONSTRAINT IF EXISTS tables_qr_version_check;
ALTER TABLE public.tables ADD CONSTRAINT tables_qr_version_check CHECK (qr_version >= 1);

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS qr_orders_require_validation boolean NOT NULL DEFAULT false;
-- `tenants` est en droits par colonne (voir agent_docs/database-conventions.md) :
-- lu et regle par le tableau de bord (politique UPDATE = settings.edit). Rien a
-- anon : la vitrine n'en a pas besoin.
GRANT SELECT (qr_orders_require_validation), UPDATE (qr_orders_require_validation)
  ON public.tenants TO authenticated;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS awaiting_validation boolean NOT NULL DEFAULT false;

-- Bandeau "Reimprimez vos QR de table" : seulement pour les restaurants qui
-- existent AU MOMENT de cette migration (appliquee juste avant le code) et ont
-- au moins une table active. Leurs QR imprimes n'ont pas de jeton. Un
-- restaurant cree ensuite nait a false : ses QR sont signes des le depart.
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS qr_reimpression_requise boolean NOT NULL DEFAULT false;
UPDATE public.tenants t
   SET qr_reimpression_requise = true
 WHERE NOT t.qr_reimpression_requise
   AND EXISTS (SELECT 1 FROM public.tables tb WHERE tb.tenant_id = t.id AND tb.is_active IS TRUE);
GRANT SELECT (qr_reimpression_requise) ON public.tenants TO authenticated;

-- Le proprietaire ou le gerant qui telecharge ou imprime ses QR signes eteint
-- le bandeau pour tout le restaurant (pas seulement sur son appareil). Fonction
-- dediee plutot qu'un droit UPDATE sur la colonne : elle ne sait que la passer
-- a false, et seulement pour un proprietaire ou un gerant actif ayant le droit
-- de gerer les QR (`settings.edit`, celui des tables), ou un super administrateur.
CREATE OR REPLACE FUNCTION public.marquer_qr_reimprimes(p_tenant_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_changed integer;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Connexion requise' USING ERRCODE = '42501';
  END IF;
  IF NOT public.is_super_admin() THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.admin_users a
       WHERE a.user_id = (SELECT auth.uid())
         AND a.tenant_id = p_tenant_id
         AND a.is_active IS TRUE
         AND a.deleted_at IS NULL
         AND a.postes && ARRAY['owner', 'manager']::text[]
    ) OR NOT public.has_tenant_write_permission(p_tenant_id, 'settings.edit') THEN
      RAISE EXCEPTION 'Seuls le proprietaire et le gerant gerent les QR'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  UPDATE public.tenants
     SET qr_reimpression_requise = false
   WHERE id = p_tenant_id AND qr_reimpression_requise;
  GET DIAGNOSTICS v_changed = ROW_COUNT;
  RETURN v_changed > 0;
END;
$function$;
REVOKE ALL ON FUNCTION public.marquer_qr_reimprimes(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.marquer_qr_reimprimes(uuid) TO authenticated;

-- Le bloc "A valider" lit les commandes a valider d'un restaurant.
CREATE INDEX IF NOT EXISTS idx_orders_tenant_a_valider
  ON public.orders (tenant_id, created_at DESC) WHERE awaiting_validation;

-- 4. Vues cuisine ---------------------------------------------------------

CREATE OR REPLACE VIEW public.kitchen_orders WITH (security_barrier = true) AS
SELECT o.kitchen_id AS id, o.tenant_id, o.venue_id, o.order_number, o.table_number, o.table_id,
       o.status, o.notes, o.customer_name, o.service_type, o.room_number, o.preparation_zone,
       o.server_id,
       (SELECT au.full_name FROM public.admin_users au WHERE au.id = o.server_id) AS server_name,
       o.created_at, o.updated_at, o.ready_at, o.served_at, o.completed_at,
       o.delivery_address
  FROM public.orders o
 WHERE o.tenant_id = ANY ((SELECT public.tenants_avec_droit('kitchen.track'))::uuid[])
   AND NOT o.awaiting_validation
   AND (o.status IN ('pending', 'confirmed', 'preparing', 'ready')
        OR o.created_at >= now() - interval '24 hours');

CREATE OR REPLACE VIEW public.kitchen_order_items WITH (security_barrier = true) AS
SELECT oi.id, oi.order_kitchen_id AS order_id, oi.tenant_id, oi.menu_item_id, oi.quantity,
       oi.item_name, oi.item_name_en, oi.created_at, oi.item_status, oi.course, oi.customer_notes,
       oi.preparation_zone, oi.held, oi.fired_at,
       private.sans_prix(oi.modifiers) AS modifiers,
       private.sans_prix(oi.selected_option) AS selected_option,
       private.sans_prix(oi.selected_variant) AS selected_variant
  FROM public.order_items oi
 WHERE oi.tenant_id = ANY ((SELECT public.tenants_avec_droit('kitchen.track'))::uuid[])
   AND oi.order_kitchen_id IN (
         SELECT o.kitchen_id FROM public.orders o
          WHERE o.tenant_id = ANY ((SELECT public.tenants_avec_droit('kitchen.track'))::uuid[])
            AND NOT o.awaiting_validation
            AND (o.status IN ('pending', 'confirmed', 'preparing', 'ready')
                 OR o.created_at >= now() - interval '24 hours'));

-- CREATE OR REPLACE VIEW garde proprietaire et droits ; rappeles pour lecture.
ALTER VIEW public.kitchen_orders OWNER TO postgres;
ALTER VIEW public.kitchen_order_items OWNER TO postgres;

-- 5. Diffusion cuisine a la validation ------------------------------------

DROP TRIGGER IF EXISTS trg_diffuser_commande_cuisine ON public.orders;
CREATE TRIGGER trg_diffuser_commande_cuisine
  AFTER INSERT OR DELETE OR UPDATE OF status, preparation_zone, table_number, notes, awaiting_validation
  ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.diffuser_commande_cuisine();

-- 6. Geste de validation ----------------------------------------------------

-- Tenant jamais cru : il doit etre celui de la commande ET un restaurant ou
-- l'appelant detient `orders.take`. Meme refus pour "introuvable" et "pas le
-- droit" : la fonction ne revele pas l'existence d'une commande d'un autre
-- restaurant. Renvoie true si CET appel a valide, false si deja validee
-- (double appui) ou annulee.
CREATE OR REPLACE FUNCTION public.validate_qr_order(p_order_id uuid, p_tenant_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  IF NOT (public.is_super_admin()
          OR public.has_tenant_write_permission(p_tenant_id, 'orders.take'))
     OR NOT EXISTS (SELECT 1 FROM public.orders o
                     WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id) THEN
    RAISE EXCEPTION 'Validation non autorisee' USING ERRCODE = '42501';
  END IF;

  UPDATE public.orders o
     SET awaiting_validation = false
   WHERE o.id = p_order_id
     AND o.tenant_id = p_tenant_id
     AND o.awaiting_validation
     AND o.status <> 'cancelled';
  RETURN FOUND;
END;
$function$;

REVOKE ALL ON FUNCTION public.validate_qr_order(uuid, uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.validate_qr_order(uuid, uuid) TO authenticated;

-- 7. Garde de statut ------------------------------------------------------

-- "Preparer", "Servir"... sur une commande a valider l'enverrait en cuisine
-- sans validation. Tous les roles : le role service (route des gestes de
-- cuisine) passe aussi par ici. L'annulation reste permise (refuser une
-- commande farfelue). Valider ET changer de statut dans la meme ecriture
-- passe (NEW.awaiting_validation faux).
CREATE OR REPLACE FUNCTION private.refuser_statut_commande_a_valider() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $function$
BEGIN
  IF OLD.awaiting_validation AND NEW.awaiting_validation
     AND NEW.status IS DISTINCT FROM OLD.status
     AND NEW.status <> 'cancelled' THEN
    RAISE EXCEPTION 'Cette commande attend la validation d''un serveur'
      USING ERRCODE = '22023', HINT = 'commande_a_valider';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.refuser_statut_commande_a_valider() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_statut_commande_a_valider ON public.orders;
CREATE TRIGGER trg_statut_commande_a_valider BEFORE UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION private.refuser_statut_commande_a_valider();

COMMIT;
