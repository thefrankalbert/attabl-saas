-- Audit securite du 2026-12-04, constat S2 (decision du proprietaire).
--
-- POURQUOI. Le QR signe (PR 531) ne protegeait que les commandes "sur place".
-- Une commande "a emporter" envoyee au site du restaurant, sans table ni
-- jeton, partait directement en cuisine, pour n'importe quel restaurant et
-- depuis n'importe ou (30 par minute et par adresse IP).
--
-- CE QUE FAIT CE FICHIER (ADDITIF, a appliquer AVANT le code) :
--   `tenants.takeaway_orders_direct_to_kitchen` (defaut false). Le code
--   (src/app/api/orders/route.ts) met toute commande SANS table prouvee par
--   son QR "a valider" par un serveur, sauf si le restaurant active ce
--   reglage. Le geste de validation existe deja (public.validate_qr_order,
--   droit orders.take) et vaut pour toute commande a valider.
--
-- Le code lit cette colonne dans `validateTenant` : sans elle, la lecture du
-- restaurant echoue et AUCUNE commande ne passe. D'ou l'ordre : migration
-- d'abord, code ensuite.
--
-- `ADD COLUMN ... NOT NULL DEFAULT <constante>` ne reecrit pas la table.
--
-- Retour arriere (apres retrait du code qui la lit) :
--   ALTER TABLE public.tenants DROP COLUMN takeaway_orders_direct_to_kitchen;

BEGIN;

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS takeaway_orders_direct_to_kitchen boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.tenants.takeaway_orders_direct_to_kitchen IS
  'Audit S2: false = une commande sans table prouvee (a emporter, livraison, chambre) attend la validation d''un serveur.';

-- `tenants` est en droits par colonne : lu et regle par le tableau de bord
-- (politique UPDATE = settings.edit), comme qr_orders_require_validation.
-- Rien a anon : la vitrine n'en a pas besoin.
GRANT SELECT (takeaway_orders_direct_to_kitchen), UPDATE (takeaway_orders_direct_to_kitchen)
  ON public.tenants TO authenticated;

COMMIT;
