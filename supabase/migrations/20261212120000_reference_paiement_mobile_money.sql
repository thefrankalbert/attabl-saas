-- Ordre du proprietaire 2026-12-05-1730 (paiement mobile money hors systeme).
--
-- POURQUOI. ATTABL n'execute aucun paiement : le mobile money se fait sur le
-- telephone du client ou du restaurant, la carte sur le terminal du restaurant.
-- Pour le mobile money, la caisse note le portefeuille utilise ET le numero de
-- reference genere par le telephone. Sans reference, rien ne permet de
-- rapprocher un encaissement declare du releve du compte marchand.
--
-- CARTE : AUCUNE reference saisie a la main. Decision du proprietaire du
-- 2026-12-12, ses mots : "on va connecter le service, que ce soit Stripe, que
-- ce soit notre service. On va pas le faire avec un [code]". La carte suit les
-- especes : `record_tender` ignore `p_reference`, la contrainte
-- `payments_reference_required` ne l'exige pas, l'ecran de caisse n'affiche
-- pas le champ. Le rapprochement carte viendra du service connecte.
--
-- CE QUE CETTE MIGRATION AJOUTE (additive, aucun historique modifie) :
--   1. `moov_money` (Moov Money) partout ou la liste des moyens est recopiee :
--      contrainte `orders_payment_method_check`, liste connue et defaut de
--      `tenants.enabled_payment_methods` (restaurants crees ensuite), moyens du
--      compte marchand (le serveur borne l'encaisse), `recalculer_reglement`,
--      `garder_ecriture_registre_paiements`, `record_tender`. Les restaurants
--      existants ne sont PAS modifies : le proprietaire active Moov Money dans
--      ses reglages.
--   2. `payments.reference` (texte, nullable : les lignes existantes restent
--      sans reference). Format verifie par une contrainte : 4 a 64 caracteres,
--      lettres, chiffres et - _ / . (la valeur est stockee sans espaces
--      autour). Unicite tenue par le declencheur
--      `trg_payments_reference_unique` (tout chemin d'ecriture, insertion
--      directe comprise, sous verrou consultatif) et par l'index UNIQUE
--      (restaurant, moyen, reference sans casse, commande) : jamais deux fois
--      la meme reference sur la meme commande.
--   3. `record_tender` recoit `p_reference` :
--        - OBLIGATOIRE pour le mobile money : Wave, Orange Money, Moov Money,
--          MTN et Free ;
--        - IGNOREE pour les especes et la carte (jamais stockee, decision du
--          2026-12-12 ci-dessus) ;
--        - DOUBLON refuse A JAMAIS (decision du proprietaire, ordre
--          2026-12-05-1925-decision-reference-unique : un numero de reference
--          ne revient jamais) : meme restaurant, meme moyen, meme reference
--          (sans tenir compte de la casse), sur tout l'historique. Un
--          versement rembourse garde sa reference (le remboursement est une
--          ligne `refunded` separee, la ligne d'origine reste en base).
--          SEULE EXCEPTION, decision ecrite du proprietaire du 2026-12-11
--          ("Meme table autorisee") : une table qui a commande en plusieurs
--          fois et paie en UN seul transfert peut reprendre la meme reference
--          sur les AUTRES commandes de la MEME session de table
--          (`orders.session_id` identique, non nul : une session = un service
--          a cette table). Jamais deux fois sur la meme commande, jamais pour
--          une commande sans session, une autre session (meme table un autre
--          jour comprise) ou un autre moyen. La comparaison reste par moyen
--          (chaque portefeuille a son propre format de reference) et par
--          restaurant (jamais entre restaurants).
--      Ordre des controles inchange : appartenance, droit et auteur (borne
--      compte marchand compris), entrees (moyen, puis reference), verrou de la
--      commande, rejeu par `client_request_id` (un rejeu ne bute jamais sur sa
--      propre reference), annulee ou offerte, plafond au solde du, puis
--      insertion : le declencheur refuse le doublon sous verrou consultatif
--      (deux caisses qui saisissent la meme reference en meme temps sont
--      serialisees).
--   4. `encaisser_commande` (bouton "Payer" de la caisse) transmet `p_reference`.
--   Les anciennes signatures de `record_tender` (8 arguments) et
--   `encaisser_commande` (6 arguments) sont remplacees : sinon PostgREST
--   repondrait PGRST203 (appel ambigu) et un appel sans reference passerait
--   par l'ancienne fonction.
--
-- Insertion directe dans `payments` (policy `payments_tenant_insert`) : la
-- contrainte `payments_reference_required` (NOT VALID, les lignes anterieures
-- restent exemptees) exige aussi la reference pour tout versement encaisse en
-- mobile money (ni especes ni carte), quel que soit le chemin d'ecriture. Les remboursements
-- (`status = 'refunded'`, `record_refund`) n'en ont pas besoin.
--
-- Ordre de mise en production : migration PUIS code. L'ancien code appelle
-- `record_tender` sans `p_reference` : avec cette migration, un encaissement
-- mobile money de l'ancien code est refuse avec un message clair (especes et
-- carte inchangees) jusqu'au deploiement du nouveau code.
--
-- Retour arriere : supabase/retour-arriere/20261212120000_reference_paiement_mobile_money.sql
-- (dans cet ordre : nouvelles fonctions supprimees, anciennes recreees depuis
-- supabase/schema.sql, listes remises a six moyens, colonne `payments.reference`
-- supprimee ; a ne jouer qu'apres retour du code precedent. Le script retire
-- `moov_money` des restaurants et refuse de tourner si une commande ou un
-- versement `moov_money` existe).
--
-- Numerotation : d'abord 20261205173000, puis 20261205233000, renumerotee le
-- 2026-12-11 en 20261211120000, puis le 2026-12-12 en 20261212120000 pour
-- passer au-dessus de 20261212090000 (#600, alignement de la derive de
-- production, qui ne touche aucune des fonctions recopiees ici : seulement
-- get_tenant_by_slug et get_tenant_public_by_id). L3-B (20261206010000) est deja appliquee en
-- production depuis le 2026-12-08 (differee dans le depot) : un numero
-- inferieur serait une migration hors ordre en production. Celle-ci passe au-
-- dessus de MIG5 (20261206020000) et s'applique APRES MIG5 et #574. Les cinq
-- fonctions recopiees ici ont ete comparees a leur derniere definition sur
-- main (instantane 20261205210000, aucune migration posterieure, 20261212090000
-- comprise, ni differee ne
-- les redefinit) : seuls les changements decrits plus bas different.
-- Recontrole le 2026-12-12 apres #574 : dans l'instantane regenere apres MIG5
-- (marqueur 20261212090000), les cinq corps et leurs droits sont identiques
-- octet pour octet a ceux de l'instantane 20261205210000.

BEGIN;

-- Le VALIDATE sur orders et l'ajout des contraintes tiennent des verrous
-- ACCESS EXCLUSIVE jusqu'au COMMIT : une requete longue ne doit pas faire
-- s'empiler toutes les caisses derriere la migration. On abandonne apres 5 s
-- (relancer plus tard), comme MIG5.
SET LOCAL lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Reference du versement
-- ---------------------------------------------------------------------------
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS reference text;

ALTER TABLE public.payments DROP CONSTRAINT IF EXISTS payments_reference_format;
ALTER TABLE public.payments
  ADD CONSTRAINT payments_reference_format
  CHECK (reference IS NULL OR reference ~ '^[A-Za-z0-9._/-]{4,64}$');

-- Reference obligatoire sur tout chemin d'ecriture (insertion directe comprise),
-- pas seulement via `record_tender`. NOT VALID : les versements anterieurs, sans
-- reference, restent valides ; chaque nouvelle ligne est verifiee.
ALTER TABLE public.payments DROP CONSTRAINT IF EXISTS payments_reference_required;
ALTER TABLE public.payments
  ADD CONSTRAINT payments_reference_required
  CHECK (method IN ('cash', 'card') OR status = 'refunded' OR reference IS NOT NULL)
  NOT VALID;

-- Unicite PERMANENTE (ordre 2026-12-05-1925, exception "Meme table autorisee"
-- du 2026-12-11) sur tout chemin d'ecriture, insertion directe comprise.
-- La regle complete (une reference ne sert qu'a UNE commande, ou aux
-- commandes d'une MEME session de table) depend de `orders.session_id` : un
-- index ne peut pas la porter seul. Elle est tenue par le declencheur
-- ci-dessous, sous verrou consultatif (restaurant, moyen, reference) : deux
-- caisses qui saisissent la meme reference en meme temps sont serialisees, la
-- seconde voit la ligne validee par la premiere (READ COMMITTED). L'index
-- unique reste le filet structurel : jamais deux fois la meme reference sur la
-- meme commande. Les remboursements (`record_refund`) n'ecrivent pas de
-- reference, donc ne heurtent jamais ni l'un ni l'autre.
CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_tenant_method_reference_order
  ON public.payments (tenant_id, method, lower(reference), order_id)
  WHERE reference IS NOT NULL;

-- SECURITY DEFINER : le controle doit voir TOUS les versements du restaurant,
-- y compris ceux que la RLS cache a l'auteur de l'insertion directe.
CREATE OR REPLACE FUNCTION private.garder_reference_paiement_unique()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_session uuid;
BEGIN
  IF NEW.reference IS NULL THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(
    hashtextextended(NEW.tenant_id::text || ':' || NEW.method || ':' || lower(NEW.reference), 0));
  SELECT o.session_id INTO v_session
    FROM public.orders o
   WHERE o.id = NEW.order_id AND o.tenant_id = NEW.tenant_id;
  -- Toute ligne deja porteuse de la reference bloque, quel que soit son statut
  -- (`completed` ou `refunded`), SAUF une ligne d'une AUTRE commande de la
  -- MEME session de table (decision du proprietaire du 2026-12-11).
  IF EXISTS (
    SELECT 1
      FROM public.payments p
      LEFT JOIN public.orders o ON o.id = p.order_id AND o.tenant_id = p.tenant_id
     WHERE p.tenant_id = NEW.tenant_id
       AND p.method = NEW.method
       AND lower(p.reference) = lower(NEW.reference)
       AND p.id IS DISTINCT FROM NEW.id
       -- coalesce OBLIGATOIRE : si la ligne existante n'a pas de session (ou
       -- pas de commande retrouvee), `o.session_id = v_session` vaut NULL, le
       -- NOT aussi, et le WHERE ecarterait la ligne : le doublon passerait.
       AND NOT coalesce(v_session IS NOT NULL
                        AND o.session_id = v_session
                        AND p.order_id IS DISTINCT FROM NEW.order_id, false)
  ) THEN
    RAISE EXCEPTION 'Ce numero de reference a deja servi pour un autre encaissement'
      USING ERRCODE = '23505', HINT = 'reference_deja_utilisee';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.garder_reference_paiement_unique() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_payments_reference_unique ON public.payments;
CREATE TRIGGER trg_payments_reference_unique
  BEFORE INSERT OR UPDATE OF reference, method, tenant_id, order_id ON public.payments
  FOR EACH ROW EXECUTE FUNCTION private.garder_reference_paiement_unique();

COMMENT ON COLUMN public.payments.reference IS
  'Numero de reference de la transaction, genere par le telephone qui a fait l operation (mobile money). NULL pour les especes, la carte (decision du 2026-12-12) et les lignes anterieures.';

-- ---------------------------------------------------------------------------
-- 2. Moov Money dans les listes recopiees
-- ---------------------------------------------------------------------------
-- NOT VALID puis VALIDATE : la nouvelle liste contient l'ancienne, la
-- validation ne peut pas echouer. Le verrou ACCESS EXCLUSIVE pris par
-- ADD CONSTRAINT reste tenu jusqu'au COMMIT (meme transaction) : bref sur des
-- tables de taille modeste. ponytail: pas de CONCURRENTLY pour l'index,
-- a revoir si `payments` devient tres grosse.
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_payment_method_check;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_payment_method_check
  CHECK (payment_method::text = ANY (ARRAY['cash', 'card', 'wave', 'orange_money', 'moov_money', 'mtn_momo', 'free_money']))
  NOT VALID;
ALTER TABLE public.orders VALIDATE CONSTRAINT orders_payment_method_check;

-- Meme forme que l'instantane (NOT VALID, comme avant).
ALTER TABLE public.tenants DROP CONSTRAINT IF EXISTS tenants_enabled_payment_methods_known;
ALTER TABLE public.tenants
  ADD CONSTRAINT tenants_enabled_payment_methods_known
  CHECK (cardinality(enabled_payment_methods) >= 1
         AND enabled_payment_methods <@ ARRAY['cash', 'card', 'wave', 'orange_money', 'moov_money', 'mtn_momo', 'free_money']::text[])
  NOT VALID;

ALTER TABLE public.tenants
  ALTER COLUMN enabled_payment_methods
  SET DEFAULT ARRAY['cash', 'card', 'wave', 'orange_money', 'moov_money', 'mtn_momo', 'free_money']::text[];

-- Miroir de MERCHANT_METHOD_IDS (src/lib/payments/methods.ts), un test compare.
CREATE OR REPLACE FUNCTION private.moyens_compte_marchand()
RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT ARRAY['wave', 'orange_money', 'moov_money', 'mtn_momo', 'free_money']::text[];
$$;

-- Corps recopies de supabase/schema.sql (instantane 20261205210000, identiques depuis 20261205150000), seule la
-- liste des moyens change (ajout de 'moov_money').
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
    WHEN v_net < v_du THEN 'partial'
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
     AND v_delta > (COALESCE(v_order.total, 0) + COALESCE(v_order.tip_amount, 0) - v_net) THEN
    RAISE EXCEPTION 'Montant superieur au solde du'
      USING ERRCODE = '22023', HINT = 'payments_bound_balance';
  END IF;

  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. record_tender avec la reference
-- ---------------------------------------------------------------------------
-- Corps de l'instantane 20261205210000, identiques depuis 20261205150000, modifie seulement pour : la liste des
-- moyens (moov_money), la normalisation et la validation de la reference
-- (entrees), le renvoi du refus de doublon au declencheur (commentaire seul)
-- et l'ecriture de la reference.
DROP FUNCTION IF EXISTS public.record_tender(uuid, uuid, bigint, text, uuid, uuid, boolean, bigint);

CREATE OR REPLACE FUNCTION public.record_tender(
  p_order_id uuid,
  p_tenant_id uuid,
  p_amount bigint DEFAULT NULL,
  p_method text DEFAULT NULL,
  p_client_request_id uuid DEFAULT NULL,
  p_created_by uuid DEFAULT NULL,
  p_require_pending boolean DEFAULT false,
  p_tip_ajout bigint DEFAULT 0,
  p_reference text DEFAULT NULL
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

  -- Doublon de reference : refuse par le declencheur trg_payments_reference_unique
  -- a l'insertion ci-dessous, sous verrou consultatif (section 1). Chaque caisse
  -- ne verrouille que SA commande, puis le verrou de la reference : aucun cycle.
  -- Le rejeu par `client_request_id` est traite plus haut et n'insere rien.
  INSERT INTO public.payments (tenant_id, order_id, amount, method, status, created_by,
                               client_request_id, reference)
  VALUES (p_tenant_id, p_order_id, v_montant, p_method, 'completed', v_auteur,
          p_client_request_id, v_reference)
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

REVOKE ALL ON FUNCTION public.record_tender(uuid, uuid, bigint, text, uuid, uuid, boolean, bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_tender(uuid, uuid, bigint, text, uuid, uuid, boolean, bigint, text)
  TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. encaisser_commande transmet la reference
-- ---------------------------------------------------------------------------
-- Corps de l'instantane 20261205210000, identiques depuis 20261205150000, seul l'appel a record_tender change.
DROP FUNCTION IF EXISTS public.encaisser_commande(uuid, uuid, text, bigint, uuid, uuid);

CREATE OR REPLACE FUNCTION public.encaisser_commande(
  p_order_id uuid,
  p_tenant_id uuid,
  p_method text,
  p_tip_ajout bigint DEFAULT 0,
  p_client_request_id uuid DEFAULT NULL,
  p_created_by uuid DEFAULT NULL,
  p_reference text DEFAULT NULL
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
                                    coalesce(p_tip_ajout, 0), p_reference);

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

REVOKE ALL ON FUNCTION public.encaisser_commande(uuid, uuid, text, bigint, uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.encaisser_commande(uuid, uuid, text, bigint, uuid, uuid, text)
  TO authenticated, service_role;

COMMIT;
