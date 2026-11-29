-- Lot 2 des roles du personnel, L2-A : la partie ADDITIVE de la fermeture des
-- lectures d'argent (docs/roles-personnel/conception-lot2.md, sections C et E.1).
--
-- POURQUOI. Au lot 1, tout membre lit encore `orders`, `order_items`,
-- `payments` en entier. Le lot 2 ferme ces lectures par poste (L2-B, fichier
-- differe). Avant de fermer, il faut donner a chaque poste le chemin qui
-- remplace ce qu'il perd : deux vues sans montant pour la cuisine, une marque
-- de caisse, la journee de service, les rapports de la carte, "mes ventes".
-- Ce fichier ne RETIRE rien a l'ancien code : il s'applique AVANT lui.
--
-- CE QUE CE FICHIER FAIT.
--   1. C.1  fonctions d'appui, `tenants.timezone`, `tenants.service_day_start_hour`
--           (decision 7 : journee de service reglable, 06:00 locale par defaut).
--           Leur ecriture demande `settings.edit` ET `reports.money` ;
--           `get_restaurant_day_start` donne la journee a tout membre.
--   2. C.3  `orders.kitchen_id`, `order_items.order_kitchen_id`, vues
--           `kitchen_orders` et `kitchen_order_items`.
--   3. C.12 marque `orders.caisse_at` et son declencheur, index de C.2.
--   4. C.4  diffusion privee `kitchen:<restaurant>`.
--   5. C.5  gardes des rapports de la carte, montants masques sans
--           `reports.money`, `get_my_sales`, reprise des reglages.
--   6. C.9  `stock_movements.reference_id` porte `kitchen_id`.
--   7. C.11 fonction de reprise des cles de sujet des rappels sur `kitchen_id`
--           (aucune cle n'est reprise ici : voir la section 7).
--   8.      series par jour des rapports sur la journee de service.
--
-- REGLE POUR TOUTE REPRISE FUTURE SUR `orders` : ne jamais ecrire `paid_at` ni
-- `caisse_at`. Ces deux colonnes ouvrent la commande aux postes de caisse pour
-- la journee (L2-B) ; une reprise de masse qui les toucherait rouvrirait
-- l'historique.
--
-- VERROUS. `ADD COLUMN ... DEFAULT gen_random_uuid()` reecrit `orders` sous
-- verrou exclusif : a appliquer HORS SERVICE.
--
-- RETOUR ARRIERE : supabase/retour-arriere/20261128130000_retour_lot2_a.sql

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. C.1 Fonctions d'appui et parametres de la journee de service
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.tenants_lecture_argent() RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $function$
  SELECT public.tenants_avec_droit('reports.money');
$function$;

CREATE OR REPLACE FUNCTION private.tenants_caisse() RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $function$
  SELECT public.tenants_avec_droit('orders.pay');
$function$;

CREATE OR REPLACE FUNCTION private.tenants_salle() RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $function$
  SELECT public.tenants_avec_droit('orders.take') || public.tenants_avec_droit('reports.own');
$function$;

CREATE OR REPLACE FUNCTION private.mes_lignes_membre() RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $function$
  SELECT coalesce(array_agg(au.id), '{}'::uuid[])
    FROM public.admin_users au
   WHERE au.user_id = (SELECT auth.uid())
     AND au.is_active IS TRUE
     AND au.deleted_at IS NULL;
$function$;

CREATE OR REPLACE FUNCTION private.mes_tables_servies() RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $function$
  SELECT coalesce(array_agg(ta.table_id), '{}'::uuid[])
    FROM public.table_assignments ta
   WHERE ta.ended_at IS NULL
     AND ta.server_id = ANY (private.mes_lignes_membre());
$function$;

-- Fuseau IANA du restaurant. Le defaut est le fuseau du pays par defaut de
-- `tenants.country` ('Cameroun') : un seul couple a tenir, verifie par un test.
-- Jamais nul : une creation de restaurant qui ne dit rien recoit le defaut.
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'Africa/Douala';

-- Decision 7 : heure locale ou commence la journee de service, par restaurant.
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS service_day_start_hour smallint NOT NULL DEFAULT 6;
ALTER TABLE public.tenants DROP CONSTRAINT IF EXISTS tenants_service_day_start_hour_check;
ALTER TABLE public.tenants ADD CONSTRAINT tenants_service_day_start_hour_check
  CHECK (service_day_start_hour BETWEEN 0 AND 23);

-- SECURITY DEFINER : assert_valid_timezone n'est executable que par
-- service_role, et l'ecriture vient d'un membre (settings.edit).
CREATE OR REPLACE FUNCTION private.valider_fuseau_restaurant() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  PERFORM public.assert_valid_timezone(NEW.timezone);
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.valider_fuseau_restaurant() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_tenants_fuseau_valide ON public.tenants;
CREATE TRIGGER trg_tenants_fuseau_valide BEFORE INSERT OR UPDATE OF timezone ON public.tenants
  FOR EACH ROW EXECUTE FUNCTION private.valider_fuseau_restaurant();

-- `tenants` est en droits par colonne pour `authenticated`. Meme regime que
-- `country` : lecture par les membres, ecriture bornee par la politique
-- `settings.edit`. Rien a `anon`.
GRANT SELECT (timezone, service_day_start_hour) ON public.tenants TO authenticated;
GRANT UPDATE (timezone, service_day_start_hour) ON public.tenants TO authenticated;

-- Ces deux colonnes decident de la fenetre de lecture des postes de caisse
-- (L2-B) : les changer deplace ce que la caisse lit. `settings.edit` (politique
-- UPDATE de `tenants`) ne suffit donc pas, il faut AUSSI `reports.money`.
-- SECURITY INVOKER voulu : current_user doit etre celui de l'appelant. La cle
-- de service (inscription, reprise des fuseaux) n'est pas concernee.
CREATE OR REPLACE FUNCTION public.garder_journee_de_service() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $function$
BEGIN
  IF current_user = 'authenticated'
     AND (NEW.timezone, NEW.service_day_start_hour)
         IS DISTINCT FROM (OLD.timezone, OLD.service_day_start_hour)
     AND NOT (public.is_super_admin()
              OR public.has_tenant_write_permission(NEW.id, 'reports.money')) THEN
    RAISE EXCEPTION 'Changing the service day (timezone or start hour) requires the reports.money permission'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.garder_journee_de_service() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_tenants_journee_de_service ON public.tenants;
CREATE TRIGGER trg_tenants_journee_de_service
  BEFORE UPDATE OF timezone, service_day_start_hour ON public.tenants
  FOR EACH ROW EXECUTE FUNCTION public.garder_journee_de_service();

-- Debut de la journee de service en cours, pour chaque restaurant ou
-- l'appelant a `orders.pay` en entier. Objet {"<tenant_id>": "<debut>"}.
-- C'est le SEUL corps qui changera quand le lot 3 apportera la session de caisse.
CREATE OR REPLACE FUNCTION private.journees_caisse() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $function$
  SELECT coalesce(jsonb_object_agg(
           t.id::text,
           (date_trunc('day', (now() AT TIME ZONE t.timezone) - make_interval(hours => t.service_day_start_hour))
              + make_interval(hours => t.service_day_start_hour)) AT TIME ZONE t.timezone
         ), '{}'::jsonb)
    FROM public.tenants t
   WHERE t.id = ANY (public.tenants_avec_droit('orders.pay'));
$function$;

-- La plus ancienne de ces bornes : une CONSTANTE par requete, indexable.
CREATE OR REPLACE FUNCTION private.journee_caisse_min() RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $function$
  SELECT min((j.value #>> '{}')::timestamptz) FROM jsonb_each(private.journees_caisse()) AS j;
$function$;

-- La meme borne, lisible par les ecrans des postes de caisse : une seule source.
-- NULL pour qui n'a pas `orders.pay` en entier.
CREATE OR REPLACE FUNCTION public.get_service_day_start(p_tenant_id uuid) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $function$
  SELECT ((SELECT private.journees_caisse()) ->> p_tenant_id::text)::timestamptz;
$function$;

-- Journee de service du RESTAURANT qui contient l'instant donne (heure et
-- fuseau du restaurant, meme formule que journees_caisse ; un test compare les
-- deux). Ne depend d'aucun droit : c'est une horloge, pas une lecture d'argent.
CREATE OR REPLACE FUNCTION private.debut_journee_service(p_tenant_id uuid, p_at timestamptz) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $function$
  SELECT (date_trunc('day', (p_at AT TIME ZONE t.timezone) - make_interval(hours => t.service_day_start_hour))
            + make_interval(hours => t.service_day_start_hour)) AT TIME ZONE t.timezone
    FROM public.tenants t
   WHERE t.id = p_tenant_id;
$function$;

-- Fin de cette journee : l'instant lui-meme s'il est deja une borne, sinon le
-- debut de la journee suivante (calcule en heure locale, pas "+ 24 heures").
CREATE OR REPLACE FUNCTION private.fin_journee_service(p_tenant_id uuid, p_at timestamptz) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $function$
  SELECT CASE WHEN private.debut_journee_service(p_tenant_id, p_at) = p_at THEN p_at
         ELSE (date_trunc('day', (p_at AT TIME ZONE t.timezone) - make_interval(hours => t.service_day_start_hour))
                 + make_interval(days => 1, hours => t.service_day_start_hour)) AT TIME ZONE t.timezone
         END
    FROM public.tenants t
   WHERE t.id = p_tenant_id;
$function$;

-- "Aujourd'hui" de tous les ecrans (cuisine, accueil, mes ventes) : debut de la
-- journee de service en cours, pour TOUT membre actif du restaurant. NULL pour
-- qui n'en est pas membre. Distincte de get_service_day_start, qui rend NULL
-- sans `orders.pay` et suivra la session de caisse au lot 3 : la cuisine ne
-- doit pas suivre l'ouverture d'une caisse.
CREATE OR REPLACE FUNCTION public.get_restaurant_day_start(p_tenant_id uuid) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $function$
  SELECT private.debut_journee_service(p_tenant_id, now())
   WHERE auth.role() = 'service_role'
      OR public.is_super_admin()
      OR p_tenant_id = ANY (public.get_my_tenant_ids_array());
$function$;

-- `service_role` et le super administrateur gardent les montants des rapports.
CREATE OR REPLACE FUNCTION private.montants_visibles(p_tenant_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $function$
  SELECT auth.role() = 'service_role'
      OR public.is_super_admin()
      OR public.has_tenant_write_permission(p_tenant_id, 'reports.money');
$function$;

-- Liste BLANCHE de cles : tout ce qui n'est pas un libelle disparait, les prix
-- compris. Cles relevees dans le code : modifiers {name, price},
-- selected_variant {id, name_fr, price}.
CREATE OR REPLACE FUNCTION private.sans_prix(p jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = '' AS $function$
  SELECT CASE jsonb_typeof(p)
    WHEN 'object' THEN (
      SELECT coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
        FROM jsonb_each(p) AS e
       WHERE e.key IN ('id', 'name', 'name_fr', 'name_en', 'label'))
    WHEN 'array' THEN (
      SELECT coalesce(jsonb_agg(private.sans_prix(x.value) ORDER BY x.ord), '[]'::jsonb)
        FROM jsonb_array_elements(p) WITH ORDINALITY AS x(value, ord))
    WHEN 'string' THEN p
    ELSE NULL
  END;
$function$;

DO $droits$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'private.tenants_lecture_argent()', 'private.tenants_caisse()', 'private.tenants_salle()',
    'private.mes_lignes_membre()', 'private.mes_tables_servies()', 'private.journees_caisse()',
    'private.journee_caisse_min()', 'private.montants_visibles(uuid)', 'private.sans_prix(jsonb)',
    'public.get_service_day_start(uuid)', 'public.get_restaurant_day_start(uuid)',
    'private.debut_journee_service(uuid, timestamptz)', 'private.fin_journee_service(uuid, timestamptz)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END
$droits$;

-- ---------------------------------------------------------------------------
-- 2. C.3 Identifiant de cuisine et vues sans montant
-- ---------------------------------------------------------------------------

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS kitchen_id uuid NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_kitchen_id ON public.orders (kitchen_id);

ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS order_kitchen_id uuid;
UPDATE public.order_items oi
   SET order_kitchen_id = o.kitchen_id
  FROM public.orders o
 WHERE o.id = oi.order_id
   AND oi.order_kitchen_id IS DISTINCT FROM o.kitchen_id;
ALTER TABLE public.order_items ALTER COLUMN order_kitchen_id SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_order_items_order_kitchen ON public.order_items (order_kitchen_id);

-- N11 : la commande est lue TOUJOURS (avant, seulement si tenant_id manquait).
-- Une ligne inseree avec son tenant_id recoit donc aussi son order_kitchen_id.
-- La colonne suit `order_id` et ne s'ecrit jamais a la main : le declencheur
-- passe aussi quand l'une des deux est modifiee.
CREATE OR REPLACE FUNCTION public.set_order_item_tenant_id() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_tenant uuid;
  v_cuisine uuid;
BEGIN
  SELECT o.tenant_id, o.kitchen_id INTO v_tenant, v_cuisine
    FROM public.orders o WHERE o.id = NEW.order_id;
  NEW.order_kitchen_id := v_cuisine;
  IF NEW.tenant_id IS NULL THEN
    NEW.tenant_id := v_tenant;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_order_items_tenant_id ON public.order_items;
CREATE TRIGGER trg_order_items_tenant_id
  BEFORE INSERT OR UPDATE OF order_id, order_kitchen_id ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public.set_order_item_tenant_id();

-- Vues MODIFIABLES, appartenant a `postgres` : le filtre ecrit ici est la seule
-- garde entre restaurants. Les declencheurs de garde de la table restent
-- actifs avec current_user = authenticated (prouve sur le banc). Le
-- signalement "security definer view" du conseiller Supabase est voulu.
CREATE OR REPLACE VIEW public.kitchen_orders WITH (security_barrier = true) AS
SELECT o.kitchen_id AS id, o.tenant_id, o.venue_id, o.order_number, o.table_number, o.table_id,
       o.status, o.notes, o.customer_name, o.service_type, o.room_number, o.preparation_zone,
       o.server_id,
       (SELECT au.full_name FROM public.admin_users au WHERE au.id = o.server_id) AS server_name,
       o.created_at, o.updated_at, o.ready_at, o.served_at, o.completed_at,
       -- imprimee sur le ticket de cuisine d'une commande en livraison
       o.delivery_address
  FROM public.orders o
 WHERE o.tenant_id = ANY ((SELECT public.tenants_avec_droit('kitchen.track'))::uuid[])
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
            AND (o.status IN ('pending', 'confirmed', 'preparing', 'ready')
                 OR o.created_at >= now() - interval '24 hours'));

ALTER VIEW public.kitchen_orders OWNER TO postgres;
ALTER VIEW public.kitchen_order_items OWNER TO postgres;
REVOKE ALL ON public.kitchen_orders, public.kitchen_order_items FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.kitchen_orders, public.kitchen_order_items TO authenticated, service_role;
GRANT UPDATE (status, served_at) ON public.kitchen_orders TO authenticated;
GRANT UPDATE (item_status, held, fired_at) ON public.kitchen_order_items TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. C.12 Marque de caisse
-- ---------------------------------------------------------------------------

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS caisse_at timestamptz;

CREATE OR REPLACE FUNCTION public.marquer_geste_caisse() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $function$
BEGIN
  -- SECURITY INVOKER voulu : current_user doit etre celui de l'appelant. La cle
  -- de service, les fonctions SECURITY DEFINER et les migrations ne posent
  -- donc JAMAIS la marque.
  IF current_user = 'authenticated' THEN
    -- Seulement le paiement, ou le passage a 'cancelled'. Servir ou avancer : jamais.
    -- ET seulement si l'appelant LISAIT deja la commande (lecture sous sa propre
    -- politique : la fonction est INVOKER). Un UPDATE qui ne lit aucune colonne
    -- n'est pas filtre par la politique SELECT : sans cette condition, un poste
    -- de caisse touchait `paid_at` d'anciennes commandes soldees qu'il ne voit
    -- pas, la marque se posait, et tout l'historique lui devenait lisible.
    IF ((NEW.payment_status, NEW.paid_at) IS DISTINCT FROM (OLD.payment_status, OLD.paid_at)
        OR (NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled'))
       AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = OLD.id) THEN
      NEW.caisse_at := now();
    ELSE
      -- Un membre ne pose jamais la marque a la main.
      NEW.caisse_at := OLD.caisse_at;
    END IF;
    -- L'identifiant de cuisine ne se reecrit pas non plus : les lignes, le
    -- stock et les rappels le portent.
    NEW.kitchen_id := OLD.kitchen_id;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.marquer_geste_caisse() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_orders_marque_caisse ON public.orders;
CREATE TRIGGER trg_orders_marque_caisse BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.marquer_geste_caisse();

-- Index des branches de la politique de L2-B (C.2). Le predicat de
-- idx_orders_non_soldees doit rester equivalent a celui de la politique : la
-- preuve se fait par le plan (lot2_predicat_non_soldee.test.sql).
CREATE INDEX IF NOT EXISTS idx_orders_non_soldees ON public.orders (tenant_id)
  WHERE (payment_status IS NULL OR payment_status IN ('pending', 'partial')) AND status <> 'cancelled';
CREATE INDEX IF NOT EXISTS idx_orders_tenant_paid ON public.orders (tenant_id, paid_at)
  WHERE paid_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_tenant_caisse ON public.orders (tenant_id, caisse_at)
  WHERE caisse_at IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 4. C.4 Diffusion privee de la cuisine
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.diffuser_commande_cuisine() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_ligne public.orders;
BEGIN
  BEGIN
    IF TG_TABLE_NAME = 'orders' THEN
      IF TG_OP = 'DELETE' THEN v_ligne := OLD; ELSE v_ligne := NEW; END IF;
    ELSE
      SELECT o.* INTO v_ligne FROM public.orders o WHERE o.id = NEW.order_id;
    END IF;
    IF v_ligne.tenant_id IS NOT NULL THEN
      -- Ni montant ni orders.id : seulement de quoi dire a l'ecran de se recharger.
      PERFORM realtime.send(
        jsonb_build_object('op', TG_OP, 'source', TG_TABLE_NAME, 'id', v_ligne.kitchen_id,
                           'status', v_ligne.status, 'zone', v_ligne.preparation_zone),
        'change', 'kitchen:' || v_ligne.tenant_id::text, true);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- Une panne de diffusion ne bloque jamais une commande, mais laisse une trace.
    RAISE WARNING 'diffuser_commande_cuisine: % (%)', SQLERRM, SQLSTATE;
  END;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.diffuser_commande_cuisine() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_diffuser_commande_cuisine ON public.orders;
CREATE TRIGGER trg_diffuser_commande_cuisine
  AFTER INSERT OR DELETE OR UPDATE OF status, preparation_zone, table_number, notes ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.diffuser_commande_cuisine();
-- Pas de DELETE sur les lignes : la suppression d'un restaurant en efface des
-- milliers, et la suppression de la COMMANDE est deja diffusee.
DROP TRIGGER IF EXISTS trg_diffuser_ligne_cuisine ON public.order_items;
CREATE TRIGGER trg_diffuser_ligne_cuisine
  AFTER INSERT OR UPDATE OF item_status, held, quantity ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public.diffuser_commande_cuisine();

-- La politique ne se cree que la ou Realtime existe (absent d'un Postgres nu).
DO $realtime$
BEGIN
  IF to_regclass('realtime.messages') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "cuisine_ecoute_son_restaurant" ON realtime.messages';
    EXECUTE $pol$
      CREATE POLICY "cuisine_ecoute_son_restaurant" ON realtime.messages
        FOR SELECT TO authenticated USING (
          realtime.messages.extension = 'broadcast'
          -- la ligne lue est bien celle du canal demande (une lecture SQL directe
          -- ne rend pas les autres canaux)
          AND realtime.messages.topic = (SELECT realtime.topic())
          AND (SELECT realtime.topic()) IN (
            SELECT 'kitchen:' || t::text
              FROM unnest((SELECT public.tenants_avec_droit('kitchen.track'))) AS t)
        )
    $pol$;
  END IF;
END
$realtime$;

-- ---------------------------------------------------------------------------
-- 5. C.5 Rapports de la carte, "mes ventes", reprise des reglages
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.assert_tenant_reports_menu(p_tenant_id uuid) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  PERFORM public.assert_tenant_member(p_tenant_id);
  IF NOT (auth.role() = 'service_role' OR public.is_super_admin()
          OR public.has_tenant_write_permission(p_tenant_id, 'reports.menu')) THEN
    RAISE EXCEPTION 'Menu reports require the reports.menu permission'
      USING ERRCODE = '42501';
  END IF;
  PERFORM public.assert_tenant_reports(p_tenant_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.assert_tenant_business_reports_menu(p_tenant_id uuid) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  PERFORM public.assert_tenant_member(p_tenant_id);
  IF NOT (auth.role() = 'service_role' OR public.is_super_admin()
          OR public.has_tenant_write_permission(p_tenant_id, 'reports.menu')) THEN
    RAISE EXCEPTION 'Menu reports require the reports.menu permission'
      USING ERRCODE = '42501';
  END IF;
  IF public.tenant_effective_plan(p_tenant_id) NOT IN ('business', 'enterprise') THEN
    RAISE EXCEPTION 'Advanced reports require the Business plan or higher'
      USING ERRCODE = '42501';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.assert_tenant_reports_menu(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.assert_tenant_reports_menu(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.assert_tenant_business_reports_menu(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.assert_tenant_business_reports_menu(uuid) TO authenticated, service_role;

-- Rapports de la carte : garde `reports.menu`, et les colonnes de VENTE en
-- monnaie (revenue, unit_cost) rendues seulement a qui a `reports.money`.
-- Corps repris tels quels de l'instantane ; seuls la garde, les colonnes en
-- monnaie, le classement et la periode changent.
--
-- PERIODE (S4). Sans `reports.money`, la periode est ELARGIE a des journees de
-- service entieres : le debut recule au debut de sa journee, la fin avance a la
-- fin de la sienne. Le pourcentage de cout matiere, la quantite et le cout de
-- la recette redonnent le chiffre net d'un plat ; sur une fenetre de quelques
-- minutes ce calcul descendait a la commande. Avec `reports.money`, la periode
-- demandee est gardee telle quelle.
--
-- COUTS (S3). La valeur des pertes est un cout matiere, pas un chiffre de
-- vente : `cost_value` est rendue a qui a `inventory.view` (il lit deja
-- `ingredients.cost_per_unit` et `get_losses_by_reason`).
CREATE OR REPLACE FUNCTION public.get_top_items(p_tenant_id uuid, p_start_date timestamp with time zone, p_end_date timestamp with time zone, p_limit integer DEFAULT 10)
 RETURNS TABLE(item_id uuid, item_name text, quantity_sold bigint, revenue numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_montants boolean;
BEGIN
  PERFORM public.assert_tenant_reports_menu(p_tenant_id);
  v_montants := private.montants_visibles(p_tenant_id);
  IF NOT v_montants THEN
    p_start_date := private.debut_journee_service(p_tenant_id, p_start_date);
    p_end_date := private.fin_journee_service(p_tenant_id, p_end_date);
  END IF;
  RETURN QUERY
  SELECT b.item_id, b.item_name, b.quantity_sold,
         CASE WHEN v_montants THEN b.revenue END
    FROM public.get_top_items_brut(p_tenant_id, p_start_date, p_end_date, p_limit) b;
END;
$function$;

DROP FUNCTION IF EXISTS public.get_dish_margins(uuid, timestamptz, timestamptz);
CREATE FUNCTION public.get_dish_margins(p_tenant_id uuid, p_start_date timestamp with time zone, p_end_date timestamp with time zone)
 RETURNS TABLE(item_id uuid, item_name text, quantity_sold bigint, revenue bigint, has_recipe boolean, cost_complete boolean, unit_cost numeric, food_cost_pct numeric, margin_pct numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_montants boolean;
BEGIN
  PERFORM public.assert_tenant_business_reports_menu(p_tenant_id);
  v_montants := private.montants_visibles(p_tenant_id);
  IF NOT v_montants THEN
    p_start_date := private.debut_journee_service(p_tenant_id, p_start_date);
    p_end_date := private.fin_journee_service(p_tenant_id, p_end_date);
  END IF;

  RETURN QUERY
  WITH lignes AS (
    SELECT oi.id AS ligne,
           oi.order_id AS cmd,
           oi.menu_item_id AS plat,
           oi.item_name,
           oi.quantity,
           (oi.quantity * oi.price_at_order)::numeric AS brut,
           COALESCE(o.discount_amount, 0)::numeric AS remise,
           SUM(oi.quantity * oi.price_at_order) OVER (PARTITION BY oi.order_id)::numeric AS total_lignes
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
     WHERE o.tenant_id = p_tenant_id
       AND o.created_at >= p_start_date
       AND o.created_at <= p_end_date
       AND o.status != 'cancelled'
       AND o.payment_status IN ('paid', 'partial')
  ),
  -- Part de remise de chaque ligne, en unites mineures entieres: part
  -- arrondie a l'inferieur, puis le reste de la commande va a sa ligne la plus
  -- grosse. La somme des parts d'une commande egale EXACTEMENT sa remise
  -- (1 000 sur 3 plats egaux: 334 + 333 + 333, jamais 999 ni 1 001).
  base AS (
    SELECT l.*,
           CASE WHEN l.total_lignes > 0
                THEN floor(l.remise * l.brut / l.total_lignes) ELSE 0 END AS part_base,
           row_number() OVER (PARTITION BY l.cmd ORDER BY l.brut DESC, l.ligne) AS rang
      FROM lignes l
  ),
  parts AS (
    SELECT b.*,
           b.part_base
             + CASE WHEN b.rang = 1 AND b.total_lignes > 0
                    THEN b.remise - SUM(b.part_base) OVER (PARTITION BY b.cmd)
                    ELSE 0 END AS part
      FROM base b
  ),
  ventes AS (
    SELECT p.plat,
           MAX(p.item_name)::text AS nom,
           SUM(p.quantity)::bigint AS qte,
           SUM(p.brut - p.part)::bigint AS ca
      FROM parts p
     GROUP BY p.plat
  ),
  fiches AS (
    SELECT r.menu_item_id AS plat,
           SUM(r.quantity_needed * i.cost_per_unit) AS cout,
           bool_and(i.cost_per_unit > 0) AS complet
      FROM recipes r
      JOIN ingredients i ON i.id = r.ingredient_id AND i.tenant_id = r.tenant_id
     WHERE r.tenant_id = p_tenant_id
     GROUP BY r.menu_item_id
  )
  SELECT v.plat, v.nom, v.qte,
         CASE WHEN v_montants THEN v.ca END,
         (f.plat IS NOT NULL),
         COALESCE(f.complet, false),
         CASE WHEN v_montants THEN f.cout END,
         -- Pourcentages toujours rendus (decision 6) : cout matiere et marge.
         CASE WHEN f.cout IS NOT NULL AND v.ca > 0 THEN round(f.cout * v.qte * 100 / v.ca, 1) END,
         CASE WHEN f.cout IS NOT NULL AND v.ca > 0 THEN round(100 - f.cout * v.qte * 100 / v.ca, 1) END
    FROM ventes v
    LEFT JOIN fiches f ON f.plat = v.plat
   -- Sans les montants, le classement ne suit pas le chiffre non plus.
   ORDER BY (CASE WHEN v_montants THEN v.ca ELSE v.qte END) DESC, v.nom ASC;
END;
$function$;
ALTER FUNCTION public.get_dish_margins(uuid, timestamptz, timestamptz) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_dish_margins(uuid, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_dish_margins(uuid, timestamptz, timestamptz) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_venue_top_items(p_tenant_id uuid, p_start_date timestamp with time zone, p_end_date timestamp with time zone, p_limit integer DEFAULT 5)
 RETURNS TABLE(venue_id uuid, item_id uuid, item_name text, quantity_sold bigint, revenue bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_montants boolean;
BEGIN
  PERFORM public.assert_tenant_business_reports_menu(p_tenant_id);
  v_montants := private.montants_visibles(p_tenant_id);
  IF NOT v_montants THEN
    p_start_date := private.debut_journee_service(p_tenant_id, p_start_date);
    p_end_date := private.fin_journee_service(p_tenant_id, p_end_date);
  END IF;

  RETURN QUERY
  WITH ventes AS (
    SELECT ve.id AS espace,
           oi.menu_item_id AS plat,
           MAX(oi.item_name)::text AS nom,
           SUM(oi.quantity)::bigint AS qte,
           SUM(oi.quantity * oi.price_at_order)::bigint AS ca
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      -- Commandes anterieures a la migration (venue_id vide): zone de leur table.
      LEFT JOIN tables t ON o.venue_id IS NULL AND t.id = o.table_id AND t.tenant_id = o.tenant_id
      LEFT JOIN zones z ON z.id = t.zone_id AND z.tenant_id = o.tenant_id
      LEFT JOIN venues ve ON ve.id = COALESCE(o.venue_id, z.venue_id) AND ve.tenant_id = o.tenant_id
     WHERE o.tenant_id = p_tenant_id
       AND o.created_at >= p_start_date
       AND o.created_at <= p_end_date
       AND o.status != 'cancelled'
       AND o.payment_status IN ('paid', 'partial')
     GROUP BY ve.id, oi.menu_item_id
  ),
  classees AS (
    SELECT v.*, row_number() OVER (PARTITION BY v.espace ORDER BY v.qte DESC, v.ca DESC, v.nom ASC, v.plat ASC) AS rang
      FROM ventes v
  )
  SELECT c.espace, c.plat, c.nom, c.qte, CASE WHEN v_montants THEN c.ca END
    FROM classees c
   WHERE c.rang <= LEAST(GREATEST(COALESCE(p_limit, 5), 1), 20)
   ORDER BY c.espace NULLS LAST, c.rang;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_stock_losses_report(p_tenant_id uuid, p_start_date timestamp with time zone, p_end_date timestamp with time zone)
 RETURNS TABLE(ingredient_id uuid, ingredient_name text, unit text, quantity numeric, cost_value numeric, movement_count bigint, main_reason text, cost_complete boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_montants boolean;
  v_couts boolean;
BEGIN
  PERFORM public.assert_tenant_business_reports_menu(p_tenant_id);
  v_montants := private.montants_visibles(p_tenant_id);
  -- S3 : un cout matiere, lisible avec `inventory.view`.
  v_couts := v_montants OR public.has_tenant_write_permission(p_tenant_id, 'inventory.view');

  RETURN QUERY
  WITH pertes AS (
    SELECT sm.ingredient_id AS ing, ABS(sm.quantity) AS qte, sm.reason_code AS motif
      FROM stock_movements sm
     WHERE sm.tenant_id = p_tenant_id
       AND sm.movement_type = 'loss'
       AND sm.created_at >= p_start_date
       AND sm.created_at <= p_end_date
  ),
  motifs AS (
    SELECT DISTINCT ON (x.ing) x.ing, x.motif
      FROM (SELECT ing, motif, SUM(qte) AS q FROM pertes GROUP BY ing, motif) x
     ORDER BY x.ing, x.q DESC, x.motif ASC NULLS LAST
  )
  SELECT i.id, i.name::text, i.unit::text,
         SUM(pe.qte),
         CASE WHEN v_couts THEN SUM(pe.qte * i.cost_per_unit) END,
         COUNT(*)::bigint,
         m.motif::text,
         (i.cost_per_unit > 0)
    FROM pertes pe
    JOIN ingredients i ON i.id = pe.ing AND i.tenant_id = p_tenant_id
    LEFT JOIN motifs m ON m.ing = pe.ing
   GROUP BY i.id, i.name, i.unit, i.cost_per_unit, m.motif
   ORDER BY (CASE WHEN v_couts THEN SUM(pe.qte * i.cost_per_unit) ELSE SUM(pe.qte) END) DESC, 2 ASC;
END;
$function$;

-- "Mes ventes" (decision 4 : toutes les formules, Starter compris).
-- `commandes` : celles ou server_id est a soi. `encaisse` : les paiements
-- saisis par soi (payments.created_by, pose par la base), par moyen,
-- remboursements en negatif.
CREATE OR REPLACE FUNCTION public.get_my_sales(p_tenant_id uuid, p_start timestamptz, p_end timestamptz)
RETURNS TABLE(nature text, moyen text, nombre bigint, montant bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_moi uuid[];
BEGIN
  IF NOT public.has_tenant_write_permission(p_tenant_id, 'reports.own') THEN
    RAISE EXCEPTION 'My sales require the reports.own permission on tenant %', p_tenant_id
      USING ERRCODE = '42501';
  END IF;
  SELECT coalesce(array_agg(au.id), '{}'::uuid[]) INTO v_moi
    FROM public.admin_users au
   WHERE au.user_id = (SELECT auth.uid())
     AND au.tenant_id = p_tenant_id
     AND au.is_active IS TRUE
     AND au.deleted_at IS NULL;
  RETURN QUERY
  SELECT 'commandes'::text, NULL::text, count(*)::bigint, coalesce(sum(o.total), 0)::bigint
    FROM public.orders o
   WHERE o.tenant_id = p_tenant_id
     AND o.server_id = ANY (v_moi)
     AND o.status <> 'cancelled'
     AND o.created_at >= p_start AND o.created_at < p_end
  UNION ALL
  SELECT 'encaisse'::text, p.method, count(*)::bigint,
         coalesce(sum(CASE WHEN p.status = 'refunded' THEN -p.amount ELSE p.amount END), 0)::bigint
    FROM public.payments p
   WHERE p.tenant_id = p_tenant_id
     AND p.created_by = ANY (v_moi)
     AND p.created_at >= p_start AND p.created_at < p_end
   GROUP BY p.method;
END;
$function$;
REVOKE ALL ON FUNCTION public.get_my_sales(uuid, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_my_sales(uuid, timestamptz, timestamptz) TO authenticated;

-- Controle : les colonnes de retour des fonctions de carte sont celles que la
-- liste ecrite des colonnes "en monnaie" connait (revenue, unit_cost,
-- cost_value). Une colonne ajoutee sans passer par cette liste annule le fichier.
DO $controle$
DECLARE
  v_ecart text;
BEGIN
  SELECT string_agg(x.fonction || ' -> ' || x.colonnes, ' ; ') INTO v_ecart
  FROM (
    SELECT p.proname AS fonction,
           array_to_string(p.proargnames[p.pronargs + 1:], ',') AS colonnes
      FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace
       AND p.proname IN ('get_top_items', 'get_dish_margins', 'get_venue_top_items', 'get_stock_losses_report')
  ) x
  WHERE (x.fonction, x.colonnes) NOT IN (
    ('get_top_items', 'item_id,item_name,quantity_sold,revenue'),
    ('get_dish_margins', 'item_id,item_name,quantity_sold,revenue,has_recipe,cost_complete,unit_cost,food_cost_pct,margin_pct'),
    ('get_venue_top_items', 'venue_id,item_id,item_name,quantity_sold,revenue'),
    ('get_stock_losses_report', 'ingredient_id,ingredient_name,unit,quantity,cost_value,movement_count,main_reason,cost_complete')
  );
  IF v_ecart IS NOT NULL THEN
    RAISE EXCEPTION 'L2-A : colonnes de retour inattendues pour les rapports de la carte : %', v_ecart;
  END IF;
END
$controle$;

-- Reprise (M5, N12), la ou `reports.money` est regle et `reports.menu` absent :
--   true  -> reports.menu true (la personne garde les rapports de la carte) ;
--   false -> reports.menu false SEULEMENT si la matrice donne reports.money a
--            l'un des postes (le refus retirait alors reellement les
--            rapports). Sinon rien : un chef garde les rapports de la carte.
-- @reprise-rapports:debut (les tests rejouent ce bloc tel quel)
UPDATE public.admin_users au
   SET permission_overrides = au.permission_overrides
       || jsonb_build_object('reports.menu', (au.permission_overrides -> 'reports.money') = 'true'::jsonb)
 WHERE au.permission_overrides ? 'reports.money'
   AND NOT au.permission_overrides ? 'reports.menu'
   AND ((au.permission_overrides -> 'reports.money') = 'true'::jsonb
        OR 'owner' = ANY (au.postes)
        OR EXISTS (SELECT 1 FROM private.matrice_postes() m
                    WHERE m.poste = ANY (au.postes) AND m.droit = 'reports.money' AND m.niveau = 'full'));

UPDATE public.invitations i
   SET permission_overrides = i.permission_overrides
       || jsonb_build_object('reports.menu', (i.permission_overrides -> 'reports.money') = 'true'::jsonb)
 WHERE i.permission_overrides ? 'reports.money'
   AND NOT i.permission_overrides ? 'reports.menu'
   AND ((i.permission_overrides -> 'reports.money') = 'true'::jsonb
        OR 'owner' = ANY (i.postes)
        OR EXISTS (SELECT 1 FROM private.matrice_postes() m
                    WHERE m.poste = ANY (i.postes) AND m.droit = 'reports.money' AND m.niveau = 'full'));

UPDATE public.poste_permissions pp
   SET permissions = pp.permissions
       || jsonb_build_object('reports.menu', (pp.permissions -> 'reports.money') = 'true'::jsonb)
 WHERE pp.permissions ? 'reports.money'
   AND NOT pp.permissions ? 'reports.menu'
   AND ((pp.permissions -> 'reports.money') = 'true'::jsonb
        OR EXISTS (SELECT 1 FROM private.matrice_postes() m
                    WHERE m.poste = pp.poste AND m.droit = 'reports.money' AND m.niveau = 'full'));
-- @reprise-rapports:fin

-- ---------------------------------------------------------------------------
-- 6. C.9 Stock : reference_id ne porte plus orders.id
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.destock_order(p_order_id uuid, p_tenant_id uuid, p_created_by uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_count INT := 0;
  v_item RECORD;
  v_recipe RECORD;
  v_new_stock NUMERIC(10,3);
  v_required NUMERIC(10,3);
  v_ref uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('destock_order:' || p_order_id::text));

  -- C.9 : la reference lisible d'une commande est son kitchen_id, plus son id.
  SELECT o.kitchen_id INTO v_ref FROM public.orders o WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id;

  IF EXISTS (
    SELECT 1 FROM public.stock_movements
    WHERE reference_id = v_ref
      AND movement_type = 'order_destock'
  ) THEN
    RETURN 0;
  END IF;

  FOR v_item IN
    SELECT oi.menu_item_id, oi.quantity
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    WHERE oi.order_id = p_order_id
      AND o.tenant_id = p_tenant_id
  LOOP
    FOR v_recipe IN
      SELECT r.ingredient_id, r.quantity_needed
      FROM public.recipes r
      WHERE r.menu_item_id = v_item.menu_item_id
        AND r.tenant_id = p_tenant_id
    LOOP
      v_required := v_recipe.quantity_needed * v_item.quantity;

      -- C-048 (decision du proprietaire du 2026-11-12): on deduit ce qui est
      -- consomme, meme si le stock passe sous zero. Le stock reste juste (le
      -- registre explique chaque gramme) et le controle de stock bas, lance
      -- juste apres par schedule-destock, previent le restaurant.
      UPDATE public.ingredients
      SET current_stock = current_stock - v_required
      WHERE id = v_recipe.ingredient_id
        AND tenant_id = p_tenant_id
      RETURNING current_stock INTO v_new_stock;

      -- Ingredient disparu depuis la fiche technique: rien a deduire, et
      -- surtout pas de blocage du reste de la commande.
      IF NOT FOUND THEN
        CONTINUE;
      END IF;

      INSERT INTO public.stock_movements (tenant_id, ingredient_id, movement_type, quantity, reference_id, created_by)
      VALUES (
        p_tenant_id, v_recipe.ingredient_id, 'order_destock',
        -v_required, v_ref, p_created_by
      );

      v_count := v_count + 1;
    END LOOP;
  END LOOP;

  -- La disponibilite est recalculee APRES la boucle, jamais dedans.
  -- ORDRE DE VERROUS: tous les chemins stock prennent d'abord les lignes
  -- `ingredients`, puis `menu_items`. Appeler sync dans la boucle gardait un
  -- verrou sur `menu_items` pendant qu'on allait verrouiller l'ingredient
  -- suivant, ce qui fermait un cycle avec une reception de marchandise
  -- (`adjust_ingredient_stock_tx`, qui verrouille l'ingredient puis les plats):
  -- deadlock 40P01, et ce declencheur tourne sur le chemin chaud de la prise de
  -- commande. En sortant d'ici, l'ordre est le meme partout.
  -- (Reste inchange et hors sujet ici: deux destockages concurrents peuvent
  -- encore se croiser sur deux ingredients, la boucle de recette n'ayant pas
  -- d'ordre garanti.)
  FOR v_recipe IN
    SELECT sm.ingredient_id, SUM(sm.quantity) AS delta
    FROM public.stock_movements sm
    WHERE sm.reference_id = v_ref
      AND sm.tenant_id = p_tenant_id
      AND sm.movement_type = 'order_destock'
    GROUP BY sm.ingredient_id
  LOOP
    SELECT current_stock INTO v_new_stock
    FROM public.ingredients
    WHERE id = v_recipe.ingredient_id AND tenant_id = p_tenant_id;
    -- delta est negatif: l'etat d'avant est `apres - delta`.
    PERFORM public.sync_menu_availability(
      p_tenant_id, v_recipe.ingredient_id, v_new_stock - v_recipe.delta, v_new_stock
    );
  END LOOP;

  RETURN v_count;
END;
$function$;

CREATE OR REPLACE FUNCTION public.restock_order(p_order_id uuid, p_tenant_id uuid, p_created_by uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_count INT := 0;
  v_mov RECORD;
  v_new_stock NUMERIC(10,3);
  -- Ingredients effectivement recredites par CET appel, pour ne recalculer la
  -- disponibilite qu'apres la boucle (voir la note d'ordre de verrous).
  v_ids uuid[] := '{}';
  v_deltas numeric[] := '{}';
  v_i INT;
  v_ref uuid;
BEGIN
  -- B123: verrou par commande, comme destock_order. Deux annulations
  -- simultanees lisaient toutes deux "pas encore de order_restock" avant que
  -- la premiere ne valide, et la seconde recreditait une deuxieme fois. Avec
  -- le verrou, la seconde attend la fin de la premiere puis voit ses lignes.
  PERFORM pg_advisory_xact_lock(hashtext('restock_order:' || p_order_id::text));

  -- C.9 : la reference lisible d'une commande est son kitchen_id, plus son id.
  SELECT o.kitchen_id INTO v_ref FROM public.orders o WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id;

  FOR v_mov IN
    SELECT sm.ingredient_id, SUM(sm.quantity) AS net_destocked
    FROM public.stock_movements sm
    WHERE sm.reference_id = v_ref
      AND sm.tenant_id = p_tenant_id
      AND sm.movement_type = 'order_destock'
    GROUP BY sm.ingredient_id
    HAVING SUM(sm.quantity) < 0
  LOOP
    IF EXISTS (
      SELECT 1 FROM public.stock_movements r
      WHERE r.reference_id = v_ref
        AND r.tenant_id = p_tenant_id
        AND r.movement_type = 'order_restock'
        AND r.ingredient_id = v_mov.ingredient_id
    ) THEN
      CONTINUE;
    END IF;

    UPDATE public.ingredients
    SET current_stock = current_stock + ABS(v_mov.net_destocked)
    WHERE id = v_mov.ingredient_id
      AND tenant_id = p_tenant_id
    RETURNING current_stock INTO v_new_stock;

    IF NOT FOUND THEN
      CONTINUE;
    END IF;

    INSERT INTO public.stock_movements (tenant_id, ingredient_id, movement_type, quantity, reference_id, notes, created_by)
    VALUES (
      p_tenant_id, v_mov.ingredient_id, 'order_restock',
      ABS(v_mov.net_destocked), v_ref, 'Annulation / remboursement commande', p_created_by
    );

    v_ids := v_ids || v_mov.ingredient_id;
    v_deltas := v_deltas || ABS(v_mov.net_destocked);
    v_count := v_count + 1;
  END LOOP;

  -- Meme raison que dans destock_order: `menu_items` apres `ingredients`,
  -- jamais entre deux. Les deltas sont accumules plutot que relus depuis le
  -- ledger, pour ne traiter QUE les ingredients recredites par cet appel (un
  -- restockage partiel anterieur ne doit pas etre rejoue comme une transition).
  FOR v_i IN 1 .. COALESCE(array_length(v_ids, 1), 0) LOOP
    SELECT current_stock INTO v_new_stock
    FROM public.ingredients
    WHERE id = v_ids[v_i] AND tenant_id = p_tenant_id;
    PERFORM public.sync_menu_availability(
      p_tenant_id, v_ids[v_i], v_new_stock - v_deltas[v_i], v_new_stock
    );
  END LOOP;

  RETURN v_count;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_stock_movements_page(p_tenant_id uuid, p_limit integer DEFAULT 200, p_offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, tenant_id uuid, ingredient_id uuid, movement_type text, quantity numeric, reference_id uuid, notes text, reason_code text, created_by uuid, supplier_id uuid, created_at timestamp with time zone, ingredient_name text, ingredient_unit text, supplier_name text, author_name text, order_number text, total_count bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.assert_inventory_view(p_tenant_id);
  RETURN QUERY
  SELECT
    sm.id, sm.tenant_id, sm.ingredient_id, sm.movement_type, sm.quantity,
    sm.reference_id, sm.notes, sm.reason_code, sm.created_by, sm.supplier_id, sm.created_at,
    (SELECT i.name FROM public.ingredients i WHERE i.id = sm.ingredient_id) AS ingredient_name,
    (SELECT i.unit FROM public.ingredients i WHERE i.id = sm.ingredient_id) AS ingredient_unit,
    (SELECT s.name FROM public.suppliers s WHERE s.id = sm.supplier_id) AS supplier_name,
    (SELECT au.full_name FROM public.admin_users au
       WHERE au.user_id = sm.created_by AND au.tenant_id = sm.tenant_id
       LIMIT 1) AS author_name,
    -- Tenant-scope la jointure: reference_id seul pourrait designer la commande
    -- d'un autre restaurant si un uuid etait devine.
    CASE WHEN sm.movement_type IN ('order_destock', 'order_restock') THEN
      (SELECT o.order_number FROM public.orders o
         WHERE o.kitchen_id = sm.reference_id AND o.tenant_id = sm.tenant_id)
    END AS order_number,
    COUNT(*) OVER() AS total_count
  FROM public.stock_movements sm
  WHERE sm.tenant_id = p_tenant_id
  ORDER BY sm.created_at DESC, sm.id DESC
  LIMIT GREATEST(COALESCE(p_limit, 200), 0)
  OFFSET GREATEST(COALESCE(p_offset, 0), 0);
END;
$function$;

-- @reprise-stock:debut (les tests rejouent ce bloc tel quel)
UPDATE public.stock_movements sm
   SET reference_id = o.kitchen_id
  FROM public.orders o
 WHERE sm.reference_id = o.id
   AND sm.movement_type IN ('order_destock', 'order_restock');
-- @reprise-stock:fin

DO $controle$
DECLARE
  v_reste bigint;
BEGIN
  SELECT count(*) INTO v_reste
    FROM public.stock_movements sm
    JOIN public.orders o ON o.id = sm.reference_id
   WHERE sm.movement_type IN ('order_destock', 'order_restock');
  IF v_reste > 0 THEN
    RAISE EXCEPTION 'L2-A : % mouvement(s) de stock portent encore un orders.id', v_reste;
  END IF;
END
$controle$;

-- ---------------------------------------------------------------------------
-- 7. C.11 Rappels : la cle de sujet ne porte plus orders.id
-- ---------------------------------------------------------------------------
-- Cle = '<uuid>' (order_not_started) ou '<uuid>@<ready_at>' (order_ready_not_served).
--
-- CE FICHIER NE REPREND AUCUNE CLE. L'ancien code cherche ses rappels ouverts
-- par `orders.id` : reprendre les cles ici, avant lui, les lui rendait
-- introuvables. Il soldait alors chaque rappel ouvert et retirait sa
-- notification de la cloche, alors que la commande attendait encore, sans la
-- renvoyer : une alerte PERDUE par rappel ouvert (les audits S6 et F5
-- annoncaient une alerte en double ; le banc a mesure 10 rappels ouverts et 6
-- notifications, puis 0 et 0).
-- La reprise est donc une FONCTION, que le nouveau code appelle au debut de
-- chaque passage de la tache des rappels : les cles ecrites par l'ancien code
-- sont reprises AVANT que le nouveau ne cherche les siennes. L2-B l'appelle une
-- derniere fois, sans borne de date.
--
-- Une ligne dont la cle reprise existe deja (meme regle, meme destinataire,
-- meme niveau) est laissee telle quelle : la contrainte `reminders_once`
-- refuserait le doublon et annulerait tout. L2-B retire ces restes.
CREATE OR REPLACE FUNCTION public.reprendre_cles_rappels(p_depuis timestamptz DEFAULT NULL) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_n bigint;
BEGIN
  UPDATE public.reminders r
     SET subject_key = o.kitchen_id::text || substr(r.subject_key, 37)
    FROM public.orders o
   WHERE r.rule IN ('order_ready_not_served', 'order_not_started')
     AND (p_depuis IS NULL OR r.created_at >= p_depuis)
     -- le CASE garantit que seul un debut de cle en forme d'uuid est converti
     AND o.id = CASE WHEN r.subject_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
                     THEN left(r.subject_key, 36)::uuid END
     AND o.tenant_id = r.tenant_id
     AND NOT EXISTS (
           SELECT 1 FROM public.reminders d
            WHERE d.tenant_id = r.tenant_id AND d.rule = r.rule
              AND d.recipient_id = r.recipient_id AND d.level = r.level
              AND d.subject_key = o.kitchen_id::text || substr(r.subject_key, 37));
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$function$;
REVOKE ALL ON FUNCTION public.reprendre_cles_rappels(timestamptz) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reprendre_cles_rappels(timestamptz) TO service_role;

-- ---------------------------------------------------------------------------
-- 8. Series par jour : la journee de SERVICE, comme les totaux (decision 7)
-- ---------------------------------------------------------------------------
-- Les totaux et les periodes suivent la journee de service du restaurant. Les
-- series par jour (chiffre par jour, jour de la semaine de la carte des heures
-- et du bilan hebdomadaire, semaine et mois de la comparaison) suivaient encore
-- le calendrier : une vente de 02:00 comptait dans le total de la veille mais
-- sa barre etait celle du lendemain. Une seule regle : private.jour_de_service.
-- Corps repris tels quels de la base ; seuls le jour et les bornes changent.
-- Signatures, gardes et droits inchanges (CREATE OR REPLACE les conserve).

-- Date de la journee de service qui contient l'instant : le jour ou elle a
-- COMMENCE. Meme regle que private.debut_journee_service (un test les compare).
CREATE OR REPLACE FUNCTION private.jour_de_service(p_tz text, p_heure integer, p_at timestamptz) RETURNS date
LANGUAGE sql STABLE SET search_path = '' AS $function$
  SELECT ((p_at AT TIME ZONE p_tz) - make_interval(hours => p_heure))::date;
$function$;
REVOKE ALL ON FUNCTION private.jour_de_service(text, integer, timestamptz) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.jour_de_service(text, integer, timestamptz) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_daily_revenue_brut(p_tenant_id uuid, p_start_date timestamp with time zone, p_end_date timestamp with time zone, p_timezone text DEFAULT 'UTC'::text)
 RETURNS TABLE(day date, revenue numeric, order_count bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tz text;
  v_heure integer;
BEGIN
  PERFORM public.assert_tenant_member(p_tenant_id);
  PERFORM public.assert_valid_timezone(p_timezone);
  -- Le jour d'une barre est la journee de SERVICE du restaurant (son fuseau,
  -- son heure de bascule), pas le jour du calendrier de p_timezone, qui reste
  -- accepte pour ne pas changer la signature.
  SELECT t.timezone, t.service_day_start_hour INTO v_tz, v_heure
    FROM public.tenants t WHERE t.id = p_tenant_id;
  RETURN QUERY
  SELECT private.jour_de_service(v_tz, v_heure, p.created_at) AS day,
    COALESCE(SUM(CASE WHEN p.status = 'refunded' THEN -p.amount ELSE p.amount END), 0)::NUMERIC AS revenue,
    COUNT(DISTINCT p.order_id) FILTER (WHERE p.status = 'completed')::BIGINT AS order_count
  FROM payments p
  WHERE p.tenant_id = p_tenant_id AND p.created_at >= p_start_date AND p.created_at <= p_end_date
  GROUP BY 1 ORDER BY 1 ASC;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_sales_heatmap(p_tenant_id uuid, p_start_date timestamp with time zone, p_end_date timestamp with time zone, p_timezone text)
 RETURNS TABLE(day_of_week integer, hour_of_day integer, revenue bigint, order_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tz text;
  v_heure integer;
BEGIN
  PERFORM public.assert_tenant_business_reports(p_tenant_id);
  PERFORM public.assert_valid_timezone(p_timezone);
  -- Le JOUR de la semaine est celui de la journee de service (une vente du
  -- dimanche a 02:00 appartient au service du samedi). L'HEURE reste l'heure
  -- de l'horloge, dans le fuseau du restaurant.
  SELECT t.timezone, t.service_day_start_hour INTO v_tz, v_heure
    FROM public.tenants t WHERE t.id = p_tenant_id;

  RETURN QUERY
  WITH registre AS (
    SELECT EXTRACT(isodow FROM private.jour_de_service(v_tz, v_heure, p.created_at))::integer AS jour,
           EXTRACT(hour FROM (p.created_at AT TIME ZONE v_tz))::integer AS heure,
           p.order_id,
           p.status,
           p.amount,
           p.created_at,
           p.id
      FROM payments p
     WHERE p.tenant_id = p_tenant_id
       AND p.created_at >= p_start_date
       AND p.created_at <= p_end_date
  ),
  argent AS (
    SELECT r.jour, r.heure,
           SUM(CASE WHEN r.status = 'refunded' THEN -r.amount ELSE r.amount END)::bigint AS ca
      FROM registre r
     GROUP BY r.jour, r.heure
  ),
  premiers AS (
    SELECT DISTINCT ON (r.order_id) r.jour, r.heure
      FROM registre r
     WHERE r.status = 'completed'
     ORDER BY r.order_id, r.created_at, r.id
  ),
  commandes AS (
    SELECT pr.jour, pr.heure, COUNT(*)::bigint AS nb
      FROM premiers pr
     GROUP BY pr.jour, pr.heure
  )
  SELECT a.jour, a.heure, a.ca, COALESCE(c.nb, 0)::bigint
    FROM argent a
    LEFT JOIN commandes c ON c.jour = a.jour AND c.heure = a.heure
   ORDER BY 1, 2;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_period_comparison(p_tenant_id uuid, p_mode text, p_timezone text)
 RETURNS TABLE(period text, start_at timestamp with time zone, end_at timestamp with time zone, revenue bigint, order_count bigint, avg_basket bigint, tips bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_local_now timestamp;
  v_cur_start timestamp;
  v_prev_start timestamp;
  v_prev_end timestamp;
  v_step interval;
  v_tz text;
  v_bascule interval;
BEGIN
  PERFORM public.assert_tenant_business_reports(p_tenant_id);
  PERFORM public.assert_valid_timezone(p_timezone);
  IF p_mode NOT IN ('week', 'month') THEN
    RAISE EXCEPTION 'Unknown comparison mode: %', p_mode USING ERRCODE = '22023';
  END IF;

  v_step := CASE p_mode WHEN 'week' THEN interval '1 week' ELSE interval '1 month' END;
  -- Semaine et mois de SERVICE : ils commencent a l'heure de bascule du
  -- restaurant, dans son fuseau. Le calendrier est lu a "maintenant moins la
  -- bascule", puis chaque borne est avancee d'autant.
  SELECT t.timezone, make_interval(hours => t.service_day_start_hour) INTO v_tz, v_bascule
    FROM public.tenants t WHERE t.id = p_tenant_id;
  v_local_now := (now() AT TIME ZONE v_tz) - v_bascule;
  v_cur_start := date_trunc(p_mode, v_local_now);
  v_prev_start := v_cur_start - v_step;
  -- Meme duree ecoulee, sans deborder sur la periode en cours (un 31 contre un
  -- mois precedent de 30 jours s'arrete a la fin de ce mois).
  v_prev_end := LEAST(v_prev_start + (v_local_now - v_cur_start), v_cur_start - interval '1 microsecond');

  RETURN QUERY
  SELECT b.p, b.s, b.e,
         s.total_revenue::bigint,
         s.total_orders::bigint,
         ROUND(s.avg_basket)::bigint,
         s.total_tips::bigint
    FROM (VALUES
            ('current'::text, (v_cur_start + v_bascule) AT TIME ZONE v_tz, now()),
            ('previous'::text, (v_prev_start + v_bascule) AT TIME ZONE v_tz, (v_prev_end + v_bascule) AT TIME ZONE v_tz)
         ) AS b(p, s, e)
   CROSS JOIN LATERAL public.get_order_summary(p_tenant_id, b.s, b.e) s;
END;
$function$;

CREATE OR REPLACE FUNCTION public.reminder_coach_slots(p_tenant_id uuid, p_since timestamp with time zone, p_until timestamp with time zone, p_tz text)
 RETURNS TABLE(dow integer, hour integer, orders bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- Jour de la semaine = journee de SERVICE du restaurant ; heure = horloge.
  SELECT extract(dow FROM private.jour_de_service(t.timezone, t.service_day_start_hour, o.created_at))::integer,
         extract(hour FROM o.created_at AT TIME ZONE t.timezone)::integer,
         count(*)
  FROM public.orders o
  JOIN public.tenants t ON t.id = o.tenant_id
  WHERE o.tenant_id = p_tenant_id
    AND o.status <> 'cancelled'
    AND o.created_at >= p_since
    AND o.created_at < p_until
  GROUP BY 1, 2;
$function$;

COMMIT;
