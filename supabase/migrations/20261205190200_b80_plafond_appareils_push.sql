-- B80 (volet base) : au plus 5 appareils push par personne et par restaurant.
--
-- LE DEFAUT. La route POST /api/push-subscriptions plafonne les appareils
-- (MAX_APPAREILS_PAR_PERSONNE, src/lib/push/plafond-appareils.ts), mais :
--   1. la politique "Un membre gere ses abonnements push de son restaurant"
--      (ALL, user_id = auth.uid()) laisse un membre authentifie INSERER
--      directement par PostgREST, sans passer par la route ;
--   2. la route lit puis supprime puis insere sans verrou : deux inscriptions
--      simultanees donnent 6 lignes.
--
-- LA GARDE. Declencheur BEFORE INSERT sur push_subscriptions :
--   - verrou transactionnel par (tenant_id, user_id) ;
--   - si l'endpoint existe deja pour cette personne (upsert ON CONFLICT d'un
--     appareil connu, ou doublon), rien n'est evince : la ligne sera mise a
--     jour, le nombre d'appareils ne change pas ;
--   - sinon, si la personne a deja 5 lignes ou plus, ses plus anciennes
--     (last_used_at croissant, NULL d'abord, puis id) sont supprimees pour
--     laisser exactement la place du nouvel appareil. JAMAIS une ligne d'un
--     autre user_id ni d'un autre restaurant.
-- Le second inscrit concurrent attend le verrou, puis son compte (nouvel
-- instantane par requete en READ COMMITTED) voit la ligne du premier.
--
-- DEPLACEMENT INTERDIT (contre-audit C1). La politique ALL laisse aussi
-- l'UPDATE : une personne membre de deux restaurants deplacait ses appareils
-- de B vers A (`set tenant_id = A`), sans passer par le BEFORE INSERT, et
-- empilait 10 appareils dans A, sans fin en repetant. Un second declencheur
-- BEFORE UPDATE OF tenant_id, user_id refuse tout CHANGEMENT de ces deux
-- colonnes (42501). Un appareil change de restaurant ou de personne en etant
-- supprime puis reinscrit. Aucun droit de colonne n'est retire : l'upsert de
-- la route (ON CONFLICT DO UPDATE) reecrit tenant_id et user_id a l'IDENTIQUE,
-- ce qui reste permis (comparaison IS DISTINCT FROM).
--
-- PARITE : 5 = MAX_APPAREILS_PAR_PERSONNE (src/lib/push/plafond-appareils.ts).
-- Changer l'un, c'est changer l'autre.
--
-- SECURITY INVOKER (choix). La suppression ne vise que les lignes de la meme
-- personne, ce que la politique ALL (USING user_id = auth.uid()) autorise deja
-- a l'appelant : aucun privilege supplementaire n'est necessaire. En INVOKER,
-- si quelqu'un insere avec le user_id d'un autre, le DELETE du declencheur est
-- filtre par le RLS (il ne voit pas les lignes de la victime) et l'insertion
-- est ensuite refusee par le WITH CHECK. En DEFINER, le declencheur aurait vu
-- et supprime les lignes de la victime avant ce refus (annule par le rollback
-- de l'instruction, mais c'est un pouvoir inutile). Le service_role ignore le
-- RLS dans les deux cas.
--
-- Ne retire aucun acces. Rejouable : CREATE OR REPLACE, DROP TRIGGER IF EXISTS.
-- Retour arriere : supabase/retour-arriere/20261205190200_b80_plafond_appareils_push.sql

BEGIN;

CREATE OR REPLACE FUNCTION private.push_subscriptions_plafond_appareils()
RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $function$
DECLARE
  c_max constant int := 5;  -- = MAX_APPAREILS_PAR_PERSONNE
  v_count int;
BEGIN
  PERFORM pg_advisory_xact_lock(
    hashtext('push_cap:' || NEW.tenant_id::text || ':' || NEW.user_id::text));

  IF EXISTS (SELECT 1 FROM public.push_subscriptions AS p
              WHERE p.tenant_id = NEW.tenant_id AND p.user_id = NEW.user_id
                AND p.endpoint = NEW.endpoint) THEN
    RETURN NEW;  -- appareil deja connu : mise a jour, pas d'eviction
  END IF;

  SELECT count(*) INTO v_count FROM public.push_subscriptions AS p
   WHERE p.tenant_id = NEW.tenant_id AND p.user_id = NEW.user_id;

  IF v_count >= c_max THEN
    DELETE FROM public.push_subscriptions AS p
     WHERE p.id IN (
       SELECT o.id FROM public.push_subscriptions AS o
        WHERE o.tenant_id = NEW.tenant_id AND o.user_id = NEW.user_id
        ORDER BY o.last_used_at ASC NULLS FIRST, o.id ASC
        LIMIT v_count - c_max + 1);
  END IF;

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.push_subscriptions_plafond_appareils() FROM PUBLIC, anon;

CREATE OR REPLACE FUNCTION private.push_subscriptions_proprietaire_fige()
RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $function$
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'push subscription owner (tenant_id, user_id) cannot change'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.push_subscriptions_proprietaire_fige() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS push_subscriptions_plafond_appareils ON public.push_subscriptions;
CREATE TRIGGER push_subscriptions_plafond_appareils
  BEFORE INSERT ON public.push_subscriptions
  FOR EACH ROW EXECUTE FUNCTION private.push_subscriptions_plafond_appareils();

DROP TRIGGER IF EXISTS push_subscriptions_proprietaire_fige ON public.push_subscriptions;
CREATE TRIGGER push_subscriptions_proprietaire_fige
  BEFORE UPDATE OF tenant_id, user_id ON public.push_subscriptions
  FOR EACH ROW EXECUTE FUNCTION private.push_subscriptions_proprietaire_fige();

COMMIT;
