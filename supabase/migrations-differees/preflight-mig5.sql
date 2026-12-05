-- Pre-vol de production de MIG5 (relecture M4). LECTURE SEULE : la transaction
-- est en READ ONLY et se termine par ROLLBACK. A passer DES MAINTENANT, puis
-- le jour J juste avant d'appliquer. Chaque ligne rend `nom | valeur | attendu`.
--   psql "$DATABASE_URL" -X -A -F ' | ' -f supabase/migrations-differees/preflight-mig5.sql
BEGIN TRANSACTION READ ONLY;

-- 1. Empreintes des 9 corps gardes par MIG5 (garde 0.d).
SELECT 'md5 ' || a.s AS nom, md5(p.prosrc) AS valeur, a.e AS attendu
  FROM (VALUES
    ('public.is_super_admin()', '0a98446df06b5618b2008d6e84d012f7'),
    ('public.prevent_super_admin_elevation()', '9ce1c117f1e7d19f51b0cc2a25addf79'),
    ('public.delete_my_account()', '61cd2983099172a28938e07062a90056'),
    ('public.delete_admin_user_atomic(uuid, uuid)', '79ab4b87ae47d0e9e19c2304307cd710'),
    ('public.anonymize_closed_tenants(timestamp with time zone)', 'c4e0c6bf0d51bd0caca5d12a5666e000'),
    ('public.closed_tenant_auth_users(timestamp with time zone)', '1d62dcde483c002780ee8f5a50b4deed'),
    ('public.request_account_deletion()', 'ebc3711efd11947a15407e8fa7c13f56'),
    ('public.provision_signup_tenant(text, text, text, uuid, text, text, text)', 'af6b083f5aef66ed3ed4528178b143a7'),
    ('public.provision_group_restaurant(uuid, uuid, text, text, text, text, text)', 'b8e08558fc2fa65229bf5340a13c4085'),
    -- Hors garde, pour savoir si le lot 4 A est bien le corps en place :
    ('public.accept_invitation_membership(uuid, uuid, text)', '360d0f0d48df797fb9c6175a55d96e57')
  ) AS a(s, e)
  LEFT JOIN pg_catalog.pg_proc AS p ON p.oid = to_regprocedure(a.s);

-- 2. Fonctions qui lisent `role` / `token` (gardes 0.e) : attendu 11 et 1.
SELECT 'fonctions lisant role' AS nom, count(*)::text AS valeur, '11' AS attendu
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname IN ('public', 'private')
   AND regexp_replace(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'),
         '(request\.jwt\.claim\.role|auth\.role\(\)|''role''|account_deletion_log \(user_id, role,)', '', 'gi') ~* '\mrole\M';
SELECT 'fonctions lisant token', count(*)::text, '1 (invitations_empreinte_jeton)'
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname IN ('public', 'private')
   AND regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~* '\mtoken\M';
SELECT 'politiques citant role', count(*)::text, '1'
  FROM pg_catalog.pg_policies
 WHERE regexp_replace(coalesce(qual, '') || ' ' || coalesce(with_check, ''),
         'auth\.role\(\)\s+AS\s+role', '', 'gi') ~* '\mrole\M';

-- 3. Dependances sur les colonnes retirees (garde 0.f) : attendu 7 objets.
SELECT 'dependances role/token', count(DISTINCT pg_describe_object(d.classid, d.objid, d.objsubid))::text, '7'
  FROM pg_catalog.pg_depend d
  JOIN pg_catalog.pg_attribute a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid
 WHERE d.refclassid = 'pg_catalog.pg_class'::regclass
   AND ((a.attrelid = 'public.admin_users'::regclass AND a.attname = 'role')
     OR (a.attrelid = 'public.invitations'::regclass AND a.attname IN ('role', 'token')));

-- 4. Contrainte d'empreinte (garde 0.c).
SELECT 'invitations_jeton_present validee', coalesce(bool_or(convalidated)::text, 'absente'), 'true'
  FROM pg_catalog.pg_constraint
 WHERE conrelid = 'public.invitations'::regclass AND conname = 'invitations_jeton_present';

-- 5. Lignes de plateforme (H2).
SELECT 'super_admin vivant sans drapeau (C0 si > 0)', count(*)::text, '0'
  FROM public.admin_users
 WHERE role = 'super_admin' AND is_super_admin IS NOT TRUE AND is_active IS TRUE AND deleted_at IS NULL;
SELECT 'super_admin revoque (drapeau faux, garde faux)', count(*)::text, 'information'
  FROM public.admin_users
 WHERE role = 'super_admin' AND is_super_admin IS NOT TRUE AND (is_active IS NOT TRUE OR deleted_at IS NOT NULL);
SELECT 'super_admin portant des postes', count(*)::text, '0'
  FROM public.admin_users WHERE role = 'super_admin' AND cardinality(postes) > 0;
SELECT 'drapeau is_super_admin pose', count(*)::text, 'information'
  FROM public.admin_users WHERE is_super_admin IS TRUE;

-- 6. Anciens administrateurs (la ligne mesuree le 2026-12-05) : chacun doit
--    porter exactement {manager}. Detail ligne par ligne.
SELECT 'admin ' || id::text, postes::text || ' actif=' || coalesce(is_active::text, 'null')
         || ' supprime=' || (deleted_at IS NOT NULL)::text
         || ' reglage=' || coalesce(permission_overrides::text, 'null'),
       '{manager}'
  FROM public.admin_users WHERE role = 'admin';
SELECT 'invitations admin sans manager', count(*)::text, '0'
  FROM public.invitations WHERE role = 'admin' AND NOT ('manager' = ANY (postes));

-- 7. Projection role <-> postes (controle bloquant de l'etape 1).
SELECT 'admin_users role <> projection', count(*)::text, '0'
  FROM public.admin_users
 WHERE role NOT IN ('super_admin', 'admin') AND role IS DISTINCT FROM private.role_depuis_postes(postes);
SELECT 'invitations role <> projection', count(*)::text, '0'
  FROM public.invitations
 WHERE role <> 'admin' AND role IS DISTINCT FROM private.role_depuis_postes(postes);

-- 8. Lignes sans poste qui violeraient la nouvelle contrainte (H1) : attendu 0.
SELECT 'sans poste, actif, sans drapeau (hors role super_admin)', count(*)::text, '0'
  FROM public.admin_users
 WHERE cardinality(postes) = 0 AND is_super_admin IS NOT TRUE
   AND is_active IS NOT FALSE AND deleted_at IS NULL AND role <> 'super_admin';

-- 9. Restaurants vivants sans proprietaire actif (avertissement de MIG5).
SELECT 'restaurants vivants sans proprietaire actif', count(*)::text, '0 (sinon etat anterieur a expliquer)'
  FROM public.tenants t
 WHERE t.deleted_at IS NULL
   AND NOT EXISTS (SELECT 1 FROM public.admin_users o
                    WHERE o.tenant_id = t.id AND 'owner' = ANY (o.postes)
                      AND o.is_active IS TRUE AND o.deleted_at IS NULL);

-- 10. Invitations encore porteuses d'un jeton en clair (perdu par MIG5, sans effet).
SELECT 'invitations avec token en clair', count(*)::text, 'information'
  FROM public.invitations WHERE token IS NOT NULL;

ROLLBACK;
