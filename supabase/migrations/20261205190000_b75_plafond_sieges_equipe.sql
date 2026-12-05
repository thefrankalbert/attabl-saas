-- B75 (revue ligne par ligne, rapport L077) : plafond de sieges d'equipe
-- (`maxAdmins`, `maxStaff`) garde EN BASE, sous verrou par restaurant.
--
-- LE DEFAUT. `canAddAdmin` / `canAddStaff` (src/services/plan-enforcement.service.ts)
-- COMPTENT puis l'appelant INSERE, sans verrou. Deux ajouts simultanes lisent
-- le meme compte et passent tous les deux : la formule est depassee d'une
-- place. Aucun chemin n'etait ferme en base :
--   - accept_invitation_membership et accept_link_invitation (lot 4 A,
--     20261205150000) verrouillent la ligne `invitations` (FOR UPDATE), pas le
--     restaurant, et ne recomptent pas les sieges ;
--   - actionUpdateAdminUser (reactivation, changement de famille de siege),
--     unbanAdminUser et restoreAdminUser ecrivent par le client service_role
--     sans verrou ;
--   - provision_signup_tenant, provision_group_restaurant et
--     signup.service.ts creent le proprietaire d'un restaurant NEUF (1 siege).
--
-- LA GARDE. Un declencheur AFTER INSERT OR UPDATE sur admin_users, sur le
-- modele de enforce_venue_plan_limit (20260717120000, 20261124150800) :
--   1. il ne fait rien si la ligne ne PREND pas de siege. Un siege est pris
--      quand la ligne devient active et vivante (insertion, reactivation,
--      restauration), change de restaurant, ou change de famille de siege en
--      restant active (meme regle que `takesNewSeat` dans
--      src/app/actions/admin.ts) ;
--   2. sinon il prend un verrou transactionnel par restaurant
--      (pg_advisory_xact_lock), puis RECOMPTE. AFTER et non BEFORE : le compte
--      voit la ligne qui vient d'etre ecrite (et ses soeurs d'une meme
--      instruction), d'ou la comparaison stricte `>`. Le second ajout
--      concurrent attend le verrou, puis son compte (nouvel instantane a chaque
--      requete en READ COMMITTED) voit le premier : il est refuse.
--
-- PARITE avec le code (a garder alignee) :
--   - plan effectif : public.tenant_effective_plan (copie de getEffectivePlan) ;
--   - limites (src/lib/plans/features.ts) : maxAdmins starter 1, pro 2 ;
--     maxStaff starter 5, pro 15 ; business et enterprise illimites ;
--   - famille de siege (isAdminSeat, MANAGER_SEAT = 'staff') : siege
--     d'administrateur = poste `owner` ou ancien `role` = 'admin' ; siege de
--     personnel = tout autre membre sauf `role` = 'super_admin' (exclu des deux
--     comptes, comme dans canAddStaff).
--
-- QUI EST CONCERNE. Toute ecriture qui passe par PostgREST, donc porteuse d'un
-- jeton (`request.jwt.claims` ou l'ancien `request.jwt.claim.role`) : le code
-- applicatif (service_role) et les RPC appelees par un utilisateur. Une
-- session SANS jeton (migration lancee par psql en role postgres, operation de
-- maintenance) n'est PAS bornee : une reprise de donnees qui reprojette `role`
-- depuis `postes` ne doit pas echouer sur un restaurant deja au-dessus de sa
-- formule (essai expire avec 8 membres, par exemple). Aucun appelant
-- applicatif n'ecrit sans jeton.
--
-- CE QUI CHANGE POUR L'UTILISATEUR. Rien dans le cas normal : le code refuse
-- deja avec son message avant d'ecrire. La base ne refuse que le perdant d'une
-- course, ou un chemin qui ne controlait pas le quota : le deblocage et la
-- restauration par la PLATEFORME (unbanAdminUser, restoreAdminUser) sont
-- desormais refuses si le restaurant a rempli la place entre-temps (erreur
-- generique de la console ; passer le restaurant a la formule superieure ou
-- desactiver un membre, puis recommencer). Un restaurant DEJA au-dessus de sa
-- formule n'est pas touche : seules les nouvelles prises de siege sont
-- refusees, jamais une mise a jour qui n'en prend pas.
--
-- Ne retire aucun acces. Rejouable : CREATE OR REPLACE, DROP TRIGGER IF EXISTS.
-- Retour arriere : supabase/retour-arriere/20261205190000_b75_plafond_sieges_equipe.sql

BEGIN;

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

DROP TRIGGER IF EXISTS zz_admin_users_plafond_sieges ON public.admin_users;
CREATE TRIGGER zz_admin_users_plafond_sieges
  AFTER INSERT OR UPDATE ON public.admin_users
  FOR EACH ROW EXECUTE FUNCTION private.admin_users_plafond_sieges();

COMMIT;
