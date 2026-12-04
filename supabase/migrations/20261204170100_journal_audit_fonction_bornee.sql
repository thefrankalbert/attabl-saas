-- Audit securite du 2026-12-04, constat S6, partie ADDITIVE (avant le code).
--
-- POURQUOI. La politique "Admins can insert audit logs" laissait tout membre
-- ecrire par PostgREST des lignes au contenu libre (action, entite, donnees),
-- sans limite de nombre : le journal perdait sa valeur de preuve. Le
-- declencheur `audit_log_auteur_session` imposait deja l'auteur, pas le reste.
--
-- QUI ECRIT LE JOURNAL (lu dans le code le 2026-12-04) :
--   - client de session (role authenticated) : actions menus, categories,
--     qr-design, orders, tenant-settings ;
--   - client service_role : actions admin (equipe), invitations, remise a zero ;
--   - en base : public.cancel_comp (SECURITY DEFINER, insertion directe).
-- Les premiers ne peuvent pas passer a service_role sans multiplier l'usage
-- de la cle admin. Ils passent donc par CETTE fonction, seule porte
-- d'ecriture pour le role authenticated une fois la migration de retrait
-- (20261204171200) appliquee.
--
-- CE QUE LA FONCTION BORNE :
--   - qui : membre vivant du restaurant (actif, non retire, double
--     authentification satisfaite : get_my_tenant_ids_array) ; l'auteur est
--     tire de la session, jamais des parametres ;
--   - quoi : `action` parmi create/update/delete, `entity_type` parmi les
--     entites que l'application journalise (src/services/audit.service.ts) ;
--   - combien : 16 Kio au plus par colonne JSON, 120 lignes par minute et par
--     personne.
-- Le role service_role (serveur) garde l'auteur fourni par le serveur.
--
-- Retour arriere : DROP FUNCTION public.ecrire_journal_audit(uuid, text, text,
-- uuid, jsonb, jsonb, jsonb, uuid, text, text); (apres retour du code).

BEGIN;

CREATE OR REPLACE FUNCTION public.ecrire_journal_audit(
  p_tenant_id uuid,
  p_action text,
  p_entity_type text,
  p_entity_id uuid DEFAULT NULL,
  p_old_data jsonb DEFAULT NULL,
  p_new_data jsonb DEFAULT NULL,
  p_metadata jsonb DEFAULT NULL,
  p_user_id uuid DEFAULT NULL,
  p_user_email text DEFAULT NULL,
  p_user_role text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_email text;
  v_role text;
BEGIN
  -- Le droit d'abord : un appel sans session de membre vivant du restaurant
  -- est refuse en 42501 avant tout examen de son contenu.
  IF v_uid IS NOT NULL
     AND NOT coalesce(p_tenant_id = ANY (public.get_my_tenant_ids_array()), false) THEN
    RAISE EXCEPTION 'Journal non autorise' USING ERRCODE = '42501';
  END IF;

  IF p_tenant_id IS NULL
     OR p_action IS NULL OR p_action NOT IN ('create', 'update', 'delete')
     OR p_entity_type IS NULL OR p_entity_type NOT IN (
       'order', 'menu', 'item', 'category', 'user', 'permission', 'setting',
       'ingredient', 'coupon', 'supplier')
     OR octet_length(coalesce(p_old_data, 'null'::jsonb)::text) > 16384
     OR octet_length(coalesce(p_new_data, 'null'::jsonb)::text) > 16384
     OR octet_length(coalesce(p_metadata, 'null'::jsonb)::text) > 16384 THEN
    RAISE EXCEPTION 'Ligne de journal refusee' USING ERRCODE = '22023';
  END IF;

  IF v_uid IS NULL THEN
    -- Pas de session : seul le serveur (service_role) a le droit d'execution.
    INSERT INTO public.audit_log (tenant_id, user_id, user_email, user_role, action,
                                  entity_type, entity_id, old_data, new_data, metadata)
    VALUES (p_tenant_id, p_user_id, p_user_email, p_user_role, p_action,
            p_entity_type, p_entity_id, p_old_data, p_new_data, p_metadata);
    RETURN;
  END IF;

  IF (SELECT count(*) FROM public.audit_log a
       WHERE a.user_id = v_uid AND a.created_at > now() - interval '1 minute') >= 120 THEN
    RAISE EXCEPTION 'Trop de lignes de journal' USING ERRCODE = '54000';
  END IF;

  -- Meme regle d'auteur que le declencheur audit_log_auteur_session, qui ne
  -- joue pas ici (current_user vaut le proprietaire de la fonction).
  SELECT au.email, array_to_string(au.postes, '+') INTO v_email, v_role
    FROM public.admin_users au
   WHERE au.user_id = v_uid
     AND au.tenant_id = p_tenant_id
     AND coalesce(au.is_active, true)
     AND au.deleted_at IS NULL
   ORDER BY au.created_at
   LIMIT 1;

  INSERT INTO public.audit_log (tenant_id, user_id, user_email, user_role, action,
                                entity_type, entity_id, old_data, new_data, metadata)
  VALUES (p_tenant_id, v_uid,
          coalesce(nullif((SELECT auth.jwt()) ->> 'email', ''), v_email), v_role,
          p_action, p_entity_type, p_entity_id, p_old_data, p_new_data, p_metadata);
END;
$function$;

REVOKE ALL ON FUNCTION public.ecrire_journal_audit(uuid, text, text, uuid, jsonb, jsonb, jsonb, uuid, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ecrire_journal_audit(uuid, text, text, uuid, jsonb, jsonb, jsonb, uuid, text, text)
  TO authenticated, service_role;

COMMIT;
