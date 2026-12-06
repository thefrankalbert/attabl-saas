-- ===========================================================================
-- RETOUR ARRIERE de A_DATER_retrait_admin_et_colonne_role.sql (MIG5, lot 4 PR C)
-- Recoit le MEME horodatage que MIG5 le jour ou celle-ci est deplacee.
-- Appliquer avec : psql "$URL" -X -v ON_ERROR_STOP=1 --single-transaction -f <fichier>
-- ===========================================================================
-- Remet le schema dans l'etat du 2026-12-05 (marqueur 20261205170000) :
-- colonnes `role` recalculees depuis `postes` (l'ancienne valeur `admin` ne
-- revient pas : ces lignes etaient des gerants), declencheurs de
-- synchronisation, corps des onze fonctions (neuf du 2026-12-05, B116 et le plafond de sieges B75), politique d'origine, colonne
-- `invitations.token` VIDE (les jetons en clair ne sont pas restaures ; le code
-- servi depuis le lot 4 A n'en a pas besoin). Le code de la PR C reste
-- compatible avec ce retour : il ne lit ni n'ecrit `role` ni `token`.
-- Un code ANTERIEUR a la PR C peut de nouveau etre servi apres ce fichier.
-- Pas de BEGIN/COMMIT : psql "$URL" -X -v ON_ERROR_STOP=1 --single-transaction -f <fichier>
-- par une connexion DIRECTE ou le pooler en mode SESSION (port 5432), jamais le
-- pooler en mode transaction (port 6543) sans --single-transaction (audit F2).
-- v3 (audits PR #570) : refus par EXCEPTION hors transaction, controle final
-- d'une transaction unique, `search_path` des fonctions reposees avec
-- `pg_temp` en dernier (audit F4 ; les empreintes portent sur prosrc, qui ne
-- change pas), empreintes posees par MIG5 v3 (regeneree apres #569 : B116, B75).

-- ---------------------------------------------------------------------------
-- Garde de transaction (relecture M2, audit F2) et delai de verrou (M3). Hors
-- bloc de transaction, SET LOCAL est sans effet : EXCEPTION (arret net sous
-- ON_ERROR_STOP, obligatoire) et session passee en lecture seule. L'identifiant
-- de transaction est compare a la fin du fichier (section 8).
-- ---------------------------------------------------------------------------
SET LOCAL attabl.retour_mig5_en_transaction = 'on';
-- Deux blocs : une EXCEPTION annulerait aussi le passage en lecture seule
-- fait dans le meme bloc. Le premier pose la lecture seule (et reussit), le
-- second leve l'exception.
DO $transaction$
BEGIN
  IF coalesce(current_setting('attabl.retour_mig5_en_transaction', true), '') <> 'on' THEN
    PERFORM pg_catalog.set_config('default_transaction_read_only', 'on', false);
    RAISE WARNING 'REFUS : hors transaction, session passee en lecture seule, rien ne sera applique.';
  END IF;
END
$transaction$;
DO $transaction_refus$
BEGIN
  IF coalesce(current_setting('attabl.retour_mig5_en_transaction', true), '') <> 'on' THEN
    RAISE EXCEPTION 'REFUS : fichier a appliquer en UNE transaction (psql -v ON_ERROR_STOP=1 --single-transaction, connexion directe ou pooler en mode session). Rien n''est applique.';
  END IF;
  PERFORM pg_catalog.set_config('attabl.retour_mig5_xact', pg_catalog.txid_current()::text, true);
END
$transaction_refus$;
-- Une requete longue sur admin_users ne doit pas faire s'empiler toutes les
-- autres derriere le retour : on abandonne apres 5 s (relancer plus tard).
SET LOCAL lock_timeout = '5s';

DO $garde$
DECLARE
  v_ecart text;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'admin_users' AND column_name = 'role') THEN
    RAISE EXCEPTION 'retour refuse : admin_users.role existe deja (MIG5 non appliquee)';
  END IF;
  -- Relecture M1 : on ne remplace que les corps POSES PAR MIG5. Si une
  -- migration posterieure a corrige l'une de ces fonctions, ce retour
  -- l'ecraserait avec un corps ancien : refus, regenerer le retour.
  SELECT string_agg(a.s, ', ') INTO v_ecart FROM (VALUES
    ('public.is_super_admin()', '538eed861de6883790c3aa321612c622'),
    ('public.prevent_super_admin_elevation()', '8e8a82ab9ed83aac75002c710a1dc1ff'),
    ('private.famille_siege(text[], boolean)', 'ba53a2d300d0effd513dd8eb507aa272'),
    ('private.admin_users_plafond_sieges()', '082db1afbe6ed7fe839eb11e6a930111'),
    ('public.delete_my_account()', '3b070ab3fe3372a652c368507cc66f7f'),
    ('public.delete_admin_user_atomic(uuid, uuid)', 'f7215bbf11edac375a2773ec7e0a686e'),
    ('public.anonymize_closed_tenants(timestamp with time zone)', 'd5feca58dd565bd4b68d4f012993a19a'),
    ('public.closed_tenant_auth_users(timestamp with time zone)', 'd4b816b27dd87045a85123df429c721e'),
    ('public.request_account_deletion()', '4cd94bc5862e15548af34d89c470924f'),
    ('public.provision_signup_tenant(text, text, text, uuid, text, text, text)', '2de7b6a0a3da2d177095d3af7b4f30f2'),
    ('public.provision_group_restaurant(uuid, uuid, text, text, text, text, text)', '12b646b4fd097ec288b85c4b03d25599')
  ) AS a(s, e)
  WHERE (SELECT md5(prosrc) FROM pg_catalog.pg_proc WHERE oid = to_regprocedure(a.s)) IS DISTINCT FROM a.e;
  IF v_ecart IS NOT NULL THEN
    RAISE EXCEPTION 'retour refuse : fonction(s) modifiee(s) depuis MIG5 (%). Regenerer ce retour.', v_ecart;
  END IF;
END
$garde$;

-- 1. Fonctions de traduction (corps du 2026-12-05)

CREATE OR REPLACE FUNCTION "private"."postes_depuis_role"("p_role" "text") RETURNS "text"[]
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO ''
    AS $$
  SELECT CASE p_role
    WHEN 'super_admin' THEN '{}'::text[]
    WHEN 'admin' THEN ARRAY['manager']
    ELSE ARRAY[p_role]
  END;
$$;

CREATE OR REPLACE FUNCTION "private"."role_depuis_postes"("p_postes" "text"[]) RETURNS "text"
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO ''
    AS $$
  SELECT c.poste
  FROM unnest(ARRAY['owner','manager','chef','cashier','bartender','reception',
                    'waiter','cook','crew','sales','production']) WITH ORDINALITY AS c(poste, rang)
  WHERE c.poste = ANY (p_postes)
  ORDER BY c.rang LIMIT 1;
$$;

REVOKE ALL ON FUNCTION private.postes_depuis_role(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.role_depuis_postes(text[]) FROM PUBLIC;

-- 2. Colonnes `role`, recalculees AVANT de recreer la synchronisation
ALTER TABLE public.admin_users ADD COLUMN role text;
UPDATE public.admin_users
   -- Toute ligne sans poste est une ligne de plateforme, vivante (drapeau) ou
   -- revoquee (drapeau faux, inactive) : 'super_admin', comme avant MIG5 (H1).
   SET role = CASE WHEN cardinality(postes) = 0 THEN 'super_admin'
                   ELSE private.role_depuis_postes(postes) END;
ALTER TABLE public.admin_users ALTER COLUMN role SET NOT NULL;
ALTER TABLE public.admin_users ADD CONSTRAINT admin_users_role_check CHECK (role = ANY (ARRAY[
  'owner', 'admin', 'manager', 'cashier', 'chef', 'waiter', 'super_admin', 'bartender',
  'reception', 'cook', 'crew', 'sales', 'production']));
-- Contrainte d'origine : la clause `role = 'super_admin'` couvre de nouveau les
-- lignes de plateforme revoquees (H1).
ALTER TABLE public.admin_users DROP CONSTRAINT admin_users_postes_non_vide;
ALTER TABLE public.admin_users ADD CONSTRAINT admin_users_postes_non_vide CHECK (
  cardinality(postes) >= 1 OR role = 'super_admin' OR is_super_admin IS TRUE);

ALTER TABLE public.invitations ADD COLUMN role text;
UPDATE public.invitations SET role = private.role_depuis_postes(postes);
ALTER TABLE public.invitations ALTER COLUMN role SET NOT NULL;
ALTER TABLE public.invitations ADD CONSTRAINT invitations_role_check CHECK (role = ANY (ARRAY[
  'admin', 'manager', 'cashier', 'chef', 'waiter', 'bartender', 'reception', 'cook', 'crew',
  'sales', 'production']));
GRANT SELECT (role) ON public.invitations TO authenticated;

-- 3. Declencheurs : normalisation retiree, synchronisation recreee
DROP TRIGGER aa_admin_users_normaliser_postes ON public.admin_users;
DROP TRIGGER aa_invitations_normaliser_postes ON public.invitations;
DROP FUNCTION private.normaliser_postes();

CREATE OR REPLACE FUNCTION "private"."sync_postes_admin_users"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
BEGIN
  NEW.postes := private.postes_normalises(NEW.postes);
  IF TG_OP = 'INSERT' THEN
    IF cardinality(NEW.postes) = 0 THEN
      NEW.postes := private.postes_depuis_role(NEW.role);
    ELSIF NEW.role IS DISTINCT FROM 'super_admin' THEN
      NEW.role := private.role_depuis_postes(NEW.postes);
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.postes IS DISTINCT FROM OLD.postes THEN
    IF NEW.role IS DISTINCT FROM 'super_admin' AND cardinality(NEW.postes) > 0 THEN
      NEW.role := private.role_depuis_postes(NEW.postes);
    END IF;
  ELSIF NEW.role IS DISTINCT FROM OLD.role THEN
    NEW.postes := private.postes_depuis_role(NEW.role);
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION "private"."sync_postes_invitations"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
BEGIN
  NEW.postes := private.postes_normalises(NEW.postes);
  IF TG_OP = 'INSERT' THEN
    IF cardinality(NEW.postes) = 0 THEN
      NEW.postes := private.postes_depuis_role(NEW.role);
    ELSE
      NEW.role := private.role_depuis_postes(NEW.postes);
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.postes IS DISTINCT FROM OLD.postes THEN
    IF cardinality(NEW.postes) > 0 THEN
      NEW.role := private.role_depuis_postes(NEW.postes);
    END IF;
  ELSIF NEW.role IS DISTINCT FROM OLD.role THEN
    NEW.postes := private.postes_depuis_role(NEW.role);
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.sync_postes_admin_users() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.sync_postes_invitations() FROM PUBLIC;
CREATE TRIGGER aa_admin_users_sync_postes BEFORE INSERT OR UPDATE ON public.admin_users
  FOR EACH ROW EXECUTE FUNCTION private.sync_postes_admin_users();
CREATE TRIGGER aa_invitations_sync_postes BEFORE INSERT OR UPDATE ON public.invitations
  FOR EACH ROW EXECUTE FUNCTION private.sync_postes_invitations();

-- 4. Politique d'origine
DROP POLICY "Block super_admin escalation by non-super-admins" ON public.admin_users;
CREATE POLICY "Block super_admin escalation by non-super-admins" ON public.admin_users AS RESTRICTIVE
  USING ((((COALESCE(is_super_admin, false) = false) AND (role IS DISTINCT FROM 'super_admin'::text))
          OR public.is_super_admin() OR (user_id = (SELECT auth.uid()))))
  WITH CHECK ((((COALESCE(is_super_admin, false) = false) AND (role IS DISTINCT FROM 'super_admin'::text))
          OR public.is_super_admin()));

-- 5. Corps des fonctions au 2026-12-05 (pg_dump de supabase/schema.sql),
--    B116 et B75 compris (migrations 20261205190100 et 20261205190000)

CREATE OR REPLACE FUNCTION "public"."is_super_admin"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
  SELECT coalesce((SELECT auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    AND EXISTS (
      SELECT 1 FROM admin_users
      WHERE user_id = auth.uid()
        AND (is_super_admin = true OR role = 'super_admin')
        AND COALESCE(is_active, true)
        AND deleted_at IS NULL
    );
$$;

-- prevent_super_admin_elevation : corps de B116 (20261205190100) a l'identique.
CREATE OR REPLACE FUNCTION public.prevent_super_admin_elevation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  caller_is_super_admin boolean := false;
  service_role_call boolean := false;
BEGIN
  BEGIN
    service_role_call := coalesce(
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role') = 'service_role',
      false
    ) OR coalesce(
      current_setting('request.jwt.claim.role', true) = 'service_role',
      false
    );
  EXCEPTION WHEN OTHERS THEN
    service_role_call := false;
  END;

  IF service_role_call THEN
    RETURN NEW;
  END IF;

  -- Sorties rapides : rien ne touche au drapeau.
  IF TG_OP = 'INSERT' THEN
    -- IS NOT TRUE et non NOT : role NULL donnerait NOT NULL = NULL, donc pas
    -- de sortie, et un refus 42501 a la place de l'erreur NOT NULL attendue.
    IF (NEW.role = 'super_admin' OR NEW.is_super_admin = true) IS NOT TRUE THEN
      RETURN NEW;
    END IF;
  ELSIF (OLD.role IS NOT DISTINCT FROM NEW.role)
        AND (OLD.is_super_admin IS NOT DISTINCT FROM NEW.is_super_admin) THEN
    RETURN NEW;
  END IF;

  -- Appelant super_admin : une ligne ACTIVE et VIVANTE suffit (toutes ses
  -- lignes sont considerees, pas une au hasard).
  caller_is_super_admin := EXISTS (
    SELECT 1
      FROM public.admin_users AS au
     WHERE au.user_id = auth.uid()
       AND au.is_super_admin = true
       AND au.is_active IS TRUE
       AND au.deleted_at IS NULL
  );

  -- INSERT : semer une ligne super_admin exige un appelant super_admin actif.
  IF TG_OP = 'INSERT' THEN
    IF NOT caller_is_super_admin THEN
      RAISE EXCEPTION
        'Only super_admin users can create a super_admin row'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  -- Octroi.
  IF ((NEW.role = 'super_admin' AND OLD.role IS DISTINCT FROM 'super_admin')
      OR (NEW.is_super_admin = true AND OLD.is_super_admin IS DISTINCT FROM true))
     AND NOT caller_is_super_admin THEN
    RAISE EXCEPTION
      'Only super_admin users can grant super_admin privileges'
      USING ERRCODE = '42501';
  END IF;

  -- Retrait.
  IF ((OLD.role = 'super_admin' AND NEW.role IS DISTINCT FROM 'super_admin')
      OR (OLD.is_super_admin = true AND NEW.is_super_admin IS DISTINCT FROM true))
     AND NOT caller_is_super_admin THEN
    RAISE EXCEPTION
      'Only super_admin users can revoke super_admin privileges'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_super_admin_elevation() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prevent_super_admin_elevation() TO service_role;

COMMENT ON FUNCTION public.prevent_super_admin_elevation() IS
  'Blocks callers that are not an ACTIVE, non deleted super_admin from seeding, granting or revoking super_admin (role or is_super_admin) on admin_users. service_role (request.jwt.claims role, or legacy request.jwt.claim.role) bypasses. B116, 20261205190100.';

-- Plafond de sieges : corps de B75 (20261205190000) a l'identique, puis la
-- famille de siege posee par MIG5 (drapeau) est supprimee.
CREATE OR REPLACE FUNCTION private.famille_siege(p_postes text[], p_role text)
RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE
    WHEN 'owner' = ANY (coalesce(p_postes, '{}'::text[])) OR p_role = 'admin' THEN 'admin'
    WHEN p_role IS NOT DISTINCT FROM 'super_admin' THEN NULL
    ELSE 'staff'
  END;
$$;
REVOKE ALL ON FUNCTION private.famille_siege(text[], text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.admin_users_plafond_sieges()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_famille  text := private.famille_siege(NEW.postes, NEW.role);
  v_plan     text;
  v_max      int;
  v_count    int;
  v_jeton    text;
BEGIN
  IF NEW.tenant_id IS NULL OR v_famille IS NULL
     OR NEW.is_active IS NOT TRUE OR NEW.deleted_at IS NOT NULL THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'UPDATE'
     AND OLD.is_active IS TRUE AND OLD.deleted_at IS NULL
     AND OLD.tenant_id IS NOT DISTINCT FROM NEW.tenant_id
     AND private.famille_siege(OLD.postes, OLD.role) IS NOT DISTINCT FROM v_famille THEN
    RETURN NULL;  -- aucune nouvelle prise de siege
  END IF;

  -- Session sans jeton (psql en role postgres) : hors perimetre, voir l'en-tete.
  v_jeton := coalesce(nullif(current_setting('request.jwt.claims', true), ''),
                      nullif(current_setting('request.jwt.claim.role', true), ''));
  IF v_jeton IS NULL THEN
    RETURN NULL;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('admin_seat_cap:' || NEW.tenant_id::text));

  v_plan := public.tenant_effective_plan(NEW.tenant_id);
  v_max := CASE
    WHEN v_famille = 'admin' AND v_plan = 'starter' THEN 1
    WHEN v_famille = 'admin' AND v_plan = 'pro'     THEN 2
    WHEN v_famille = 'staff' AND v_plan = 'starter' THEN 5
    WHEN v_famille = 'staff' AND v_plan = 'pro'     THEN 15
    ELSE NULL  -- business, enterprise : illimite
  END;
  IF v_max IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT count(*) INTO v_count
    FROM public.admin_users AS a
   WHERE a.tenant_id = NEW.tenant_id
     AND a.is_active IS TRUE
     AND a.deleted_at IS NULL
     AND private.famille_siege(a.postes, a.role) = v_famille;

  IF v_count > v_max THEN
    RAISE EXCEPTION 'Seat limit reached (%) for plan %', v_famille, v_plan
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION private.admin_users_plafond_sieges() FROM PUBLIC, anon, authenticated;
DROP FUNCTION private.famille_siege(text[], boolean);

CREATE OR REPLACE FUNCTION "public"."delete_my_account"() RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_blocking_tenant text;
  m record;
BEGIN
  IF v_uid IS NULL THEN
    RETURN 'not_authenticated';
  END IF;

  -- Platform operators are never deleted from a tenant app.
  IF EXISTS (SELECT 1 FROM admin_users WHERE user_id = v_uid AND (is_super_admin IS TRUE OR role = 'super_admin')) THEN
    RETURN 'platform_account';
  END IF;

  -- Owner of a restaurant group: the group would cascade-delete.
  IF EXISTS (SELECT 1 FROM restaurant_groups WHERE owner_user_id = v_uid) THEN
    RETURN 'group_owner';
  END IF;

  -- Sole active owner of a live restaurant: deleting would orphan (or wipe) the restaurant.
  SELECT t.name INTO v_blocking_tenant
  FROM admin_users au
  JOIN tenants t ON t.id = au.tenant_id
  WHERE au.user_id = v_uid AND au.role = 'owner' AND t.deleted_at IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM admin_users o
      WHERE o.tenant_id = au.tenant_id AND o.user_id <> v_uid AND o.role = 'owner'
        AND o.is_active IS TRUE AND o.deleted_at IS NULL
    )
  LIMIT 1;
  IF v_blocking_tenant IS NOT NULL THEN
    RETURN 'sole_owner:' || v_blocking_tenant;
  END IF;

  -- Trace before anything is deleted (audit Q12). Same transaction: if the
  -- deletion rolls back, so does the trace.
  INSERT INTO account_deletion_log (user_id, role, tenant_id, channel)
  VALUES (v_uid, 'staff', NULL, 'ios');

  -- Leave every restaurant the way the web removes a member (delete_admin_user_atomic, else-branch).
  FOR m IN SELECT id, tenant_id FROM admin_users WHERE user_id = v_uid LOOP
    UPDATE admin_users SET created_by = NULL WHERE created_by = m.id AND tenant_id = m.tenant_id;
    UPDATE invitations SET invited_by = (
      SELECT id FROM admin_users
      WHERE tenant_id = m.tenant_id AND id <> m.id
      ORDER BY is_active DESC, (role = 'owner') DESC, created_at ASC
      LIMIT 1
    ) WHERE invited_by = m.id AND tenant_id = m.tenant_id;
    DELETE FROM admin_users WHERE id = m.id;
  END LOOP;

  -- References without ON DELETE: keep the restaurant's data, drop the link to the person.
  UPDATE menu_items SET image_uploaded_by = NULL WHERE image_uploaded_by = v_uid;
  UPDATE ai_credits_ledger SET user_id = NULL WHERE user_id = v_uid;
  DELETE FROM dish_photo_drafts WHERE created_by = v_uid;   -- the app removes their files first

  BEGIN
    DELETE FROM auth.users WHERE id = v_uid;
  EXCEPTION WHEN foreign_key_violation THEN
    RAISE EXCEPTION 'account_deletion_blocked' USING ERRCODE = 'P0001';   -- rolls everything back
  END;
  RETURN 'deleted';
END;
$$;

CREATE OR REPLACE FUNCTION "public"."delete_admin_user_atomic"("p_admin_user_id" "uuid", "p_user_id" "uuid") RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_tenant_id UUID;
  v_group_id UUID;
  tenant_members_total INT;
  user_memberships_remaining INT;
  group_tenants_remaining INT;
BEGIN
  SELECT tenant_id INTO v_tenant_id
  FROM admin_users
  WHERE id = p_admin_user_id;

  IF v_tenant_id IS NULL THEN
    RETURN FALSE;
  END IF;

  PERFORM 1 FROM tenants WHERE id = v_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM admin_users WHERE id = p_admin_user_id) THEN
    RETURN FALSE;
  END IF;

  SELECT group_id INTO v_group_id FROM tenants WHERE id = v_tenant_id;

  SELECT COUNT(*) INTO tenant_members_total
  FROM admin_users
  WHERE tenant_id = v_tenant_id;

  IF tenant_members_total <= 1 THEN
    DELETE FROM order_items
    WHERE order_id IN (SELECT id FROM orders WHERE tenant_id = v_tenant_id);

    DELETE FROM tenants WHERE id = v_tenant_id;

    IF v_group_id IS NOT NULL THEN
      SELECT COUNT(*) INTO group_tenants_remaining
      FROM tenants
      WHERE group_id = v_group_id;

      IF group_tenants_remaining = 0 THEN
        DELETE FROM restaurant_groups WHERE id = v_group_id;
      END IF;
    END IF;
  ELSE
    UPDATE admin_users SET created_by = NULL
      WHERE created_by = p_admin_user_id AND tenant_id = v_tenant_id;
    UPDATE invitations SET invited_by = (
      SELECT id FROM admin_users
      WHERE tenant_id = v_tenant_id AND id <> p_admin_user_id
      ORDER BY is_active DESC, (role = 'owner') DESC, created_at ASC
      LIMIT 1
    )
    WHERE invited_by = p_admin_user_id AND tenant_id = v_tenant_id;
    DELETE FROM admin_users WHERE id = p_admin_user_id;
  END IF;

  SELECT COUNT(*) INTO user_memberships_remaining
  FROM admin_users
  WHERE user_id = p_user_id;

  IF user_memberships_remaining = 0 THEN
    IF EXISTS (
      SELECT 1
      FROM restaurant_groups g
      JOIN tenants t ON t.group_id = g.id
      WHERE g.owner_user_id = p_user_id
    ) THEN
      RETURN FALSE;
    END IF;

    BEGIN
      DELETE FROM auth.users WHERE id = p_user_id;
      RETURN TRUE;
    EXCEPTION WHEN foreign_key_violation THEN
      RETURN FALSE;
    END;
  END IF;

  RETURN FALSE;
END;
$$;

CREATE OR REPLACE FUNCTION "public"."anonymize_closed_tenants"("p_cutoff" timestamp with time zone) RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_ids uuid[];
BEGIN
  SELECT array_agg(t.id) INTO v_ids
  FROM public.tenants t
  WHERE t.deleted_at IS NOT NULL
    AND t.deleted_at < p_cutoff
    AND t.anonymized_at IS NULL;

  IF v_ids IS NULL THEN
    RETURN 0;
  END IF;

  UPDATE public.admin_users au
  SET email = 'anonymise-' || au.id::text || '@anonymise.invalid',
      full_name = NULL,
      phone = NULL,
      ban_reason = NULL,
      is_active = false
  WHERE au.tenant_id = ANY (v_ids)
    AND NOT EXISTS (
      SELECT 1
      FROM public.admin_users sa
      WHERE sa.user_id = au.user_id
        AND (sa.is_super_admin IS TRUE OR sa.role = 'super_admin')
    );

  -- Comptes clients a credit: le nom (NOT NULL) et la description identifient des
  -- convives. Le lien avec les commandes se fait par id: les soldes et le registre
  -- des paiements ne sont pas touches.
  UPDATE public.house_accounts
  SET name = 'Compte anonymise',
      description = NULL
  WHERE tenant_id = ANY (v_ids);

  -- Le verrou de plan du module Inventaire (`enforce_inventory_entitlement`)
  -- refuserait cette ecriture pour un restaurant ferme sans droit Inventaire,
  -- et ferait echouer TOUTE la purge. Drapeau local a la transaction, lu par
  -- le verrou, retire juste apres (audit B149).
  PERFORM pg_catalog.set_config('attabl.purge_legale', 'on', true);
  UPDATE public.suppliers
  SET contact_name = NULL,
      phone = NULL,
      email = NULL,
      address = NULL,
      notes = NULL
  WHERE tenant_id = ANY (v_ids);
  PERFORM pg_catalog.set_config('attabl.purge_legale', '', true);

  DELETE FROM public.invitations WHERE tenant_id = ANY (v_ids);
  DELETE FROM public.push_subscriptions WHERE tenant_id = ANY (v_ids);
  DELETE FROM public.user_sessions WHERE tenant_id = ANY (v_ids);

  -- Entrees non financieres: tout le contenu part (la ligne reste, sans charge).
  UPDATE public.audit_log
  SET user_email = NULL,
      user_id = NULL,
      old_data = NULL,
      new_data = NULL,
      metadata = NULL
  WHERE tenant_id = ANY (v_ids)
    AND entity_type NOT IN ('order', 'coupon', 'item');

  -- Entrees financieres: les montants restent, les cles personnelles partent.
  UPDATE public.audit_log
  SET user_email = NULL,
      user_id = NULL,
      old_data = old_data - public.audit_personal_keys(),
      new_data = new_data - public.audit_personal_keys(),
      metadata = metadata - public.audit_personal_keys()
  WHERE tenant_id = ANY (v_ids)
    AND entity_type IN ('order', 'coupon', 'item');

  -- Annotations des managers sur les commandes (texte libre, ajout seul): le texte
  -- est remplace, la ligne (qui, quand) est gardee.
  UPDATE public.order_notes
  SET note = 'Note effacee'
  WHERE tenant_id = ANY (v_ids)
    AND note <> 'Note effacee';

  UPDATE public.platform_audit_log
  SET actor_email = NULL,
      target_label = NULL,
      reason = NULL,
      metadata = NULL
  WHERE tenant_id = ANY (v_ids);

  UPDATE public.tenants
  SET phone = NULL,
      address = NULL,
      anonymized_at = now()
  WHERE id = ANY (v_ids);

  RETURN array_length(v_ids, 1);
END;
$$;

CREATE OR REPLACE FUNCTION "public"."closed_tenant_auth_users"("p_cutoff" timestamp with time zone) RETURNS TABLE("auth_user_id" "uuid")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  SELECT DISTINCT au.user_id
  FROM public.admin_users au
  JOIN public.tenants t ON t.id = au.tenant_id
  WHERE t.deleted_at IS NOT NULL
    AND t.deleted_at < p_cutoff
    AND t.anonymized_at IS NULL
    AND NOT EXISTS (
      SELECT 1
      FROM public.admin_users sa
      WHERE sa.user_id = au.user_id
        AND (sa.is_super_admin IS TRUE OR sa.role = 'super_admin')
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.admin_users other
      JOIN public.tenants ot ON ot.id = other.tenant_id
      WHERE other.user_id = au.user_id
        AND ot.anonymized_at IS NULL
        AND NOT (ot.deleted_at IS NOT NULL AND ot.deleted_at < p_cutoff)
    );
$$;

CREATE OR REPLACE FUNCTION "public"."request_account_deletion"() RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return 'not_authenticated';
  end if;
  insert into account_deletion_requests (user_id, email, restaurants)
  select v_uid,
         (select email from auth.users where id = v_uid),
         coalesce((select string_agg(t.name, ', ' order by t.name)
                   from admin_users au join tenants t on t.id = au.tenant_id
                   where au.user_id = v_uid), '')
  on conflict (user_id) do nothing;

  if found then
    insert into notifications (tenant_id, user_id, type, title, body, read)
    select op.tenant_id, op.user_id, 'info', 'Demande de suppression de compte',
           r.email || case when r.restaurants <> '' then ' (' || r.restaurants || ')' else '' end
             || '. A traiter sous 30 jours : table account_deletion_requests.',
           false
    from admin_users op, account_deletion_requests r
    where r.user_id = v_uid
      and (op.is_super_admin is true or op.role = 'super_admin')
      and op.is_active is true and op.tenant_id is not null;
  end if;
  return 'requested';
end;
$$;

CREATE OR REPLACE FUNCTION "public"."provision_signup_tenant"("p_slug" "text", "p_name" "text", "p_plan" "text", "p_user_id" "uuid", "p_email" "text", "p_full_name" "text", "p_phone" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_tenant_id uuid;
  v_group_id uuid;
  v_mode text;
  v_trial_ends timestamptz;
BEGIN
  SELECT d.mode, d.trial_ends INTO v_mode, v_trial_ends FROM decide_owner_trial(p_user_id) d;

  INSERT INTO tenants (
    slug, name, subscription_plan, subscription_status, trial_ends_at, is_active, freeze_reason
  ) VALUES (
    p_slug,
    p_name,
    p_plan,
    CASE WHEN v_mode = 'none' THEN 'frozen' ELSE 'trial' END,
    v_trial_ends,
    v_mode <> 'none',
    CASE WHEN v_mode = 'none' THEN 'trial_expired' ELSE NULL END
  )
  RETURNING id INTO v_tenant_id;

  INSERT INTO restaurant_groups (owner_user_id, name)
  VALUES (p_user_id, 'Mon Groupe')
  ON CONFLICT (owner_user_id) DO UPDATE SET updated_at = now()
  RETURNING id INTO v_group_id;

  IF v_group_id IS NULL THEN
    SELECT id INTO v_group_id FROM restaurant_groups WHERE owner_user_id = p_user_id;
  END IF;

  UPDATE tenants SET group_id = v_group_id WHERE id = v_tenant_id;

  INSERT INTO admin_users (tenant_id, user_id, email, full_name, phone, role, is_active)
  VALUES (v_tenant_id, p_user_id, p_email, p_full_name, p_phone, 'owner', true);

  INSERT INTO venues (tenant_id, slug, name, name_en, type, is_active)
  VALUES (v_tenant_id, 'main', 'Salle principale', 'Main Dining', 'restaurant', true);

  RETURN jsonb_build_object(
    'tenantId', v_tenant_id,
    'slug', p_slug,
    'groupId', v_group_id,
    'trialMode', v_mode
  );
END;
$$;

CREATE OR REPLACE FUNCTION "public"."provision_group_restaurant"("p_group_id" "uuid", "p_user_id" "uuid", "p_email" "text", "p_name" "text", "p_slug" "text", "p_type" "text", "p_plan" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_tenant_id uuid;
  v_owner uuid;
  v_plan text := CASE WHEN p_plan = 'trial' THEN 'starter' ELSE p_plan END;
  v_mode text;
  v_trial_ends timestamptz;
BEGIN
  SELECT owner_user_id INTO v_owner FROM restaurant_groups WHERE id = p_group_id;
  IF v_owner IS NULL OR v_owner <> p_user_id THEN
    RAISE EXCEPTION 'group_not_owned_by_user' USING ERRCODE = '42501';
  END IF;

  SELECT d.mode, d.trial_ends INTO v_mode, v_trial_ends FROM decide_owner_trial(p_user_id) d;

  INSERT INTO tenants (
    slug, name, group_id, subscription_plan, subscription_status, trial_ends_at, is_active, freeze_reason
  ) VALUES (
    p_slug,
    p_name,
    p_group_id,
    v_plan,
    CASE WHEN v_mode = 'none' THEN 'frozen' ELSE 'trial' END,
    v_trial_ends,
    v_mode <> 'none',
    CASE WHEN v_mode = 'none' THEN 'trial_expired' ELSE NULL END
  )
  RETURNING id INTO v_tenant_id;

  INSERT INTO admin_users (tenant_id, user_id, email, full_name, role, is_active)
  VALUES (v_tenant_id, p_user_id, p_email, p_name, 'owner', true);

  INSERT INTO venues (tenant_id, slug, name, name_en, type, is_active)
  VALUES (v_tenant_id, 'main', 'Salle principale', 'Main Dining', p_type, true);

  RETURN jsonb_build_object('tenantId', v_tenant_id, 'slug', p_slug, 'trialMode', v_mode);
END;
$$;


-- 6. Colonne du jeton en clair (vide) et declencheur de compatibilite
ALTER TABLE public.invitations ADD COLUMN token text;
ALTER TABLE public.invitations ADD CONSTRAINT invitations_token_key UNIQUE (token);
CREATE INDEX idx_invitations_token ON public.invitations USING btree (token);

CREATE OR REPLACE FUNCTION "private"."invitations_empreinte_jeton"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
BEGIN
  IF NEW.token IS NOT NULL THEN
    NEW.token_hash := encode(sha256(convert_to(NEW.token, 'UTF8')), 'hex');
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.invitations_empreinte_jeton() FROM PUBLIC;
CREATE TRIGGER invitations_empreinte_jeton BEFORE INSERT OR UPDATE OF token ON public.invitations
  FOR EACH ROW EXECUTE FUNCTION private.invitations_empreinte_jeton();

-- 7. Controle : les empreintes des onze fonctions sont revenues
DO $controle$
DECLARE v_ecart text;
BEGIN
  SELECT string_agg(a.s, ', ') INTO v_ecart FROM (VALUES
    ('public.is_super_admin()', '0a98446df06b5618b2008d6e84d012f7'),
    ('public.prevent_super_admin_elevation()', '47d93cdf1696d288471aaca98d9167b3'),
    ('private.famille_siege(text[], text)', '2c313847955b721ad2dd806f8dda2b91'),
    ('private.admin_users_plafond_sieges()', '08933f2cef3c914f835f17085703224c'),
    ('public.delete_my_account()', '61cd2983099172a28938e07062a90056'),
    ('public.delete_admin_user_atomic(uuid, uuid)', '79ab4b87ae47d0e9e19c2304307cd710'),
    ('public.anonymize_closed_tenants(timestamp with time zone)', 'c4e0c6bf0d51bd0caca5d12a5666e000'),
    ('public.closed_tenant_auth_users(timestamp with time zone)', '1d62dcde483c002780ee8f5a50b4deed'),
    ('public.request_account_deletion()', 'ebc3711efd11947a15407e8fa7c13f56'),
    ('public.provision_signup_tenant(text, text, text, uuid, text, text, text)', 'af6b083f5aef66ed3ed4528178b143a7'),
    ('public.provision_group_restaurant(uuid, uuid, text, text, text, text, text)', 'b8e08558fc2fa65229bf5340a13c4085')
  ) AS a(s, e)
  WHERE (SELECT md5(prosrc) FROM pg_catalog.pg_proc WHERE oid = to_regprocedure(a.s)) IS DISTINCT FROM a.e;
  IF v_ecart IS NOT NULL THEN RAISE EXCEPTION 'retour incomplet : %', v_ecart; END IF;
END
$controle$;

-- 8. Une seule transaction du debut a la fin (audit F2).
DO $meme_transaction$
BEGIN
  IF coalesce(current_setting('attabl.retour_mig5_xact', true), '') <> pg_catalog.txid_current()::text THEN
    RAISE EXCEPTION 'retour annule : le fichier n''a pas tourne dans une seule transaction (pooler en mode transaction ?). Relancer par connexion directe avec --single-transaction.';
  END IF;
END
$meme_transaction$;
