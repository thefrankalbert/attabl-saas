-- Especes encaissees hors service (D3 et D4 du controle de la caisse du
-- 2026-12-24). Une vente en especes validee pendant ou apres une cloture, ou
-- apres le comptage, n'entrait dans l'attendu d'aucune caisse et personne ne le
-- voyait. Le gerant la lit desormais sur la caisse suivante, HORS de l'attendu :
-- la base ignore si ces billets sont restes dans le tiroir. L'encaissement, la
-- cloture et ce que voit le caissier ne changent pas. Aucune ligne modifiee.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Meme resultat ; la borne haute sans OR laisse l'index s'arreter a la bonne
-- date. L'historique lit cette somme une fois par caisse : sur 4 millions de
-- paiements, 30 caisses d'il y a un an passent de 10 s a moins de 60 ms.
CREATE OR REPLACE FUNCTION "private"."especes_nettes"("p_tenant" "uuid", "p_depuis" timestamp with time zone, "p_jusqu" timestamp with time zone) RETURNS bigint
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  SELECT coalesce(sum(CASE WHEN p.status = 'refunded' THEN -p.amount
                           WHEN p.status = 'completed' THEN p.amount ELSE 0 END), 0)::bigint
    FROM public.payments p
   WHERE p.tenant_id = p_tenant
     AND p.method = 'cash'
     AND p.created_at >= p_depuis
     AND p.created_at < coalesce(p_jusqu, 'infinity'::timestamptz);
$$;

-- Toutes les especes depuis l'ouverture de la caisse precedente, moins ce que
-- son attendu a deja compte. Les fenetres se suivent sans trou ; rien n'est
-- fige, donc un paiement valide en retard y apparait de lui-meme. Aucune ligne
-- rendue pour la premiere caisse du restaurant. greatest() : une ouverture croisee
-- avec la cloture precedente ne fait pas croire a un remboursement.
CREATE OR REPLACE FUNCTION "private"."especes_hors_service"("p_tenant" "uuid", "p_ouverte" timestamp with time zone) RETURNS TABLE("montant" bigint, "depuis" timestamp with time zone)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  SELECT private.especes_nettes(p_tenant, v.opened_at, greatest(p_ouverte, v.counted_at))
           - (v.expected_amount - v.opening_float),
         v.counted_at
    FROM public.cash_sessions v
   WHERE v.tenant_id = p_tenant AND v.status = 'closed' AND v.opened_at < p_ouverte
   ORDER BY v.opened_at DESC
   LIMIT 1;
$$;
REVOKE ALL ON FUNCTION "private"."especes_hors_service"("p_tenant" "uuid", "p_ouverte" timestamp with time zone) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION "public"."apercu_caisse"("p_session" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_s public.cash_sessions%ROWTYPE;
  v_attendu bigint;
  v_hors bigint;
  v_hors_depuis timestamptz;
BEGIN
  SELECT * INTO v_s FROM public.cash_sessions s WHERE s.id = p_session;
  IF NOT FOUND OR NOT public.has_tenant_write_permission(v_s.tenant_id, 'cash.close') THEN
    RAISE EXCEPTION 'Apercu reserve au gerant' USING ERRCODE = '42501';
  END IF;
  SELECT h.montant, h.depuis INTO v_hors, v_hors_depuis
    FROM private.especes_hors_service(v_s.tenant_id, v_s.opened_at) h;
  IF v_s.status = 'closed' THEN
    RETURN jsonb_build_object('attendu', v_s.expected_amount, 'compte', v_s.counted_amount,
                              'ecart', v_s.variance, 'especes_apres_comptage', 0,
                              'hors_service', coalesce(v_hors, 0), 'hors_service_depuis', v_hors_depuis);
  END IF;
  v_attendu := v_s.opening_float
               + private.especes_nettes(v_s.tenant_id, v_s.opened_at, coalesce(v_s.counted_at, now()));
  RETURN jsonb_build_object(
    'attendu', v_attendu,
    'compte', v_s.counted_amount,
    'ecart', CASE WHEN v_s.counted_amount IS NOT NULL THEN v_s.counted_amount - v_attendu END,
    'especes_apres_comptage',
      CASE WHEN v_s.counted_at IS NULL THEN 0
           ELSE private.especes_nettes(v_s.tenant_id, v_s.counted_at, NULL) END,
    'hors_service', coalesce(v_hors, 0),
    'hors_service_depuis', v_hors_depuis);
END;
$$;

DROP FUNCTION "public"."sessions_caisse"("p_tenant" "uuid", "p_limite" integer);

CREATE FUNCTION "public"."sessions_caisse"("p_tenant" "uuid", "p_limite" integer DEFAULT 30) RETURNS TABLE("id" "uuid", "status" "text", "opened_at" timestamp with time zone, "opened_by_nom" "text", "opening_float" bigint, "counted_at" timestamp with time zone, "counted_by_nom" "text", "counted_amount" bigint, "closed_at" timestamp with time zone, "closed_by_nom" "text", "expected_amount" bigint, "variance" bigint, "close_note" "text", "hors_service" bigint, "hors_service_depuis" timestamp with time zone)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
BEGIN
  IF NOT public.has_tenant_write_permission(p_tenant, 'cash.close') THEN
    RAISE EXCEPTION 'Historique de caisse reserve au gerant' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT s.id, s.status, s.opened_at, private.nom_membre(s.opened_by), s.opening_float,
         s.counted_at, private.nom_membre(s.counted_by), s.counted_amount,
         s.closed_at, private.nom_membre(s.closed_by), s.expected_amount, s.variance, s.close_note,
         coalesce(h.montant, 0), h.depuis
    FROM (SELECT c.*
            FROM public.cash_sessions c
           WHERE c.tenant_id = p_tenant
           ORDER BY c.opened_at DESC
           LIMIT least(greatest(coalesce(p_limite, 30), 1), 100)) s
    LEFT JOIN LATERAL private.especes_hors_service(s.tenant_id, s.opened_at) h ON true
   ORDER BY s.opened_at DESC;
END;
$$;
-- Le DROP a efface les droits : les memes qu'avant.
REVOKE ALL ON FUNCTION "public"."sessions_caisse"("p_tenant" "uuid", "p_limite" integer) FROM PUBLIC, "anon";
GRANT ALL ON FUNCTION "public"."sessions_caisse"("p_tenant" "uuid", "p_limite" integer) TO "authenticated", "service_role";

COMMIT;
