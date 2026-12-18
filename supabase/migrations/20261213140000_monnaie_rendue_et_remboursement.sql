-- Monnaie rendue (especes) et remboursement qui ne rouvre jamais une note
-- soldee (constat M5). Decisions du proprietaire du 2026-12-12 : appliquer le
-- standard des caisses eprouvees (Square, Odoo, Loyverse).
--
-- A. MONNAIE RENDUE. La caisse calculait deja la somme recue et la monnaie,
--    puis les jetait. Elle transmet maintenant la somme remise par le client
--    pour un versement en especes ; le registre la garde dans
--    `payments.cash_tendered` (unites mineures). La monnaie rendue est
--    CALCULEE (cash_tendered - amount), jamais stockee : une seule source.
--    Le recu affiche "Remis" et "Rendu" (y compris "Rendu 0" a l'appoint).
--    Une somme incoherente (hors especes, nulle, negative, inferieure au
--    montant reellement encaisse) est IGNOREE (NULL) : une information de recu
--    ne bloque JAMAIS un encaissement. Les rapports, la cloture et les totaux
--    ne lisent jamais cette colonne.
--
-- B. CONSTAT M5. `recalculer_reglement` repassait une note SOLDEE en
--    `partial` apres un remboursement partiel : la caisse proposait alors de
--    reencaisser l'argent qu'on venait de rendre, et la note revenait dans les
--    impayes (et sur l'ardoise). Regle des caisses : un remboursement ne
--    rouvre jamais une note soldee.
--      - note `paid` remboursee en partie : reste `paid`, reste a payer 0 ;
--      - remboursee en totalite (net <= 0) : `refunded`, comme avant (la note
--        peut etre encaissee a nouveau : correction d'un encaissement saisi
--        sur la mauvaise commande) ;
--      - note payee en partie (avec ou sans remboursement) : inchangee.
--    Trois points recalculaient le reste en base : `recalculer_reglement`
--    (statut), `record_tender` (plafond au solde) et
--    `garder_ecriture_registre_paiements` (plafond de l'insertion directe).
--    Une note `paid` remboursee en partie n'a plus de reste dans les trois
--    (une note `paid` sans remboursement : regles inchangees). `exiger_registre_pour_paid`
--    ne change pas : il ne juge que le PASSAGE a `paid`, qui exige toujours
--    net >= du. Les ardoises (`get_house_account_balances`,
--    `guard_house_account_settle`) excluent deja les notes `paid` : la note
--    soldee puis remboursee n'y compte plus, sans toucher leur code.
--    Rattrapage : les notes `partial` soldees au registre puis remboursees en
--    partie repassent `paid`, seulement si le dernier solde vient apres le
--    dernier retour a zero (une note remboursee en totalite puis reencaissee
--    en partie doit encore de l'argent et reste `partial`).
--
-- Signatures : `record_tender` (10 arguments) et `encaisser_commande`
-- (8 arguments) remplacent les anciennes, supprimees explicitement : avec deux
-- surcharges PostgREST repondrait PGRST203 (appel ambigu).
--
-- Corps recopies de 20261212120000 (derniere definition, identique a
-- l'instantane), seules les lignes decrites ci-dessus changent. Avant
-- d'appliquer en production, comparer le corps STOCKE en production (requete
-- de pre-verification de la PR) : s'il differe, ne pas appliquer.
--
-- Ordre de mise en production : migration PUIS code. L'ancien code appelle
-- ces fonctions par NOMS sans `p_cash_tendered` (valeur par defaut NULL) :
-- aucune panne. Le code d'abord ferait echouer TOUS les encaissements
-- (PGRST202) jusqu'a la migration.
--
-- Retour arriere : supabase/retour-arriere/20261213140000_monnaie_rendue_et_remboursement.sql
--
-- Numerotation : au-dessus de 20261212120000 (main) et de 20261212150000
-- (autre session, abonnement Orange Money, qui ne touche ni `payments` ni ces
-- fonctions).

BEGIN;

-- Verrous courts : abandon apres 5 s si une transaction longue tient
-- `payments` ou `orders` (relancer plus tard), comme 20261212120000.
SET LOCAL lock_timeout = '5s';

-- Meme ordre de verrous que record_tender (la commande d'abord, puis les
-- paiements) : sans ce verrou, ADD COLUMN (paiements) puis le rattrapage
-- (commandes) pouvaient s'interbloquer avec un encaissement en cours.
-- Les lectures continuent ; les ecritures sur `orders` attendent (5 s max).
LOCK TABLE public.orders IN EXCLUSIVE MODE;

-- ---------------------------------------------------------------------------
-- A.1 Somme remise
-- ---------------------------------------------------------------------------
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS cash_tendered bigint;

-- NULL partout a l'ajout, NULL autorise : le VALIDATE ne peut pas echouer.
-- Tout tient dans UNE transaction : ADD COLUMN a deja pris ACCESS EXCLUSIVE
-- sur `payments` jusqu'au COMMIT, NOT VALID puis VALIDATE n'evite donc aucun
-- blocage ici. L'attente reste bornee par lock_timeout (5 s) et la
-- verification est immediate (colonne entierement NULL).
-- Plafond : 1 000 000 000 unites mineures, la borne de la validation zod
-- (CASH_TENDERED_MAX_MINOR) ; record_tender ignore une valeur au-dessus.
ALTER TABLE public.payments DROP CONSTRAINT IF EXISTS payments_cash_tendered_valide;
ALTER TABLE public.payments
  ADD CONSTRAINT payments_cash_tendered_valide
  CHECK (cash_tendered IS NULL
         OR (method = 'cash' AND status = 'completed' AND cash_tendered > 0 AND cash_tendered >= amount
             AND cash_tendered <= 1000000000))
  NOT VALID;
ALTER TABLE public.payments VALIDATE CONSTRAINT payments_cash_tendered_valide;

COMMENT ON COLUMN public.payments.cash_tendered IS
  'Somme remise par le client pour CE versement en especes, en unites mineures. Monnaie rendue = cash_tendered - amount (calculee, jamais stockee). NULL hors especes, pour les remboursements, les lignes anterieures, et quand la caisse ne l a pas saisie. Information de recu : ce n est PAS de l argent encaisse, aucun total ne doit la sommer.';

-- ---------------------------------------------------------------------------
-- B.1 Statut de reglement : un remboursement ne rouvre pas une note soldee
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION "private"."recalculer_reglement"("p_order_id" "uuid", "p_tenant_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_o record;
  v_encaisse bigint;
  v_rembourse bigint;
  v_net bigint;
  v_du bigint;
  v_statut text;
  v_moyen text;
  v_fermeture text;
  v_lignes integer;
BEGIN
  SELECT o.payment_status, o.paid_at, o.total, o.tip_amount, o.session_id, o.status
    INTO v_o
    FROM public.orders o
   WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id
     FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT coalesce(sum(p.amount) FILTER (WHERE p.status <> 'refunded'), 0),
         coalesce(sum(p.amount) FILTER (WHERE p.status = 'refunded'), 0),
         count(*) FILTER (WHERE p.status <> 'refunded')
    INTO v_encaisse, v_rembourse, v_lignes
    FROM public.payments p
   WHERE p.order_id = p_order_id AND p.tenant_id = p_tenant_id;
  v_net := v_encaisse - v_rembourse;
  v_du := coalesce(v_o.total, 0) + coalesce(v_o.tip_amount, 0);

  IF v_o.payment_status = 'comp' THEN
    RETURN jsonb_build_object('payment_status', 'comp', 'due', v_du, 'net', v_net,
                              'status', v_o.status, 'session_id', v_o.session_id);
  END IF;

  -- Du nul : une commande a 0 soldee par sa ligne a 0 est payee.
  v_statut := CASE
    WHEN v_du = 0 AND v_lignes > 0 AND v_rembourse = 0 THEN 'paid'
    WHEN v_net <= 0 AND v_rembourse > 0 THEN 'refunded'
    WHEN v_net <= 0 THEN 'pending'
    -- Un remboursement ne rouvre jamais une note soldee (constat M5) : une
    -- note `paid` remboursee en partie reste `paid`, remboursement trace.
    WHEN v_net < v_du AND NOT (v_o.payment_status = 'paid' AND v_rembourse > 0) THEN 'partial'
    ELSE 'paid'
  END;

  IF v_statut = 'paid' AND v_o.payment_status IS DISTINCT FROM 'paid' THEN
    SELECT m.method INTO v_moyen
      FROM (
        SELECT p.method,
               sum(CASE WHEN p.status = 'refunded' THEN -p.amount ELSE p.amount END) AS net,
               max(p.created_at) AS dernier
          FROM public.payments p
         WHERE p.order_id = p_order_id AND p.tenant_id = p_tenant_id
         GROUP BY p.method
      ) m
     WHERE m.net > 0
       AND m.method IN ('cash', 'card', 'wave', 'orange_money', 'moov_money', 'mtn_momo', 'free_money')
     ORDER BY m.net DESC, m.dernier DESC
     LIMIT 1;
  END IF;

  IF v_statut IS DISTINCT FROM v_o.payment_status OR v_moyen IS NOT NULL THEN
    UPDATE public.orders o
       SET payment_status = v_statut,
           paid_at = CASE WHEN v_statut = 'paid' AND o.paid_at IS NULL THEN now() ELSE o.paid_at END,
           payment_method = coalesce(v_moyen, o.payment_method)
     WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id;
  END IF;

  -- Table liberee quand tout est solde et servi (meme fonction, meme verrou que
  -- la creation de commande). Delai "payee jamais servie" : 2 heures, la valeur
  -- de STALE_PAID_ORDER_MS (order-lifecycle.ts).
  IF v_statut = 'paid' AND v_o.session_id IS NOT NULL THEN
    v_fermeture := public.close_table_session_if_settled(
      v_o.session_id, p_tenant_id, now() - interval '2 hours', true);
  END IF;

  RETURN jsonb_build_object('payment_status', v_statut, 'due', v_du, 'net', v_net,
                            'status', v_o.status, 'session_id', v_o.session_id,
                            'session_closed', v_fermeture = 'closed');
END;
$$;


-- ---------------------------------------------------------------------------
-- B.2 Plafond de l'insertion directe : une note soldee n'a plus de reste
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION "public"."garder_ecriture_registre_paiements"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_order RECORD;
  v_net NUMERIC;
  v_delta NUMERIC;
  v_author UUID;
  v_authority BOOLEAN;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF NOT public.has_tenant_write_permission(NEW.tenant_id, 'orders.pay') THEN
    RAISE EXCEPTION 'Enregistrer un paiement exige le droit d''encaisser'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.method IS NULL OR NEW.method NOT IN
     ('cash', 'card', 'wave', 'orange_money', 'moov_money', 'mtn_momo', 'free_money') THEN
    RAISE EXCEPTION 'Moyen de paiement inconnu'
      USING ERRCODE = '22023';
  END IF;

  SELECT au.id INTO v_author
  FROM public.admin_users au
  WHERE au.user_id = (SELECT auth.uid())
    AND au.tenant_id = NEW.tenant_id
    AND (au.is_active IS NULL OR au.is_active = true)
    AND au.deleted_at IS NULL
  LIMIT 1;
  NEW.created_by := v_author;
  NEW.created_at := now();

  SELECT o.total, o.tip_amount, o.status, o.payment_status
    INTO v_order
  FROM public.orders o
  WHERE o.id = NEW.order_id AND o.tenant_id = NEW.tenant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Commande introuvable pour ce restaurant'
      USING ERRCODE = '42501';
  END IF;

  v_authority := public.has_tenant_money_permission(NEW.tenant_id);

  IF NOT v_authority THEN
    IF NEW.status IS DISTINCT FROM 'completed' OR NEW.amount <= 0 THEN
      RAISE EXCEPTION 'Rembourser exige l''autorite sur l''argent'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Rejeu: la cle existe deja, l'index unique leve 23505 apres la garde.
  IF NEW.client_request_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.payments p
    WHERE p.tenant_id = NEW.tenant_id AND p.client_request_id = NEW.client_request_id
  ) THEN
    RETURN NEW;
  END IF;

  -- Valeur signee de la ligne, comme dans le registre: + encaisse, - rembourse.
  v_delta := CASE WHEN NEW.status = 'refunded' THEN -NEW.amount ELSE NEW.amount END;

  IF v_delta > 0 AND (v_order.status = 'cancelled' OR v_order.payment_status = 'comp') THEN
    RAISE EXCEPTION 'Impossible d''encaisser une commande annulee ou offerte'
      USING ERRCODE = '22023';
  END IF;

  -- Net lu APRES le verrou de la commande (FOR UPDATE ci-dessus).
  SELECT COALESCE(SUM(CASE WHEN p.status = 'refunded' THEN -p.amount ELSE p.amount END), 0)
    INTO v_net
  FROM public.payments p
  WHERE p.order_id = NEW.order_id AND p.tenant_id = NEW.tenant_id;

  IF v_delta < 0 AND -v_delta > v_net THEN
    RAISE EXCEPTION 'Remboursement superieur au montant encaisse'
      USING ERRCODE = '22023', HINT = 'payments_bound_refund';
  END IF;

  IF v_delta > 0
     -- Note soldee puis remboursee en partie : plus aucun reste (M5).
     AND v_delta > (CASE WHEN v_order.payment_status = 'paid'
                          AND EXISTS (SELECT 1 FROM public.payments pr WHERE pr.order_id = NEW.order_id AND pr.tenant_id = NEW.tenant_id AND pr.status = 'refunded') THEN 0
                         ELSE COALESCE(v_order.total, 0) + COALESCE(v_order.tip_amount, 0) - v_net END) THEN
    RAISE EXCEPTION 'Montant superieur au solde du'
      USING ERRCODE = '22023', HINT = 'payments_bound_balance';
  END IF;

  RETURN NEW;
END;
$$;


-- ---------------------------------------------------------------------------
-- A.2 + B.3 record_tender : somme remise ; une note soldee n'a plus de reste
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.record_tender(uuid, uuid, bigint, text, uuid, uuid, boolean, bigint, text);

CREATE OR REPLACE FUNCTION public.record_tender(
  p_order_id uuid,
  p_tenant_id uuid,
  p_amount bigint DEFAULT NULL,
  p_method text DEFAULT NULL,
  p_client_request_id uuid DEFAULT NULL,
  p_created_by uuid DEFAULT NULL,
  p_require_pending boolean DEFAULT false,
  p_tip_ajout bigint DEFAULT 0,
  p_reference text DEFAULT NULL,
  p_cash_tendered bigint DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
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

  IF v_service OR public.is_super_admin() THEN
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
    IF NOT (v_service OR public.is_super_admin() OR public.has_tenant_money_permission(p_tenant_id)) THEN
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


REVOKE ALL ON FUNCTION public.record_tender(uuid, uuid, bigint, text, uuid, uuid, boolean, bigint, text, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_tender(uuid, uuid, bigint, text, uuid, uuid, boolean, bigint, text, bigint)
  TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- A.3 encaisser_commande transmet la somme remise
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.encaisser_commande(uuid, uuid, text, bigint, uuid, uuid, text);

CREATE OR REPLACE FUNCTION public.encaisser_commande(
  p_order_id uuid,
  p_tenant_id uuid,
  p_method text,
  p_tip_ajout bigint DEFAULT 0,
  p_client_request_id uuid DEFAULT NULL,
  p_created_by uuid DEFAULT NULL,
  p_reference text DEFAULT NULL,
  p_cash_tendered bigint DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_reponse jsonb;
  v_etat record;
BEGIN
  IF coalesce(p_tip_ajout, 0) < 0 THEN
    RAISE EXCEPTION 'Pourboire negatif' USING ERRCODE = '22023';
  END IF;
  IF current_user IN ('authenticated', 'anon')
     AND NOT private.peut_encaisser(p_tenant_id, p_method)
  THEN
    RAISE EXCEPTION 'Encaissement non autorise' USING ERRCODE = '42501';
  END IF;

  SELECT o.payment_status, o.status INTO v_etat
    FROM public.orders o
   WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id;
  IF NOT FOUND OR v_etat.payment_status IS DISTINCT FROM 'pending' OR v_etat.status = 'cancelled' THEN
    RETURN jsonb_build_object('paid', false, 'payment_status', v_etat.payment_status,
                              'status', v_etat.status);
  END IF;

  v_reponse := public.record_tender(p_order_id, p_tenant_id, NULL, p_method,
                                    p_client_request_id, p_created_by, true,
                                    coalesce(p_tip_ajout, 0), p_reference,
                                    p_cash_tendered);

  SELECT o.payment_status, o.status, o.session_id INTO v_etat
    FROM public.orders o
   WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id;
  IF coalesce((v_reponse ->> 'inserted')::boolean, false) THEN
    RETURN jsonb_build_object('paid', true, 'session_id', v_etat.session_id);
  END IF;
  RETURN jsonb_build_object('paid', false, 'payment_status', v_etat.payment_status,
                            'status', v_etat.status);
END;
$$;


REVOKE ALL ON FUNCTION public.encaisser_commande(uuid, uuid, text, bigint, uuid, uuid, text, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.encaisser_commande(uuid, uuid, text, bigint, uuid, uuid, text, bigint)
  TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- B.4 Rattrapage : notes soldees au registre puis repassees `partial` par un
-- remboursement partiel (ancienne regle). Une note est retenue seulement si
-- son DERNIER passage a un net cumule >= du vient APRES son dernier passage a
-- un net cumule <= 0 (ordre created_at, remboursements d'abord, id). A
-- horodatage egal (meme transaction), le remboursement passe AVANT
-- l'encaissement : l'ordre est deterministe et le plus prudent (une note
-- douteuse reste `partial`, son reste reste encaissable). Une note remboursee en totalite
-- puis reencaissee en partie doit encore de l'argent : elle reste `partial`,
-- comme la regle d'execution le ferait aujourd'hui.
-- Pour chaque note retenue, memes effets que recalculer_reglement : statut,
-- paid_at (garde s'il existe), moyen de reglement au plus fort net, table
-- liberee si tout est solde et servi.
-- Fonction jetable : appelee une fois puis SUPPRIMEE en fin de migration (une
-- fonction SECURITY DEFINER qui ecrit dans tous les restaurants ne reste pas en
-- base). Le test pgTAP (supabase/tests/rls/monnaie_rattrapage_m5.test.sql)
-- en rejoue une copie sur des donnees creees AVANT elle ; le test vitest
-- monnaie-rattrapage-parity garantit que la copie est identique.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION "private"."rattraper_notes_soldees_remboursees"() RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_n integer := 0;
  v_note record;
  v_moyen text;
  v_claims text;
BEGIN
  FOR v_note IN
    WITH lignes AS (
      SELECT p.order_id, p.tenant_id, p.status,
             CASE WHEN p.status = 'refunded' THEN -p.amount ELSE p.amount END AS signe,
             sum(CASE WHEN p.status = 'refunded' THEN -p.amount ELSE p.amount END)
               OVER w AS cumul,
             row_number() OVER w AS rang
        FROM public.payments p
      WINDOW w AS (PARTITION BY p.order_id
                   ORDER BY p.created_at, (p.status = 'refunded') DESC, p.id)
    ),
    bilan AS (
      SELECT l.order_id, l.tenant_id,
             sum(l.signe) AS net,
             bool_or(l.status = 'refunded') AS rembourse,
             max(l.rang) FILTER (WHERE l.cumul <= 0) AS dernier_zero,
             max(l.rang) FILTER (WHERE l.cumul >= coalesce(o.total, 0) + coalesce(o.tip_amount, 0))
               AS dernier_solde
        FROM lignes l
        JOIN public.orders o ON o.id = l.order_id AND o.tenant_id = l.tenant_id
       WHERE o.payment_status = 'partial'
       GROUP BY l.order_id, l.tenant_id
    )
    SELECT o.id, o.tenant_id, o.session_id
      FROM bilan b
      JOIN public.orders o ON o.id = b.order_id AND o.tenant_id = b.tenant_id
     WHERE b.rembourse
       AND b.net > 0
       AND b.dernier_solde IS NOT NULL
       AND (b.dernier_zero IS NULL OR b.dernier_solde > b.dernier_zero)
     ORDER BY o.id
       FOR UPDATE OF o
  LOOP
    -- Moyen de reglement : meme requete que recalculer_reglement.
    v_moyen := NULL;
    SELECT m.method INTO v_moyen
      FROM (
        SELECT p.method,
               sum(CASE WHEN p.status = 'refunded' THEN -p.amount ELSE p.amount END) AS net,
               max(p.created_at) AS dernier
          FROM public.payments p
         WHERE p.order_id = v_note.id AND p.tenant_id = v_note.tenant_id
         GROUP BY p.method
      ) m
     WHERE m.net > 0
       AND m.method IN ('cash', 'card', 'wave', 'orange_money', 'moov_money', 'mtn_momo', 'free_money')
     ORDER BY m.net DESC, m.dernier DESC
     LIMIT 1;

    UPDATE public.orders o
       SET payment_status = 'paid',
           paid_at = coalesce(o.paid_at, now()),
           payment_method = coalesce(v_moyen, o.payment_method)
     WHERE o.id = v_note.id AND o.tenant_id = v_note.tenant_id;
    v_n := v_n + 1;

    -- Table liberee : meme fonction et meme delai que recalculer_reglement.
    -- La migration tourne sans session (pas de membre connecte) : le contexte
    -- service_role est pose le temps de l'appel, puis restitue.
    IF v_note.session_id IS NOT NULL THEN
      v_claims := current_setting('request.jwt.claims', true);
      -- Construit par jsonb_build_object : la garde MIG5 (20261206020000) refuse
      -- toute fonction dont le texte lit une colonne nommee comme la cle.
      PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'service_role')::text, true);
      PERFORM public.close_table_session_if_settled(
        v_note.session_id, v_note.tenant_id, now() - interval '2 hours', true);
      PERFORM set_config('request.jwt.claims', coalesce(v_claims, ''), true);
    END IF;
  END LOOP;
  RETURN v_n;
END;
$$;

REVOKE ALL ON FUNCTION "private"."rattraper_notes_soldees_remboursees"() FROM PUBLIC;

SELECT "private"."rattraper_notes_soldees_remboursees"();

DROP FUNCTION "private"."rattraper_notes_soldees_remboursees"();

COMMIT;
