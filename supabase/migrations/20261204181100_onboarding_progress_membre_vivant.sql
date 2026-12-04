-- Audit securite du 2026-12-04, constat S5. RETRAIT D'ACCES : a appliquer
-- APRES que le code de la PR soit servi (ordre ecrit en tete de la PR).
--
-- POURQUOI. Les trois politiques de `onboarding_progress` acceptaient toute
-- ligne `admin_users` du restaurant : un membre desactive (is_active = false)
-- ou retire (deleted_at renseigne) gardait la lecture et l'ecriture du
-- brouillon d'installation, et un simple serveur en poste aussi.
--
-- QUI LIT ET ECRIT CETTE TABLE (verifie dans le code le 2026-12-04) :
-- src/services/onboarding.state.ts, onboarding.save-step.ts et
-- onboarding.complete.ts, appeles par /api/onboarding/state, /save et
-- /complete avec le client de session, et SEULEMENT pour le proprietaire
-- (`ownerOnly: true` + `isOwner`). Ces routes ecrivent aussi `tenants`, deja
-- gardee par `settings.edit` : la meme exigence ici ne retire rien au
-- proprietaire. `has_tenant_write_permission` exige un membre actif, non
-- retire, double authentification satisfaite, et le droit demande.
--
-- Retour arriere : recreer les trois politiques d'origine (supabase/schema.sql).

BEGIN;

DROP POLICY IF EXISTS "Users can view own onboarding_progress" ON public.onboarding_progress;
DROP POLICY IF EXISTS "Users can insert own onboarding_progress" ON public.onboarding_progress;
DROP POLICY IF EXISTS "Users can update own onboarding_progress" ON public.onboarding_progress;

CREATE POLICY "Settings managers can view onboarding_progress" ON public.onboarding_progress
  FOR SELECT TO authenticated
  USING (public.has_tenant_write_permission(tenant_id, 'settings.edit'));

CREATE POLICY "Settings managers can insert onboarding_progress" ON public.onboarding_progress
  FOR INSERT TO authenticated
  WITH CHECK (public.has_tenant_write_permission(tenant_id, 'settings.edit'));

CREATE POLICY "Settings managers can update onboarding_progress" ON public.onboarding_progress
  FOR UPDATE TO authenticated
  USING (public.has_tenant_write_permission(tenant_id, 'settings.edit'))
  WITH CHECK (public.has_tenant_write_permission(tenant_id, 'settings.edit'));

COMMIT;
