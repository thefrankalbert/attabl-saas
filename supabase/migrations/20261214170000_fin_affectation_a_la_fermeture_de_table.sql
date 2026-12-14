-- Fin de l'affectation du serveur quand la table se libere (PR #647).
--
-- Probleme: une session de table se ferme dans plusieurs chemins SQL, et aucun
-- ne terminait l'affectation du serveur (table_assignments.ended_at restait
-- NULL), donc la table liberee restait affichee "au serveur X":
--   - close_table_session_if_settled (appelee par record_tender quand
--     l'encaissement solde la table, et par l'application, chemin "Offrir"
--     compris);
--   - reassign_order_table (UPDATE direct de l'ancienne session).
--
-- Choix: un declencheur AFTER UPDATE OF status sur table_sessions, au lieu de
-- reecrire les corps de close_table_session_if_settled, record_tender et
-- reassign_order_table. Il couvre tous les chemins de fermeture, dans la MEME
-- transaction, sans toucher aux fonctions existantes (leur SECURITY DEFINER,
-- search_path et droits restent identiques).
--
-- Cloisonnement: seules les affectations de la table de CE restaurant qui
-- porte ce numero sont visees. Le numero est unique par restaurant
-- (tables_tenant_table_number_key), donc un autre espace du meme restaurant
-- ne peut pas avoir le meme numero. Filtre tenant_id sur la table ET sur
-- l'affectation. Une affectation commencee apres la fermeture n'est pas visee.
--
-- SECURITY DEFINER: un caissier qui encaisse n'a pas forcement le droit
-- d'ecrire dans table_assignments (politique floor). Terminer une affectation
-- reste autorise par enforce_service_entitlement (menage).
--
-- Idempotent: CREATE OR REPLACE + DROP TRIGGER IF EXISTS. N'agit que sur la
-- transition open -> closed; un ended_at deja pose n'est pas retouche.
--
-- Pas de bloc EXCEPTION, par choix: un interblocage ou un depassement de
-- delai sur table_assignments annule la transaction appelante (record_tender
-- compris). Juge tres improbable; mieux vaut un echec visible qu'une table
-- liberee avec une affectation restee ouverte.
--
-- Retour arriere:
--   drop trigger if exists trg_terminer_affectation_a_la_fermeture on public.table_sessions;
--   drop function if exists public.terminer_affectation_a_la_fermeture();

CREATE OR REPLACE FUNCTION public.terminer_affectation_a_la_fermeture()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.status = 'closed' AND OLD.status IS DISTINCT FROM 'closed' THEN
    UPDATE public.table_assignments ta
       SET ended_at = now()
      FROM public.tables t
     WHERE t.id = ta.table_id
       AND t.tenant_id = NEW.tenant_id
       AND t.table_number::text = NEW.table_number
       AND ta.tenant_id = NEW.tenant_id
       AND ta.ended_at IS NULL
       AND ta.started_at <= coalesce(NEW.closed_at, now());
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.terminer_affectation_a_la_fermeture() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_terminer_affectation_a_la_fermeture ON public.table_sessions;
CREATE TRIGGER trg_terminer_affectation_a_la_fermeture
  AFTER UPDATE OF status ON public.table_sessions
  FOR EACH ROW
  WHEN (NEW.status = 'closed' AND OLD.status IS DISTINCT FROM 'closed')
  EXECUTE FUNCTION public.terminer_affectation_a_la_fermeture();
