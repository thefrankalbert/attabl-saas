-- Retour arriere de 20261229090000_especes_hors_service.sql.
--
-- Peut se jouer avant ou apres le retour du code : le code lit 0 quand les deux
-- champs manquent. Remet les trois fonctions a l'identique de 20261204190000 ;
-- aucune ligne changee. Les defauts D3 et D4 reviennent.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION "public"."apercu_caisse"("p_session" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_s public.cash_sessions%ROWTYPE;
  v_attendu bigint;
BEGIN
  SELECT * INTO v_s FROM public.cash_sessions s WHERE s.id = p_session;
  IF NOT FOUND OR NOT public.has_tenant_write_permission(v_s.tenant_id, 'cash.close') THEN
    RAISE EXCEPTION 'Apercu reserve au gerant' USING ERRCODE = '42501';
  END IF;
  IF v_s.status = 'closed' THEN
    RETURN jsonb_build_object('attendu', v_s.expected_amount, 'compte', v_s.counted_amount,
                              'ecart', v_s.variance, 'especes_apres_comptage', 0);
  END IF;
  v_attendu := v_s.opening_float
               + private.especes_nettes(v_s.tenant_id, v_s.opened_at, coalesce(v_s.counted_at, now()));
  RETURN jsonb_build_object(
    'attendu', v_attendu,
    'compte', v_s.counted_amount,
    'ecart', CASE WHEN v_s.counted_amount IS NOT NULL THEN v_s.counted_amount - v_attendu END,
    'especes_apres_comptage',
      CASE WHEN v_s.counted_at IS NULL THEN 0
           ELSE private.especes_nettes(v_s.tenant_id, v_s.counted_at, NULL) END);
END;
$$;

DROP FUNCTION "public"."sessions_caisse"("p_tenant" "uuid", "p_limite" integer);

CREATE FUNCTION "public"."sessions_caisse"("p_tenant" "uuid", "p_limite" integer DEFAULT 30) RETURNS TABLE("id" "uuid", "status" "text", "opened_at" timestamp with time zone, "opened_by_nom" "text", "opening_float" bigint, "counted_at" timestamp with time zone, "counted_by_nom" "text", "counted_amount" bigint, "closed_at" timestamp with time zone, "closed_by_nom" "text", "expected_amount" bigint, "variance" bigint, "close_note" "text")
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
         s.closed_at, private.nom_membre(s.closed_by), s.expected_amount, s.variance, s.close_note
    FROM public.cash_sessions s
   WHERE s.tenant_id = p_tenant
   ORDER BY s.opened_at DESC
   LIMIT least(greatest(coalesce(p_limite, 30), 1), 100);
END;
$$;
-- Le DROP a efface les droits : les memes qu'avant.
REVOKE ALL ON FUNCTION "public"."sessions_caisse"("p_tenant" "uuid", "p_limite" integer) FROM PUBLIC, "anon";
GRANT ALL ON FUNCTION "public"."sessions_caisse"("p_tenant" "uuid", "p_limite" integer) TO "authenticated", "service_role";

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
     AND (p_jusqu IS NULL OR p.created_at < p_jusqu);
$$;

DROP FUNCTION "private"."especes_hors_service"("p_tenant" "uuid", "p_ouverte" timestamp with time zone);

COMMIT;
