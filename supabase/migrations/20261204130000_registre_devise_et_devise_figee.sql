-- Lot "commandes et argent" (audit 2026-12-03, constat 3.5, decision D7).
--
-- POURQUOI. Les montants des commandes et du registre sont en UNITES MINEURES
-- (bigint). Leur sens depend de la devise : 1000 vaut 1000 XOF ou 10,00 EUR.
-- Or la devise du restaurant se changeait a tout moment depuis les reglages,
-- sans garde : passer de XOF a EUR apres des ventes rendait l'historique faux
-- d'un facteur 100 dans les rapports. Et le registre `payments` ne disait pas
-- dans quelle devise chaque versement avait ete encaisse.
--
-- CE QUE FAIT CE FICHIER (ADDITIF, compatible avec le code deja deploye) :
--   1. `payments.currency`, remplie A L'INSERTION par un declencheur avec la
--      devise du restaurant (valeur imposee, jamais celle de l'appelant), et
--      reprise pour l'historique avec la devise actuelle du restaurant. Cette
--      reprise est la meilleure valeur connue : la devise n'a jamais pu etre
--      verrouillee jusqu'ici, et un changement reel aurait deja fausse les
--      rapports.
--   2. Refus de changer `tenants.currency` des qu'une commande existe, pour
--      TOUS les roles (le support passe par une intervention manuelle).
--
-- Rejouable. Retour arriere :
--   DROP TRIGGER trg_tenants_devise_figee ON public.tenants;
--   DROP FUNCTION private.refuser_changement_devise();
--   DROP TRIGGER trg_payments_devise ON public.payments;
--   DROP FUNCTION private.poser_devise_paiement();
--   ALTER TABLE public.payments DROP COLUMN currency;

BEGIN;

-- 1. Devise de chaque versement --------------------------------------------

ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS currency text;

UPDATE public.payments p
   SET currency = coalesce(t.currency, 'XAF')
  FROM public.tenants t
 WHERE t.id = p.tenant_id
   AND p.currency IS NULL;

-- SECURITY DEFINER : un caissier n'a pas a lire `tenants` pour que la devise de
-- son versement soit juste. La valeur est IMPOSEE : un client ne choisit pas la
-- devise dans laquelle sa caisse compte.
CREATE OR REPLACE FUNCTION private.poser_devise_paiement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  SELECT coalesce(t.currency, 'XAF') INTO NEW.currency
    FROM public.tenants t
   WHERE t.id = NEW.tenant_id;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.poser_devise_paiement() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_payments_devise ON public.payments;
CREATE TRIGGER trg_payments_devise BEFORE INSERT ON public.payments
  FOR EACH ROW EXECUTE FUNCTION private.poser_devise_paiement();

ALTER TABLE public.payments ALTER COLUMN currency SET NOT NULL;

-- 2. Devise du restaurant figee des la premiere commande -------------------

-- Tous les roles, service_role compris : une reprise de donnees ou un script
-- d'administration qui changerait la devise fausserait l'historique de la meme
-- facon. `IS DISTINCT FROM` : un formulaire qui renvoie la meme devise passe.
CREATE OR REPLACE FUNCTION private.refuser_changement_devise() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  IF NEW.currency IS DISTINCT FROM OLD.currency
     AND EXISTS (SELECT 1 FROM public.orders o WHERE o.tenant_id = NEW.id) THEN
    RAISE EXCEPTION 'La devise ne peut plus changer : ce restaurant a deja des commandes'
      USING ERRCODE = '23514', HINT = 'tenants_devise_figee';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.refuser_changement_devise() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_tenants_devise_figee ON public.tenants;
CREATE TRIGGER trg_tenants_devise_figee BEFORE UPDATE OF currency ON public.tenants
  FOR EACH ROW EXECUTE FUNCTION private.refuser_changement_devise();

COMMIT;
