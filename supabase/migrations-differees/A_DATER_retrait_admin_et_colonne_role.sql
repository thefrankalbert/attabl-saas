-- ===========================================================================
-- MIGRATION DIFFEREE (fin du lot 4, PR C). NE PAS DEPLACER dans
-- supabase/migrations/ avant que ses prealables soient tous remplis. Ce dossier
-- n'est lu par AUCUN outil de migration. Le nom du fichier ne porte pas
-- d'horodatage : il recoit le sien le jour ou il est deplace, SUPERIEUR a tout
-- numero present sur origin/main ce jour-la (et au marqueur de schema.sql).
-- Le test pgTAP roles_lot4_mig5.test.sql l'applique dans sa propre transaction
-- (annulee a la fin) : pas de BEGIN/COMMIT ici.
-- Appliquer avec : psql "$URL" -X -v ON_ERROR_STOP=1 --single-transaction -f <fichier>
-- par une connexion DIRECTE (db.<ref>.supabase.co:5432) ou le pooler en mode
-- SESSION (port 5432). JAMAIS le pooler en mode transaction (port 6543) sans
-- --single-transaction : chaque instruction y part sur une connexion
-- differente (audit F2). La garde ci-dessous le verifie.
-- ===========================================================================
--
-- MIG5 (regeneree le 2026-12-05 depuis les corps STOCKES de supabase/schema.sql,
-- marqueur 20261205170000) : retrait du role `admin` et des colonnes
-- `admin_users.role`, `invitations.role`, puis du jeton en clair
-- `invitations.token` (remplace par `token_hash` au lot 4 A).
--
-- ECARTS AVEC LA VERSION DU 2026-11-28 (qui etait devenue DANGEREUSE) :
--   - is_super_admin : la version precedente remplacait l'exigence aal2 stricte
--     par mfa_satisfait() (aal2 seulement si un facteur existe). Corps actuel
--     garde, seul le predicat `role` part.
--   - delete_my_account : corps K7.13 / suppression versionnee garde (trace
--     account_deletion_log comprise ; `account_deletion_log.role` est une AUTRE
--     table, gardee).
--   - accept_invitation_membership : n'est PLUS redefinie. Elle ne lit plus
--     `role` depuis le lot 4 A ; l'ancienne version aurait retire le controle de
--     l'invitant (M7) et le filtre `canal = 'email'`.
--   - `role = 'admin'` n'est plus reecrit en 'manager' avant la suppression :
--     le declencheur de synchronisation aurait recopie `postes` depuis `role`.
--   - Garde du code servi (aucune lecture de `role` ni de `token`), garde par
--     dependances (pg_depend), garde de transaction, delai de verrou, retrait
--     du jeton en clair.
--   - v2 (relecture du 2026-12-05) : une ligne de plateforme REVOQUEE
--     (is_active = false ou deleted_at pose) reste valide sans poste ni drapeau
--     (H1) ; le drapeau n'est pose que sur les lignes VIVANTES (H2) ; plus de
--     dependance a L3-B (constat F4 de l'audit du lot 4 : L3-B ne touche que
--     refuser_argent_sans_orders_pay, sans rapport avec `role`).
--   - v3 (audits de la PR #570, 2026-12-05) :
--       * etape 1 : MIG5 ne POSE plus jamais le drapeau. Une ligne
--         `role = 'super_admin'` vivante sans drapeau fait REFUSER la migration,
--         avec la liste des lignes : un humain tranche (audit securite M2,
--         une ligne revoquee puis reactivee par une equipe redeviendrait sinon
--         super administrateur) ;
--       * garde de transaction : refus par EXCEPTION (arret net sous
--         ON_ERROR_STOP, quel que soit le chemin reseau) et controle final que
--         tout le fichier a tourne dans la MEME transaction (audit F2) ;
--       * `search_path` des fonctions reposees : `public, pg_temp` (audit F4) ;
--       * regeneree apres la fusion de main (#569) : prevent_super_admin_elevation
--         repart du corps B116 (deja filtre is_active / deleted_at, search_path
--         vide, audit F4), et le plafond de sieges B75 (famille_siege,
--         admin_users_plafond_sieges) ne lit plus `role` ; 11 corps gardes.
--
-- PREALABLES, tous requis (verifies par existence, jamais par le suivi) :
--   1. MIG4 appliquee (garde 0.a).
--   2. Code de la PR C fusionne ET servi depuis 72 h au moins ; lot 4 A servi
--      depuis 24 h au moins (plus aucun lien `?token=` valable).
--   3. Le test src/__tests__/garde-role-retire.test.ts vert sur le commit servi,
--      et le pre-vol de production (supabase/migrations-differees/preflight-mig5.sql) passe le jour meme.
--   4. Sauvegarde de production (procedure du depot) ET accord ecrit.
--
-- RETOUR ARRIERE : supabase/retour-arriere/A_DATER_retrait_admin_et_colonne_role.sql
-- (colonnes recreees et recalculees depuis `postes` ; les jetons en clair ne
-- sont PAS restaures, ils sont inutiles depuis le lot 4 A). Dernier recours :
-- la sauvegarde.

-- ---------------------------------------------------------------------------
-- Garde de transaction (relecture M2, audit F2) et delai de verrou (M3).
-- Hors bloc de transaction (psql sans --single-transaction, autocommit),
-- SET LOCAL est sans effet. La garde leve alors une EXCEPTION : sous
-- ON_ERROR_STOP (obligatoire), psql s'arrete sur la premiere instruction, par
-- connexion directe comme par n'importe quel pooler. Sans ON_ERROR_STOP, elle
-- passe en plus la SESSION en lecture seule (efficace en connexion directe).
-- L'identifiant de la transaction est note ici et compare a la fin du fichier
-- (section 8) : toute instruction partie dans une autre transaction fait
-- annuler l'ensemble.
-- ---------------------------------------------------------------------------
SET LOCAL attabl.mig5_en_transaction = 'on';
-- Deux blocs : une EXCEPTION annulerait aussi le passage en lecture seule
-- fait dans le meme bloc. Le premier pose la lecture seule (et reussit), le
-- second leve l'exception.
DO $transaction$
BEGIN
  IF coalesce(current_setting('attabl.mig5_en_transaction', true), '') <> 'on' THEN
    PERFORM pg_catalog.set_config('default_transaction_read_only', 'on', false);
    RAISE WARNING 'REFUS : hors transaction, session passee en lecture seule, rien ne sera applique.';
  END IF;
END
$transaction$;
DO $transaction_refus$
BEGIN
  IF coalesce(current_setting('attabl.mig5_en_transaction', true), '') <> 'on' THEN
    RAISE EXCEPTION 'REFUS : fichier a appliquer en UNE transaction (psql -v ON_ERROR_STOP=1 --single-transaction, connexion directe ou pooler en mode session). Rien n''est applique.';
  END IF;
  PERFORM pg_catalog.set_config('attabl.mig5_xact', pg_catalog.txid_current()::text, true);
END
$transaction_refus$;
-- Une requete longue sur admin_users ne doit pas faire s'empiler toutes les
-- autres derriere MIG5 : on abandonne apres 5 s (relancer plus tard).
SET LOCAL lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 0. Gardes
-- ---------------------------------------------------------------------------
DO $garde$
DECLARE
  v_ecart text;
BEGIN
  -- 0.a MIG4
  IF to_regclass('public.role_permissions') IS NOT NULL THEN
    RAISE EXCEPTION 'MIG5 refusee : MIG4 (contraction) n''est pas appliquee';
  END IF;
  -- 0.c Empreinte obligatoire avant de retirer le jeton en clair.
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint
                  WHERE conrelid = 'public.invitations'::regclass
                    AND conname = 'invitations_jeton_present' AND convalidated) THEN
    RAISE EXCEPTION 'MIG5 refusee : contrainte invitations_jeton_present absente ou non validee';
  END IF;
  -- 0.d Corps en place = corps lus le 2026-12-05 (B75 et B116 compris).
  SELECT string_agg(a.signature, ', ') INTO v_ecart
  FROM (VALUES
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
  ) AS a(signature, empreinte)
  WHERE (SELECT md5(p.prosrc) FROM pg_catalog.pg_proc AS p
          WHERE p.oid = to_regprocedure(a.signature)) IS DISTINCT FROM a.empreinte;
  IF v_ecart IS NOT NULL THEN
    RAISE EXCEPTION 'MIG5 refusee : fonction(s) modifiee(s) depuis le 2026-12-05 (%). Regenerer.', v_ecart;
  END IF;
  -- 0.e Aucune AUTRE fonction ne lit `role` ni `token` (ensembles exacts attendus).
  SELECT string_agg(p.oid::regprocedure::text, ', ') INTO v_ecart
  FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
  WHERE n.nspname IN ('public', 'private')
    AND regexp_replace(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'),
          '(request\.jwt\.claim\.role|auth\.role\(\)|''role''|account_deletion_log \(user_id, role,)', '', 'gi') ~* '\mrole\M'
    AND p.oid::regprocedure::text NOT IN (
      'private.sync_postes_admin_users()', 'private.sync_postes_invitations()',
      'private.admin_users_plafond_sieges()', 'is_super_admin()', 'prevent_super_admin_elevation()', 'delete_my_account()',
      'delete_admin_user_atomic(uuid,uuid)', 'anonymize_closed_tenants(timestamp with time zone)',
      'closed_tenant_auth_users(timestamp with time zone)', 'request_account_deletion()',
      'provision_signup_tenant(text,text,text,uuid,text,text,text)',
      'provision_group_restaurant(uuid,uuid,text,text,text,text,text)');
  IF v_ecart IS NOT NULL THEN
    RAISE EXCEPTION 'MIG5 refusee : fonction(s) inattendue(s) lisant role : %', v_ecart;
  END IF;
  SELECT string_agg(p.oid::regprocedure::text, ', ') INTO v_ecart
  FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
  WHERE n.nspname IN ('public', 'private')
    AND regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~* '\mtoken\M'
    AND p.oid::regprocedure::text <> 'private.invitations_empreinte_jeton()';
  IF v_ecart IS NOT NULL THEN
    RAISE EXCEPTION 'MIG5 refusee : fonction(s) inattendue(s) lisant token : %', v_ecart;
  END IF;
  -- 0.f Aucune dependance inattendue sur les colonnes retirees (vues, politiques...).
  SELECT string_agg(pg_describe_object(d.classid, d.objid, d.objsubid), ', ') INTO v_ecart
  FROM pg_catalog.pg_depend AS d
  JOIN pg_catalog.pg_attribute AS a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid
  WHERE d.refclassid = 'pg_catalog.pg_class'::regclass
    AND ((a.attrelid = 'public.admin_users'::regclass AND a.attname = 'role')
      OR (a.attrelid = 'public.invitations'::regclass AND a.attname IN ('role', 'token')))
    AND pg_describe_object(d.classid, d.objid, d.objsubid) NOT IN (
      'constraint admin_users_postes_non_vide on table admin_users',
      'constraint admin_users_role_check on table admin_users',
      'policy Block super_admin escalation by non-super-admins on table admin_users',
      'constraint invitations_role_check on table invitations',
      'constraint invitations_token_key on table invitations',
      'index idx_invitations_token',
      'trigger invitations_empreinte_jeton on table invitations');
  IF v_ecart IS NOT NULL THEN
    RAISE EXCEPTION 'MIG5 refusee : objet(s) dependant(s) inattendu(s) : %', v_ecart;
  END IF;
END
$garde$;

-- ---------------------------------------------------------------------------
-- 1. Donnees : le drapeau de plateforme ; controle de la projection
-- ---------------------------------------------------------------------------
-- v3 (audit securite PR #570 M2) : MIG5 ne pose JAMAIS le drapeau. Une ligne
-- `role = 'super_admin'` VIVANTE sans drapeau peut etre une ligne revoquee
-- puis reactivee par l'equipe du restaurant qui l'heberge : la promouvoir
-- rendrait la plateforme a un operateur revoque. On REFUSE avec la liste des
-- lignes ; un humain tranche (drapeau pose par scripts/manage-super-admin.js,
-- ou ligne revoquee de nouveau), puis on relance. Mesure de production du
-- 2026-12-05 : 0 ligne dans ce cas. Une ligne de plateforme revoquee
-- (is_active = false ou deleted_at pose) garde son drapeau a false ; la
-- contrainte de la section 5 l'autorise sans poste (H1).
DO $plateforme$
DECLARE
  v_lignes text;
BEGIN
  SELECT string_agg(format('%s (%s, actif=%s, supprime=%s, drapeau=%s)', a.id, a.email,
                           a.is_active, a.deleted_at IS NOT NULL, coalesce(a.is_super_admin::text, 'null')),
                    '; ' ORDER BY a.id)
    INTO v_lignes
    FROM public.admin_users AS a
   WHERE a.role = 'super_admin' AND a.is_super_admin IS NOT TRUE
     AND a.is_active IS TRUE AND a.deleted_at IS NULL;
  IF v_lignes IS NOT NULL THEN
    RAISE EXCEPTION 'MIG5 refusee : ligne(s) super_admin vivante(s) sans drapeau, MIG5 ne les promeut pas : %. Decider pour chacune (drapeau par scripts/manage-super-admin.js ou nouvelle revocation), puis relancer.', v_lignes;
  END IF;
END
$plateforme$;

DO $controle$
DECLARE
  v_ecart int;
BEGIN
  -- Aucune information ne doit vivre seulement dans `role`.
  SELECT count(*) INTO v_ecart FROM public.admin_users AS a
   WHERE a.role NOT IN ('super_admin', 'admin')
     AND a.role IS DISTINCT FROM private.role_depuis_postes(a.postes);
  IF v_ecart > 0 THEN
    RAISE EXCEPTION 'MIG5 refusee : % ligne(s) admin_users dont le role ne correspond pas aux postes', v_ecart;
  END IF;
  -- L'ancien `admin` est un gerant (MIG1 lui a donne {manager}, MIG4 a retire billing.manage).
  SELECT count(*) INTO v_ecart FROM public.admin_users AS a
   WHERE a.role = 'admin' AND NOT ('manager' = ANY (a.postes));
  IF v_ecart > 0 THEN
    RAISE EXCEPTION 'MIG5 refusee : % ligne(s) admin sans le poste manager', v_ecart;
  END IF;
  SELECT count(*) INTO v_ecart FROM public.admin_users AS a
   WHERE a.role = 'super_admin'
     AND (cardinality(a.postes) > 0
          OR (a.is_super_admin IS NOT TRUE AND a.is_active IS TRUE AND a.deleted_at IS NULL));
  IF v_ecart > 0 THEN
    RAISE EXCEPTION 'MIG5 refusee : % ligne(s) super_admin vivante(s) sans drapeau ou portant des postes', v_ecart;
  END IF;
  SELECT count(*) INTO v_ecart FROM public.invitations AS i
   WHERE (i.role = 'admin' AND NOT ('manager' = ANY (i.postes)))
      OR (i.role <> 'admin' AND i.role IS DISTINCT FROM private.role_depuis_postes(i.postes));
  IF v_ecart > 0 THEN
    RAISE EXCEPTION 'MIG5 refusee : % invitation(s) dont le role ne correspond pas aux postes', v_ecart;
  END IF;
  -- Chaque restaurant vivant garde au moins un proprietaire actif (aucun acces perdu).
  SELECT count(*) INTO v_ecart FROM public.tenants AS t
   WHERE t.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.admin_users AS o
                      WHERE o.tenant_id = t.id AND 'owner' = ANY (o.postes)
                        AND o.is_active IS TRUE AND o.deleted_at IS NULL);
  IF v_ecart > 0 THEN
    RAISE WARNING 'MIG5 : % restaurant(s) vivant(s) sans proprietaire actif (etat anterieur, non cree par MIG5)', v_ecart;
  END IF;
END
$controle$;

-- ---------------------------------------------------------------------------
-- 2. Fonctions qui lisaient `role` : corps STOCKES du 2026-12-05, seules les
--    lignes `role` changent (pg_dump, identifiants entre guillemets).
--    CREATE OR REPLACE garde proprietaire et droits (K7.13 : delete_my_account
--    reste non executable par authenticated).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION "public"."is_super_admin"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
  SELECT coalesce((SELECT auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    AND EXISTS (
      SELECT 1 FROM admin_users
      WHERE user_id = auth.uid()
        AND is_super_admin IS TRUE
        AND COALESCE(is_active, true)
        AND deleted_at IS NULL
    );
$$;

-- prevent_super_admin_elevation : corps de B116 (20261205190100), seules les
-- clauses `role` partent (le drapeau seul porte la qualite de plateforme).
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
    IF (NEW.is_super_admin = true) IS NOT TRUE THEN
      RETURN NEW;
    END IF;
  ELSIF OLD.is_super_admin IS NOT DISTINCT FROM NEW.is_super_admin THEN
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
  IF NEW.is_super_admin = true AND OLD.is_super_admin IS DISTINCT FROM true
     AND NOT caller_is_super_admin THEN
    RAISE EXCEPTION
      'Only super_admin users can grant super_admin privileges'
      USING ERRCODE = '42501';
  END IF;

  -- Retrait.
  IF OLD.is_super_admin = true AND NEW.is_super_admin IS DISTINCT FROM true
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
  'Blocks callers that are not an ACTIVE, non deleted super_admin from seeding, granting or revoking super_admin (is_super_admin) on admin_users. service_role (request.jwt.claims role, or legacy request.jwt.claim.role) bypasses. B116, 20261205190100 ; MIG5 sans role.';

-- Plafond de sieges (B75, 20261205190000) : la famille de siege ne lit plus
-- `role`. Nouvelle signature (drapeau a la place de `role`), puis l'ancienne
-- est supprimee ; le declencheur zz_admin_users_plafond_sieges garde sa
-- fonction (CREATE OR REPLACE conserve l'OID).
-- Famille de siege sans `role` : miroir de isAdminSeat (proprietaire) et de
-- canAddStaff (tout autre membre, hors drapeau de plateforme) du code de la
-- PR C. L'ancien `admin` (postes {manager}) compte au personnel (decision G.a).
CREATE FUNCTION private.famille_siege(p_postes text[], p_is_super_admin boolean)
RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE
    WHEN 'owner' = ANY (coalesce(p_postes, '{}'::text[])) THEN 'admin'
    WHEN p_is_super_admin IS TRUE THEN NULL
    ELSE 'staff'
  END;
$$;
REVOKE ALL ON FUNCTION private.famille_siege(text[], boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.admin_users_plafond_sieges()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_famille  text := private.famille_siege(NEW.postes, NEW.is_super_admin);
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
     AND private.famille_siege(OLD.postes, OLD.is_super_admin) IS NOT DISTINCT FROM v_famille THEN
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
     AND private.famille_siege(a.postes, a.is_super_admin) = v_famille;

  IF v_count > v_max THEN
    RAISE EXCEPTION 'Seat limit reached (%) for plan %', v_famille, v_plan
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION private.admin_users_plafond_sieges() FROM PUBLIC, anon, authenticated;
DROP FUNCTION private.famille_siege(text[], text);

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
  IF EXISTS (SELECT 1 FROM admin_users WHERE user_id = v_uid AND is_super_admin IS TRUE) THEN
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
  WHERE au.user_id = v_uid AND 'owner' = ANY (au.postes) AND t.deleted_at IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM admin_users o
      WHERE o.tenant_id = au.tenant_id AND o.user_id <> v_uid AND 'owner' = ANY (o.postes)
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
      ORDER BY is_active DESC, ('owner' = ANY (postes)) DESC, created_at ASC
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
      ORDER BY is_active DESC, ('owner' = ANY (postes)) DESC, created_at ASC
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
        AND sa.is_super_admin IS TRUE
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
        AND sa.is_super_admin IS TRUE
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
      and op.is_super_admin is true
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

  INSERT INTO admin_users (tenant_id, user_id, email, full_name, phone, postes, is_active)
  VALUES (v_tenant_id, p_user_id, p_email, p_full_name, p_phone, ARRAY['owner'], true);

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

  INSERT INTO admin_users (tenant_id, user_id, email, full_name, postes, is_active)
  VALUES (v_tenant_id, p_user_id, p_email, p_name, ARRAY['owner'], true);

  INSERT INTO venues (tenant_id, slug, name, name_en, type, is_active)
  VALUES (v_tenant_id, 'main', 'Salle principale', 'Main Dining', p_type, true);

  RETURN jsonb_build_object('tenantId', v_tenant_id, 'slug', p_slug, 'trialMode', v_mode);
END;
$$;


-- ---------------------------------------------------------------------------
-- 3. Politique restrictive : meme texte, sans `role`
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Block super_admin escalation by non-super-admins" ON public.admin_users;
CREATE POLICY "Block super_admin escalation by non-super-admins"
  ON public.admin_users
  AS RESTRICTIVE
  USING (
    (COALESCE(is_super_admin, false) = false)
    OR public.is_super_admin()
    OR (user_id = (SELECT auth.uid()))
  )
  WITH CHECK (
    (COALESCE(is_super_admin, false) = false)
    OR public.is_super_admin()
  );

-- ---------------------------------------------------------------------------
-- 4. Declencheurs : plus de synchronisation, seulement la normalisation
--    (sans elle, `{waiter, waiter}` redeviendrait possible)
-- ---------------------------------------------------------------------------
DROP TRIGGER IF EXISTS aa_admin_users_sync_postes ON public.admin_users;
DROP TRIGGER IF EXISTS aa_invitations_sync_postes ON public.invitations;
DROP FUNCTION IF EXISTS private.sync_postes_admin_users();
DROP FUNCTION IF EXISTS private.sync_postes_invitations();

CREATE OR REPLACE FUNCTION private.normaliser_postes() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  NEW.postes := private.postes_normalises(NEW.postes);
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.normaliser_postes() FROM PUBLIC, anon, authenticated, service_role;

-- Meme prefixe `aa_` : passe avant garder_proprietaire_trg et prevent_super_admin_elevation_trg.
CREATE TRIGGER aa_admin_users_normaliser_postes BEFORE INSERT OR UPDATE OF postes ON public.admin_users
  FOR EACH ROW EXECUTE FUNCTION private.normaliser_postes();
CREATE TRIGGER aa_invitations_normaliser_postes BEFORE INSERT OR UPDATE OF postes ON public.invitations
  FOR EACH ROW EXECUTE FUNCTION private.normaliser_postes();

-- ---------------------------------------------------------------------------
-- 5. Contrainte qui citait `role` (sinon supprimee EN SILENCE avec la colonne),
--    puis les colonnes `role`
-- ---------------------------------------------------------------------------
ALTER TABLE public.admin_users DROP CONSTRAINT IF EXISTS admin_users_postes_non_vide;
-- Une ligne sans poste est soit une ligne de plateforme (drapeau), soit une
-- ligne de plateforme REVOQUEE par scripts/lib/super-admin-ops.cjs
-- (is_super_admin = false, is_active = false) ou supprimee en douceur (H1).
-- Avant MIG5 la clause `role = 'super_admin'` couvrait ce dernier cas.
ALTER TABLE public.admin_users ADD CONSTRAINT admin_users_postes_non_vide CHECK (
  cardinality(postes) >= 1 OR is_super_admin IS TRUE
  OR is_active IS FALSE OR deleted_at IS NOT NULL);

-- Sans CASCADE : un objet inattendu qui lirait encore `role` annule tout.
ALTER TABLE public.admin_users DROP COLUMN role;
ALTER TABLE public.invitations DROP COLUMN role;

DROP FUNCTION private.postes_depuis_role(text);
DROP FUNCTION private.role_depuis_postes(text[]);

-- ---------------------------------------------------------------------------
-- 6. Jeton d'invitation en clair (remplace par token_hash au lot 4 A)
-- ---------------------------------------------------------------------------
DROP TRIGGER invitations_empreinte_jeton ON public.invitations;
DROP FUNCTION private.invitations_empreinte_jeton();
-- invitations_token_key et idx_invitations_token partent avec la colonne.
ALTER TABLE public.invitations DROP COLUMN token;

-- ---------------------------------------------------------------------------
-- 7. Balayage : plus rien ne cite `role` ni les objets supprimes
-- ---------------------------------------------------------------------------
DO $balayage$
DECLARE
  v_reste text;
BEGIN
  SELECT string_agg(p.oid::regprocedure::text, ', ') INTO v_reste
  FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
  WHERE n.nspname IN ('public', 'private')
    AND (p.prosrc ~ '(postes_depuis_role|role_depuis_postes|sync_postes_|invitations_empreinte_jeton)'
      OR regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~* '\mtoken\M'
      OR regexp_replace(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'),
           '(request\.jwt\.claim\.role|auth\.role\(\)|''role''|account_deletion_log \(user_id, role,)', '', 'gi') ~* '\mrole\M');
  IF v_reste IS NOT NULL THEN
    RAISE EXCEPTION 'MIG5 annulee : fonction(s) citant encore role, token ou un objet supprime : %', v_reste;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public'
                AND ((table_name = 'admin_users' AND column_name = 'role')
                  OR (table_name = 'invitations' AND column_name IN ('role', 'token')))) THEN
    RAISE EXCEPTION 'MIG5 annulee : colonne encore presente';
  END IF;
END
$balayage$;

-- ---------------------------------------------------------------------------
-- 8. Une seule transaction du debut a la fin (audit F2). Si une instruction
--    est partie sur une autre connexion (pooler en mode transaction), le
--    reglage note par la garde n'est plus la ou l'identifiant differe :
--    l'ensemble de la transaction courante est annule.
-- ---------------------------------------------------------------------------
DO $meme_transaction$
BEGIN
  IF coalesce(current_setting('attabl.mig5_xact', true), '') <> pg_catalog.txid_current()::text THEN
    RAISE EXCEPTION 'MIG5 annulee : le fichier n''a pas tourne dans une seule transaction (pooler en mode transaction ?). Relancer par connexion directe avec --single-transaction.';
  END IF;
END
$meme_transaction$;
