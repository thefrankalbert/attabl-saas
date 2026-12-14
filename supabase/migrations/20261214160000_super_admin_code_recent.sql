-- ============================================================================
-- Super administrateur : fenetre de 15 minutes exigee AUSSI par la base
-- (residu du lot L2-M1 de l'audit de securite du 2026-12-13).
--
-- PROBLEME. Les fonctions SQL acceptaient
-- public.is_super_admin() seul : un jeton aal2 suffisait, quel que soit son
-- age. Avec un jeton vole, un appel PostgREST direct (cle anon + jeton)
-- encaissait, remboursait ou deplacait une commande dans n'importe quel
-- restaurant, sans passer par le code ni par son journal.
--
-- CORRECTION.
--   1. private.super_admin_code_recent() : public.is_super_admin() ET la preuve
--      `totp` la plus recente du claim `amr` date de 900 s au plus. Meme calcul
--      que verifierSessionPlateforme (latestAmrTimestamp(amr, 'totp'), refus si
--      `now - code > fenetre`), avec la fenetre de 15 min que la PR L2-M1 donne
--      au code. Echec ferme : amr absent, illisible ou sans totp -> faux.
--   2. Les gardes d'ECRITURE des 12 fonctions ci-dessous l'exigent a la place
--      de public.is_super_admin(). Chaque corps est celui STOCKE en production
--      le 2026-12-14 (pg_get_functiondef, lecture seule), repris a l'identique :
--      seule l'expression de garde change (et un commentaire de cancel_comp).
--   3. Les 7 politiques RLS d'ecriture de plateforme (platform_settings,
--      beta_feedback, admin_users) l'exigent aussi (fin du fichier).
--
-- LECTURES : aal2 seul, garde volontairement. Fonctions concernees :
--   assert_tenant_member, assert_inventory_view, assert_tenant_reports_view,
--   assert_tenant_reports_menu, assert_tenant_business_reports_menu,
--   get_house_account_balances, get_restaurant_day_start,
--   private.montants_visibles, mon_restaurant_a_le_stock.
--   Raisons : (a) elles ne modifient rien ; (b) assert_tenant_member est aussi
--   appelee en tete de record_tender, record_refund, reassign_order_table et
--   close_table_session_if_settled, mais chacune de ces ecritures porte ENSUITE
--   sa propre garde (super administrateur recent OU membre actif avec le droit)
--   : un super administrateur hors fenetre y tombe dans la branche membre et
--   recoit 42501 (verifie par les temoins pgTAP) ; (c) mon_restaurant_a_le_stock
--   juge un droit de FORMULE, pas une autorisation (la RLS d'ingredients garde
--   l'ecriture) ; (d) exiger un code de moins de 15 minutes pour LIRE couperait
--   le tableau de bord de la plateforme toutes les 15 minutes sans fermer de
--   chemin d'ecriture.
--
-- DEPLOIEMENT, ORDRE OBLIGATOIRE : a appliquer UNIQUEMENT apres la fusion et
-- la mise en ligne de la PR L2-M1 cote code (FENETRE_PLATEFORME_SECONDES de
-- session-plateforme.ts ramenee de 12 h a 15 min, plus son correctif beta),
-- puis apres sauvegarde verifiee et oui du proprietaire. Appliquee avant, la
-- base refuserait des ecritures que la console autorise encore (code de plus
-- de 15 min mais de moins de 12 h).
-- RETOUR ARRIERE : recreer les 12 corps et les 7 politiques avec
-- public.is_super_admin() (supabase/schema.sql), puis DROP FUNCTION
-- private.super_admin_code_recent().
-- IDEMPOTENTE : CREATE OR REPLACE partout.
-- Pas de BEGIN/COMMIT : appliquer avec psql --single-transaction.
-- ============================================================================

SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION private.super_admin_code_recent()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  RETURN public.is_super_admin()
     AND coalesce(
           extract(epoch FROM now()) - (
             SELECT max((e ->> 'timestamp')::numeric)
               FROM jsonb_array_elements(
                      CASE WHEN jsonb_typeof((SELECT auth.jwt()) -> 'amr') = 'array'
                           THEN (SELECT auth.jwt()) -> 'amr'
                           ELSE '[]'::jsonb END) AS e
              WHERE e ->> 'method' = 'totp'
                AND jsonb_typeof(e -> 'timestamp') = 'number'
           ) <= 900,
           false);
END;
$function$;

COMMENT ON FUNCTION private.super_admin_code_recent() IS
  'Super administrateur (aal2) dont le dernier code TOTP date de 15 minutes au plus. Garde des ecritures de plateforme.';

-- plpgsql et non sql : le corps n'est pas resolu a la creation, donc la
-- migration passe aussi sur un banc sans le schema auth (Tests des scripts).
-- SECURITY INVOKER : appelee par des fonctions DEFINER (proprietaire postgres)
-- et par deux declencheurs INVOKER (garder_*), donc executee aussi en tant que
-- `authenticated`. Rien a cacher : elle ne revele que le statut de l'appelant.
REVOKE ALL ON FUNCTION private.super_admin_code_recent() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.super_admin_code_recent() TO authenticated, service_role;

-- public.assert_inventory_edit : 1 garde(s) remplacee(s), le reste du corps est celui stocke en production.
CREATE OR REPLACE FUNCTION public.assert_inventory_edit(p_tenant_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.role() = 'service_role' THEN
    RETURN;
  END IF;
  IF private.super_admin_code_recent() THEN
    RETURN;
  END IF;
  IF public.has_tenant_write_permission(p_tenant_id, 'inventory.edit') THEN
    RETURN;
  END IF;
  RAISE EXCEPTION 'access denied: inventory.edit required on tenant %', p_tenant_id
    USING ERRCODE = '42501';
END;
$function$;

-- public.cancel_comp : 1 garde(s) remplacee(s), le reste du corps est celui stocke en production.
CREATE OR REPLACE FUNCTION public.cancel_comp(p_order_id uuid, p_tenant_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_email text;
  v_postes text;
  v_o record;
  v_session uuid;
  v_motif text := btrim(coalesce(p_reason, ''));
BEGIN
  IF auth.role() = 'service_role' OR (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Annulation de l''offert reservee a un membre connecte' USING ERRCODE = '42501';
  END IF;

  -- Super administrateur : jeton aal2 ET code TOTP de moins de 15 minutes.
  -- Membre : poste proprietaire ou gerant ET l'autorite argent resolue par la
  -- meme fonction que la RLS (double authentification et retraits personnels
  -- compris).
  IF private.super_admin_code_recent() THEN
    v_email := nullif((SELECT auth.jwt()) ->> 'email', '');
    v_postes := 'super_admin';
  ELSE
    SELECT a.email, array_to_string(a.postes, '+')
      INTO v_email, v_postes
      FROM public.admin_users a
     WHERE a.user_id = (SELECT auth.uid())
       AND a.tenant_id = p_tenant_id
       AND a.is_active IS TRUE
       AND a.deleted_at IS NULL
       AND a.postes && ARRAY['owner', 'manager']::text[]
     LIMIT 1;
    IF NOT FOUND OR NOT public.has_tenant_money_permission(p_tenant_id) THEN
      RAISE EXCEPTION 'Seuls le proprietaire et le gerant peuvent annuler un offert'
        USING ERRCODE = '42501';
    END IF;
    v_email := coalesce(nullif((SELECT auth.jwt()) ->> 'email', ''), v_email);
  END IF;

  IF length(v_motif) < 3 OR length(v_motif) > 500 THEN
    RAISE EXCEPTION 'Motif d''annulation requis (3 a 500 caracteres)' USING ERRCODE = '22023';
  END IF;

  SELECT o.payment_status, o.comp_reason, o.comped_by, o.comped_at, o.comp_amount,
         o.session_id, o.table_number, o.service_type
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

  -- La commande redevient due : sa table doit l'etre aussi. Si la session a ete
  -- fermee apres l'offert, on rattache la commande a la session ouverte de la
  -- table, ou on en ouvre une (meme verrou que create_order_with_items).
  v_session := v_o.session_id;
  IF v_o.table_number IS NOT NULL AND coalesce(v_o.service_type, 'dine_in') = 'dine_in'
     AND NOT EXISTS (SELECT 1 FROM public.table_sessions s
                      WHERE s.id = v_o.session_id AND s.status = 'open') THEN
    PERFORM pg_advisory_xact_lock(hashtext('table_session:' || p_tenant_id::text || ':' || v_o.table_number));
    SELECT s.id INTO v_session
      FROM public.table_sessions s
     WHERE s.tenant_id = p_tenant_id AND s.table_number = v_o.table_number AND s.status = 'open'
     LIMIT 1;
    IF v_session IS NULL THEN
      INSERT INTO public.table_sessions (tenant_id, table_number)
      VALUES (p_tenant_id, v_o.table_number)
      RETURNING id INTO v_session;
    END IF;
  END IF;

  UPDATE public.orders o
     SET payment_status = 'pending',
         is_comp = false,
         comp_reason = NULL,
         comped_by = NULL,
         comped_at = NULL,
         comp_amount = NULL,
         session_id = v_session
   WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id;

  -- Le declencheur d'auteur du journal ne joue pas en DEFINER (il lit
  -- current_user) : l'auteur est ecrit ici, depuis la session.
  INSERT INTO public.audit_log (tenant_id, user_id, user_email, user_role, action,
                                entity_type, entity_id, old_data, metadata)
  VALUES (p_tenant_id, (SELECT auth.uid()), v_email, v_postes,
          'update', 'order', p_order_id,
          jsonb_build_object('payment_status', 'comp', 'comp_reason', v_o.comp_reason,
                             'comped_by', v_o.comped_by, 'comped_at', v_o.comped_at,
                             'comp_amount', v_o.comp_amount),
          jsonb_build_object('comp_cancelled', true, 'reason', v_motif,
                             'session_id', v_session));

  RETURN jsonb_build_object('cancelled', true, 'payment_status', 'pending');
END;
$function$;

-- public.claim_coupon_usage : 1 garde(s) remplacee(s), le reste du corps est celui stocke en production.
CREATE OR REPLACE FUNCTION public.claim_coupon_usage(p_coupon_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_rows INT;
BEGIN
  IF NOT (
    auth.role() = 'service_role'
    OR private.super_admin_code_recent()
    OR EXISTS (
      SELECT 1 FROM coupons c
      WHERE c.id = p_coupon_id
        AND c.tenant_id = ANY (public.get_my_tenant_ids_array())
        AND public.has_tenant_write_permission(c.tenant_id, 'orders.pay')
    )
  ) THEN
    RAISE EXCEPTION 'access denied: coupon does not belong to caller tenant'
      USING ERRCODE = '42501';
  END IF;

  UPDATE coupons
  SET current_uses = current_uses + 1, updated_at = NOW()
  WHERE id = p_coupon_id
    AND is_active = true
    AND (max_uses IS NULL OR current_uses < max_uses)
    AND (valid_until IS NULL OR valid_until > NOW());

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows > 0;
END;
$function$;

-- public.unclaim_coupon_usage : 1 garde(s) remplacee(s), le reste du corps est celui stocke en production.
CREATE OR REPLACE FUNCTION public.unclaim_coupon_usage(p_coupon_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT (
    auth.role() = 'service_role'
    OR private.super_admin_code_recent()
    OR EXISTS (
      SELECT 1 FROM coupons c
      WHERE c.id = p_coupon_id
        AND c.tenant_id = ANY (public.get_my_tenant_ids_array())
        AND public.has_tenant_write_permission(c.tenant_id, 'orders.pay')
    )
  ) THEN
    RAISE EXCEPTION 'access denied: coupon does not belong to caller tenant'
      USING ERRCODE = '42501';
  END IF;
  UPDATE coupons
  SET current_uses = GREATEST(current_uses - 1, 0), updated_at = NOW()
  WHERE id = p_coupon_id;
END;
$function$;

-- public.garder_journee_de_service : 1 garde(s) remplacee(s), le reste du corps est celui stocke en production.
CREATE OR REPLACE FUNCTION public.garder_journee_de_service()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF current_user = 'authenticated'
     AND (NEW.timezone, NEW.service_day_start_hour)
         IS DISTINCT FROM (OLD.timezone, OLD.service_day_start_hour)
     AND NOT (private.super_admin_code_recent()
              OR public.has_tenant_write_permission(NEW.id, 'reports.money')) THEN
    RAISE EXCEPTION 'Changing the service day (timezone or start hour) requires the reports.money permission'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;

-- public.garder_serveur_de_commande : 1 garde(s) remplacee(s), le reste du corps est celui stocke en production.
CREATE OR REPLACE FUNCTION public.garder_serveur_de_commande()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF current_user = 'authenticated'
     AND NEW.server_id IS DISTINCT FROM OLD.server_id
     AND NOT (private.super_admin_code_recent()
              OR public.has_tenant_write_permission(NEW.tenant_id, 'reports.money'))
     AND NOT (OLD.server_id IS NULL
              AND OLD.status <> 'cancelled'
              AND (OLD.payment_status IS NULL OR OLD.payment_status IN ('pending', 'partial'))
              AND private.est_ma_ligne_membre(NEW.server_id, NEW.tenant_id)) THEN
    RAISE EXCEPTION 'Only an open, unassigned order can be claimed, and only for oneself'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;

-- public.increment_login_count : 1 garde(s) remplacee(s), le reste du corps est celui stocke en production.
CREATE OR REPLACE FUNCTION public.increment_login_count(admin_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT (
    auth.role() = 'service_role'
    OR private.super_admin_code_recent()
    OR EXISTS (
      SELECT 1 FROM admin_users
      WHERE id = admin_user_id AND user_id = auth.uid()
    )
  ) THEN
    RAISE EXCEPTION 'access denied: cannot update login count for another admin'
      USING ERRCODE = '42501';
  END IF;
  UPDATE admin_users
  SET last_login_at = NOW(),
      login_count = COALESCE(login_count, 0) + 1
  WHERE id = admin_user_id;
END;
$function$;

-- public.marquer_qr_reimprimes : 1 garde(s) remplacee(s), le reste du corps est celui stocke en production.
CREATE OR REPLACE FUNCTION public.marquer_qr_reimprimes(p_tenant_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_changed integer;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Connexion requise' USING ERRCODE = '42501';
  END IF;
  IF NOT private.super_admin_code_recent() THEN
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

-- public.reassign_order_table : 1 garde(s) remplacee(s), le reste du corps est celui stocke en production.
CREATE OR REPLACE FUNCTION public.reassign_order_table(p_order_id uuid, p_tenant_id uuid, p_new_table_number text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_old_table_number text;
  v_old_session_id uuid;
  v_service_type text;
  v_status text;
  v_new_session_id uuid;
  v_pending_count integer;
BEGIN
  -- Tenant-isolation guard: a member cannot reassign another tenant's order.
  PERFORM public.assert_tenant_member(p_tenant_id);

  -- A15: meme droit que l'action serveur (`orders.take` : deplacer une
  -- commande est un geste de salle). Sans ce controle, un membre sans ce droit
  -- deplacait une commande par l'API directe.
  IF coalesce(auth.role(), '') <> 'service_role'
     AND NOT private.super_admin_code_recent()
     AND NOT public.has_tenant_write_permission(p_tenant_id, 'orders.take') THEN
    RAISE EXCEPTION 'access denied: reassigning an order requires orders.take'
      USING ERRCODE = '42501';
  END IF;

  -- Load the order, scoped to the tenant.
  SELECT table_number, session_id, service_type, status
    INTO v_old_table_number, v_old_session_id, v_service_type, v_status
    FROM orders
    WHERE id = p_order_id AND tenant_id = p_tenant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'no_data_found';
  END IF;

  -- Only dine-in orders live on a table / session.
  IF v_service_type IS DISTINCT FROM 'dine_in' THEN
    RAISE EXCEPTION 'Only dine-in orders can be reassigned' USING ERRCODE = 'check_violation';
  END IF;

  -- A cancelled order is terminal; moving it would resurrect it onto a table.
  IF v_status = 'cancelled' THEN
    RAISE EXCEPTION 'Cannot reassign a cancelled order' USING ERRCODE = 'check_violation';
  END IF;

  -- Destination table must be a real, non-empty label.
  IF p_new_table_number IS NULL OR btrim(p_new_table_number) = '' THEN
    RAISE EXCEPTION 'Destination table number is required' USING ERRCODE = 'check_violation';
  END IF;

  -- B133: la destination doit etre une table de CE restaurant (meme valeur
  -- que l'ecran envoie: `table_number`). Sans ce controle, une commande
  -- partait vers une etiquette inexistante et ouvrait une session fantome.
  IF NOT EXISTS (
    SELECT 1 FROM tables t
     WHERE t.tenant_id = p_tenant_id
       AND t.table_number = p_new_table_number
  ) THEN
    RAISE EXCEPTION 'Destination table not found' USING ERRCODE = 'no_data_found';
  END IF;

  -- No-op: already on the destination table.
  IF v_old_table_number IS NOT DISTINCT FROM p_new_table_number THEN
    RETURN;
  END IF;

  -- Lock both table sessions in a deterministic (sorted) order so two concurrent
  -- reassigns touching the same pair of tables cannot deadlock. If the order has no
  -- old table, only the destination needs locking.
  IF v_old_table_number IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('table_session:' || p_tenant_id::text || ':' || p_new_table_number));
  ELSIF v_old_table_number < p_new_table_number THEN
    PERFORM pg_advisory_xact_lock(hashtext('table_session:' || p_tenant_id::text || ':' || v_old_table_number));
    PERFORM pg_advisory_xact_lock(hashtext('table_session:' || p_tenant_id::text || ':' || p_new_table_number));
  ELSE
    PERFORM pg_advisory_xact_lock(hashtext('table_session:' || p_tenant_id::text || ':' || p_new_table_number));
    PERFORM pg_advisory_xact_lock(hashtext('table_session:' || p_tenant_id::text || ':' || v_old_table_number));
  END IF;

  -- A reassign always targets a FREE table (the UI only offers free tables). Under
  -- the advisory lock, re-check the destination is still free: if it gained an open
  -- session between the picker load and now (a concurrent order / QR scan), reject
  -- instead of silently merging the moved order onto that other party's check.
  IF EXISTS (
    SELECT 1 FROM table_sessions
    WHERE tenant_id = p_tenant_id
      AND table_number = p_new_table_number
      AND status = 'open'
  ) THEN
    RAISE EXCEPTION 'Destination table is now occupied' USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO table_sessions (tenant_id, table_number)
  VALUES (p_tenant_id, p_new_table_number)
  RETURNING id INTO v_new_session_id;

  -- Move the order onto the destination table + session.
  UPDATE orders
    SET table_number = p_new_table_number,
        session_id = v_new_session_id
    WHERE id = p_order_id AND tenant_id = p_tenant_id;

  -- Close the OLD session if nothing unsettled remains on it. A14: meme regle
  -- que close_table_session_if_settled (20261115200000, p_require_served = true,
  -- delai de 2 h): une commande impayee OU partiellement payee, ou pas encore
  -- servie, garde la table occupee. L'ancienne regle ne comptait que 'pending':
  -- un acompte laissait la table liberee avec une addition ouverte. The order we
  -- just moved no longer references the old session, so it is excluded.
  IF v_old_session_id IS NOT NULL AND v_old_session_id IS DISTINCT FROM v_new_session_id THEN
    SELECT count(*) INTO v_pending_count
      FROM orders
      WHERE tenant_id = p_tenant_id
        AND session_id = v_old_session_id
        AND status <> 'cancelled'
        AND (
          coalesce(payment_status, 'pending') IN ('pending', 'partial')
          OR (
            status NOT IN ('delivered', 'served')
            AND created_at > now() - interval '2 hours'
          )
        );

    IF v_pending_count = 0 THEN
      UPDATE table_sessions
        SET status = 'closed', closed_at = now()
        WHERE id = v_old_session_id AND status = 'open';
    END IF;
  END IF;
END;
$function$;

-- public.record_refund : 1 garde(s) remplacee(s), le reste du corps est celui stocke en production.
CREATE OR REPLACE FUNCTION public.record_refund(p_order_id uuid, p_tenant_id uuid, p_amount numeric, p_method text, p_created_by uuid DEFAULT NULL::uuid, p_client_request_id uuid DEFAULT NULL::uuid, p_autorisation uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_total      numeric;
  v_tip        numeric;
  v_net        numeric;
  v_payment_id uuid;
  v_actor      uuid;
  v_entier     boolean;
BEGIN
  PERFORM public.assert_tenant_member(p_tenant_id);

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Le montant doit etre superieur a zero'
      USING ERRCODE = 'check_violation';
  END IF;

  IF auth.role() = 'service_role' OR private.super_admin_code_recent() THEN
    v_actor := p_created_by;
    v_entier := true;
  ELSE
    SELECT a.id INTO v_actor
    FROM public.admin_users AS a
    WHERE a.user_id = (SELECT auth.uid())
      AND a.tenant_id = p_tenant_id
      AND a.is_active IS TRUE
      AND a.deleted_at IS NULL;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'access denied: no active membership for tenant %', p_tenant_id
        USING ERRCODE = '42501';
    END IF;
    v_entier := public.has_tenant_write_permission(p_tenant_id, 'orders.refund');
  END IF;

  -- Idempotence D'ABORD. Pour le niveau borne, seul un rejeu de SON propre
  -- remboursement de CETTE commande est rendu (aucune autre ligne n'est
  -- revelee) ; sinon on continue, et la consommation juge l'autorisation.
  IF p_client_request_id IS NOT NULL THEN
    SELECT p.id INTO v_payment_id
    FROM public.payments AS p
    WHERE p.tenant_id = p_tenant_id
      AND p.client_request_id = p_client_request_id
      AND (v_entier
           OR (p.order_id = p_order_id AND p.status = 'refunded' AND p.created_by = v_actor));
    IF FOUND THEN
      RETURN v_payment_id;
    END IF;
  END IF;

  IF NOT v_entier THEN
    IF p_autorisation IS NULL
       OR private.consommer_autorisation(p_autorisation, 'refund', p_tenant_id, p_order_id,
                                         NULL, ceil(p_amount)::bigint) IS NULL THEN
      RAISE EXCEPTION 'access denied: refund requires the refund permission or a manager validation'
        USING ERRCODE = '42501', HINT = 'remboursement_exige_validation';
    END IF;
  END IF;

  SELECT o.total, COALESCE(o.tip_amount, 0)
    INTO v_total, v_tip
  FROM public.orders AS o
  WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Commande introuvable' USING ERRCODE = 'no_data_found';
  END IF;

  SELECT COALESCE(SUM(CASE WHEN p.status = 'refunded' THEN -p.amount ELSE p.amount END), 0)
    INTO v_net
  FROM public.payments AS p
  WHERE p.order_id = p_order_id AND p.tenant_id = p_tenant_id;

  IF p_amount > v_net THEN
    RAISE EXCEPTION 'Le montant du remboursement depasse le montant encaisse'
      USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.payments (tenant_id, order_id, amount, method, status, created_by, client_request_id)
  VALUES (p_tenant_id, p_order_id, p_amount, p_method, 'refunded', v_actor, p_client_request_id)
  RETURNING id INTO v_payment_id;

  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    UPDATE public.orders AS o SET caisse_at = now()
     WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id;
  END IF;
  PERFORM private.recalculer_reglement(p_order_id, p_tenant_id);

  RETURN v_payment_id;
END;
$function$;

-- public.record_tender : 2 garde(s) remplacee(s), le reste du corps est celui stocke en production.
CREATE OR REPLACE FUNCTION public.record_tender(p_order_id uuid, p_tenant_id uuid, p_amount bigint DEFAULT NULL::bigint, p_method text DEFAULT NULL::text, p_client_request_id uuid DEFAULT NULL::uuid, p_created_by uuid DEFAULT NULL::uuid, p_require_pending boolean DEFAULT false, p_tip_ajout bigint DEFAULT 0, p_reference text DEFAULT NULL::text, p_cash_tendered bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_service boolean := auth.role() = 'service_role';
  v_auteur uuid;
  v_o record;
  v_net bigint;
  v_reste bigint;
  v_montant bigint;
  v_payment_id uuid;
  v_cle_commande uuid;
  v_etat jsonb;
  v_reference text;
  v_remis bigint;
BEGIN
  PERFORM public.assert_tenant_member(p_tenant_id);

  IF v_service OR private.super_admin_code_recent() THEN
    IF p_created_by IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.admin_users a
       WHERE a.id = p_created_by AND a.tenant_id = p_tenant_id
         AND a.is_active IS TRUE AND a.deleted_at IS NULL
    ) THEN
      RAISE EXCEPTION 'Auteur inconnu pour ce restaurant' USING ERRCODE = '22023';
    END IF;
    -- Cle de service (route de caisse) : l'auteur est OBLIGATOIRE et doit
    -- pouvoir encaisser. La route le nomme toujours ; sans cette regle, un
    -- appel de service sans auteur, ou au nom d'un membre sans `orders.pay`,
    -- inscrivait un paiement que personne n'avait le droit de prendre.
    IF v_service AND (p_created_by IS NULL
                      OR private.niveau_droit_membre(p_created_by, 'orders.pay') IS NULL) THEN
      RAISE EXCEPTION 'Encaissement sans auteur autorise' USING ERRCODE = '42501';
    END IF;
    IF p_created_by IS NOT NULL
       AND private.niveau_droit_membre(p_created_by, 'orders.pay') = 'limited'
       AND NOT coalesce(p_method = ANY (private.moyens_compte_marchand()), false) THEN
      RAISE EXCEPTION 'Ce poste n''encaisse que le mobile money'
        USING ERRCODE = '42501', HINT = 'moyen_non_autorise';
    END IF;
    v_auteur := p_created_by;
  ELSE
    SELECT a.id INTO v_auteur
      FROM public.admin_users a
     WHERE a.user_id = (SELECT auth.uid())
       AND a.tenant_id = p_tenant_id
       AND a.is_active IS TRUE
       AND a.deleted_at IS NULL
     LIMIT 1;
    IF v_auteur IS NULL THEN
      RAISE EXCEPTION 'Encaissement non autorise' USING ERRCODE = '42501';
    END IF;
    IF NOT private.peut_encaisser(p_tenant_id, p_method) THEN
      IF public.tenant_permission_level(p_tenant_id, 'orders.pay') = 'limited' THEN
        RAISE EXCEPTION 'Ce poste n''encaisse que le mobile money'
          USING ERRCODE = '42501', HINT = 'moyen_non_autorise';
      END IF;
      RAISE EXCEPTION 'Encaissement non autorise' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_method IS NULL
     OR p_method NOT IN ('cash', 'card', 'wave', 'orange_money', 'moov_money', 'mtn_momo', 'free_money') THEN
    RAISE EXCEPTION 'Moyen de paiement inconnu' USING ERRCODE = '22023', HINT = 'payments_moyen_inconnu';
  END IF;
  -- Reference de la transaction : ignoree pour les especes (rien a rapprocher)
  -- et la carte (decision du 2026-12-12 : le service carte sera connecte, pas
  -- de saisie a la main), obligatoire pour le mobile money, au format de
  -- payments_reference_format.
  IF p_method IN ('cash', 'card') THEN
    v_reference := NULL;
  ELSE
    v_reference := nullif(btrim(coalesce(p_reference, '')), '');
    IF v_reference IS NULL THEN
      RAISE EXCEPTION 'Numero de reference de la transaction requis'
        USING ERRCODE = '22023', HINT = 'reference_manquante';
    END IF;
    IF v_reference !~ '^[A-Za-z0-9._/-]{4,64}$' THEN
      RAISE EXCEPTION 'Numero de reference invalide'
        USING ERRCODE = '22023', HINT = 'reference_invalide';
    END IF;
  END IF;
  IF p_amount IS NOT NULL AND p_amount <= 0 THEN
    RAISE EXCEPTION 'Le montant doit etre superieur a zero' USING ERRCODE = '22023';
  END IF;
  IF coalesce(p_tip_ajout, 0) < 0 THEN
    RAISE EXCEPTION 'Pourboire negatif' USING ERRCODE = '22023';
  END IF;

  SELECT o.status, o.payment_status, o.total, o.tip_amount, o.display_currency
    INTO v_o
    FROM public.orders o
   WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Commande introuvable' USING ERRCODE = 'P0002';
  END IF;

  IF p_client_request_id IS NOT NULL THEN
    SELECT p.id, p.order_id INTO v_payment_id, v_cle_commande
      FROM public.payments p
     WHERE p.tenant_id = p_tenant_id AND p.client_request_id = p_client_request_id;
    IF FOUND THEN
      IF v_cle_commande IS DISTINCT FROM p_order_id THEN
        RAISE EXCEPTION 'Cle d''encaissement deja utilisee pour une autre commande'
          USING ERRCODE = '23505', HINT = 'cle_autre_commande';
      END IF;
      IF NOT v_service THEN
        RETURN jsonb_build_object('inserted', false, 'payment_id', v_payment_id);
      END IF;
      RETURN private.recalculer_reglement(p_order_id, p_tenant_id)
             || jsonb_build_object('inserted', false, 'payment_id', v_payment_id);
    END IF;
  END IF;

  IF v_o.status = 'cancelled' THEN
    RAISE EXCEPTION 'Impossible d''encaisser une commande annulee'
      USING ERRCODE = '22023', HINT = 'commande_annulee';
  END IF;
  IF v_o.payment_status = 'comp' THEN
    RAISE EXCEPTION 'Impossible d''encaisser une commande offerte'
      USING ERRCODE = '22023', HINT = 'commande_offerte';
  END IF;
  IF (coalesce(p_require_pending, false) OR coalesce(p_tip_ajout, 0) > 0)
     AND v_o.payment_status IS DISTINCT FROM 'pending' THEN
    IF NOT v_service THEN
      RETURN jsonb_build_object('inserted', false, 'payment_id', NULL);
    END IF;
    RETURN private.recalculer_reglement(p_order_id, p_tenant_id)
           || jsonb_build_object('inserted', false, 'payment_id', NULL);
  END IF;

  IF coalesce(p_tip_ajout, 0) > 0 THEN
    IF coalesce(v_o.tip_amount, 0) + p_tip_ajout >
         (CASE WHEN v_o.display_currency IN ('EUR', 'USD') THEN 100000000 ELSE 1000000 END) THEN
      RAISE EXCEPTION 'Pourboire trop eleve' USING ERRCODE = '22023';
    END IF;
    UPDATE public.orders o
       SET tip_amount = coalesce(o.tip_amount, 0) + p_tip_ajout
     WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id;
    v_o.tip_amount := coalesce(v_o.tip_amount, 0) + p_tip_ajout;
  END IF;

  SELECT coalesce(sum(CASE WHEN p.status = 'refunded' THEN -p.amount ELSE p.amount END), 0)
    INTO v_net
    FROM public.payments p
   WHERE p.order_id = p_order_id AND p.tenant_id = p_tenant_id;
  v_reste := coalesce(v_o.total, 0) + coalesce(v_o.tip_amount, 0) - v_net;
  -- Note soldee : aucun reste, meme apres un remboursement partiel (constat
  -- M5) ; l'argent rendu au client n'est jamais reclame a nouveau.
  IF v_o.payment_status = 'paid'
     AND EXISTS (SELECT 1 FROM public.payments pr WHERE pr.order_id = p_order_id AND pr.tenant_id = p_tenant_id AND pr.status = 'refunded') THEN
    v_reste := 0;
  END IF;
  v_montant := coalesce(p_amount, v_reste);

  IF p_amount IS NULL AND v_montant = 0 AND v_net = 0 AND v_o.payment_status = 'pending' THEN
    IF NOT (v_service OR private.super_admin_code_recent() OR public.has_tenant_money_permission(p_tenant_id)) THEN
      RAISE EXCEPTION 'Solder une commande a 0 exige l''autorite sur l''argent' USING ERRCODE = '42501';
    END IF;
  ELSIF p_amount IS NULL AND v_montant <= 0 THEN
    IF NOT v_service THEN
      RETURN jsonb_build_object('inserted', false, 'payment_id', NULL);
    END IF;
    RETURN private.recalculer_reglement(p_order_id, p_tenant_id)
           || jsonb_build_object('inserted', false, 'payment_id', NULL);
  END IF;
  IF v_montant > v_reste THEN
    RAISE EXCEPTION 'Montant superieur au solde du'
      USING ERRCODE = '22023', HINT = 'payments_bound_balance';
  END IF;

  -- Somme remise par le client (especes seulement). Information de recu :
  -- elle ne bloque JAMAIS un encaissement. Hors especes, absente, nulle ou
  -- inferieure au montant reellement encaisse (prix corrige par le serveur,
  -- rejeu tardif) ou au-dessus du plafond (1 000 000 000, comme la contrainte),
  -- elle est ignoree (NULL), jamais une erreur.
  v_remis := CASE WHEN p_method = 'cash' AND p_cash_tendered > 0 AND p_cash_tendered >= v_montant
                       AND p_cash_tendered <= 1000000000
                  THEN p_cash_tendered END;

  -- Doublon de reference : refuse par le declencheur trg_payments_reference_unique
  -- a l'insertion ci-dessous, sous verrou consultatif (section 1). Chaque caisse
  -- ne verrouille que SA commande, puis le verrou de la reference : aucun cycle.
  -- Le rejeu par `client_request_id` est traite plus haut et n'insere rien.
  INSERT INTO public.payments (tenant_id, order_id, amount, method, status, created_by,
                               client_request_id, reference, cash_tendered)
  VALUES (p_tenant_id, p_order_id, v_montant, p_method, 'completed', v_auteur,
          p_client_request_id, v_reference, v_remis)
  RETURNING id INTO v_payment_id;

  IF NOT v_service THEN
    UPDATE public.orders o SET caisse_at = now()
     WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id;
  END IF;

  v_etat := private.recalculer_reglement(p_order_id, p_tenant_id);
  IF NOT v_service THEN
    RETURN jsonb_build_object('inserted', true, 'payment_id', v_payment_id);
  END IF;
  RETURN v_etat || jsonb_build_object('inserted', true, 'payment_id', v_payment_id);
END;
$function$;

-- public.validate_qr_order : 1 garde(s) remplacee(s), le reste du corps est celui stocke en production.
CREATE OR REPLACE FUNCTION public.validate_qr_order(p_order_id uuid, p_tenant_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NOT (private.super_admin_code_recent()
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

-- ============================================================================
-- Politiques RLS d'ECRITURE de plateforme (decision du proprietaire du
-- 2026-12-14) : meme fenetre de 15 minutes. Noms, commandes, roles, mode
-- (PERMISSIVE / RESTRICTIVE) inchanges : ALTER POLICY ne touche que les
-- expressions. Expressions reprises de pg_policies en production, seul
-- is_super_admin() devient (SELECT private.super_admin_code_recent()).
--
-- Consequence a connaitre : "Block super_admin escalation by non-super-admins"
-- est une politique ALL, donc son USING joue aussi en LECTURE. Un super
-- administrateur hors fenetre ne voit plus les lignes des AUTRES super
-- administrateurs (la sienne reste visible) tant qu'il n'a pas ressaisi son
-- code, comme la console TypeScript une fois la PR L2-M1 en ligne.
-- anon n'a aucun droit sur admin_users : la politique n'est jamais evaluee
-- pour lui, d'ou l'absence de GRANT a anon sur la fonction.
-- ============================================================================

ALTER POLICY "Block super_admin escalation by non-super-admins" ON public.admin_users
  USING ((COALESCE(is_super_admin, false) = false)
         OR (SELECT private.super_admin_code_recent())
         OR (user_id = (SELECT auth.uid())))
  WITH CHECK ((COALESCE(is_super_admin, false) = false)
              OR (SELECT private.super_admin_code_recent()));

ALTER POLICY "Platform-removed admin rows are frozen for tenants" ON public.admin_users
  USING ((deleted_at IS NULL) OR (SELECT private.super_admin_code_recent()))
  WITH CHECK ((deleted_at IS NULL) OR (SELECT private.super_admin_code_recent()));

ALTER POLICY "Super admin: suppression des retours beta" ON public.beta_feedback
  USING ((SELECT private.super_admin_code_recent()));

ALTER POLICY "Super admin: traitement des retours beta" ON public.beta_feedback
  USING ((SELECT private.super_admin_code_recent()))
  WITH CHECK ((SELECT private.super_admin_code_recent()));

ALTER POLICY "Super admin: ajout des reglages plateforme" ON public.platform_settings
  WITH CHECK ((SELECT private.super_admin_code_recent()));

ALTER POLICY "Super admin: modification des reglages plateforme" ON public.platform_settings
  USING ((SELECT private.super_admin_code_recent()))
  WITH CHECK ((SELECT private.super_admin_code_recent()));

ALTER POLICY "Super admin: suppression des reglages plateforme" ON public.platform_settings
  USING ((SELECT private.super_admin_code_recent()));
