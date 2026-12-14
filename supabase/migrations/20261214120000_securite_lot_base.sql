-- ============================================================================
-- Audit securite du 2026-12-13 : lot "base" (prudence). Sept constats bas,
-- tous verifies sur le CORPS STOCKE et le catalogue de la production le
-- 2026-12-14 (lecture seule), pas sur les migrations qui les nomment.
--
--   L3-B1  `orders.tax_amount` reecrivable apres creation.
--   L3-B2  `payments.method` sans liste imposee (record_refund l'accepte libre).
--   L1-B3  `anon` garde SELECT sur 24 tables sensibles sans politique pour lui.
--   L1-B2  Droits par defaut : toute nouvelle table, sequence ou fonction de
--          `public` creee par `postgres` est ouverte a `authenticated`.
--   L1-B4  Politiques qui filtrent directement sur `admin_users` sans
--          `deleted_at` ni double authentification.
--   L1-B5  `recipes` : aucune garde "meme restaurant" en ecriture directe.
--   L1-B8  Suivi de commande public : notes du convive lisibles sans limite.
--   Bucket `logos` : bornes presentes en prod (5 Mo, jpeg/png/webp) absentes
--          du depot (derive de schema).
--
-- NON TRAITE ICI : L1-B1 (schema `archive`), decision du proprietaire.
--
-- ORDRE DE DEPLOIEMENT : indifferent vis-a-vis du code en ligne. Aucun chemin
-- applicatif ne reecrit `tax_amount`, n'ecrit un moyen hors liste, ne lit ces
-- 24 tables avec la cle publique, ni n'ecrit de recette croisee (mesure dans
-- src/ le 2026-12-14). A appliquer APRES une sauvegarde verifiee et l'accord
-- du proprietaire.
--
-- CONSEQUENCE POUR LES MIGRATIONS SUIVANTES (L1-B2) : une table, une sequence
-- ou une fonction NOUVELLE de `public` n'est plus accessible a `authenticated`
-- par defaut. Chaque migration doit porter ses GRANT explicites (une RPC
-- appelee par l'application : `GRANT EXECUTE ... TO authenticated`). L'oubli
-- se voit tout de suite (refus), au lieu d'une ouverture silencieuse.
--
-- RETOUR ARRIERE (dans une transaction) :
--   - L3-B1 : recreer la fonction sans la ligne `tax_amount`.
--   - L3-B2 : ALTER TABLE public.payments DROP CONSTRAINT payments_method_check;
--   - L1-B3 : GRANT SELECT ON <les 24 tables> TO anon;
--   - L1-B2 : ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
--               GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
--             (idem SEQUENCES : USAGE, SELECT, UPDATE ; FUNCTIONS : EXECUTE)
--   - L1-B4 : remettre les expressions d'origine (voir les commentaires).
--   - L1-B5 : DROP TRIGGER trg_recette_meme_restaurant ON public.recipes;
--             DROP FUNCTION public.enforce_recipe_same_tenant();
--   - L1-B8 : recreer get_orders_for_tracking avec 'customer_notes', oi.customer_notes.
--   - logos : rien (les valeurs sont celles de la production).
--
-- Idempotente : peut etre rejouee sans effet (le test pgTAP la rejoue).
-- Pas de BEGIN/COMMIT dans le fichier, pour que le test puisse la rejouer dans
-- sa propre transaction : l'appliquer en UNE transaction, par exemple
--   psql --single-transaction -v ON_ERROR_STOP=1 -f <ce fichier>
-- (c'est ce que font scripts/run-pgtap.sh et `supabase db push`).
-- ============================================================================

-- Ne jamais rester bloque derriere une transaction longue de production : si
-- un verrou n'est pas obtenu en 5 s, la migration echoue (et s'annule) au lieu
-- de geler les commandes en file derriere elle. Il suffit alors de la relancer.
SET LOCAL lock_timeout = '5s';


-- ----------------------------------------------------------------- L3-B1
-- Corps STOCKE en production le 2026-12-14 (pg_get_functiondef), identique a
-- supabase/schema.sql, repris A L'IDENTIQUE. Seule la condition `tax_amount`
-- est ajoutee. Mesure : aucun chemin applicatif ni aucune fonction de la base
-- ne reecrit `orders.tax_amount` apres l'insertion (POS et site public
-- l'ecrivent a la creation, en service_role).
CREATE OR REPLACE FUNCTION public.refuser_reecriture_montants_commande()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  -- Ordre de REGLEMENT, pour distinguer un progres d'un retour en arriere.
  -- `comp` et `refunded` sont au-dela: ce sont des etats terminaux, et le
  -- declencheur `refuser_argent_sans_orders_pay` (20261124150000) exige
  -- l'autorite argent pour rendre une commande offerte ou remboursee.
  rang_ancien integer;
  rang_nouveau integer;
BEGIN
  -- Seuls les deux roles joignables par un client sont contraints. Voir
  -- l'en-tete pour la mesure de `current_user` dans chaque contexte.
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  -- --------------------------------------------------------------------------
  -- UNE COMMANDE NE CHANGE PAS DE RESTAURANT.
  -- --------------------------------------------------------------------------
  -- Sans cette borne, les gardes ci-dessous se contournaient par un deuxieme
  -- compte. Elles jugeaient l'autorite sur `NEW.tenant_id`, soit le restaurant
  -- que l'ECRITURE propose. Quelqu'un membre de deux restaurants - gerant dans
  -- B, caissier dans A - pouvait donc viser une commande de A (le USING de la
  -- policy passe: il y detient `orders.manage`), poser `tenant_id = B` (le
  -- WITH CHECK passe: il y detient aussi `orders.manage`), et toutes les
  -- gardes interrogeaient alors son autorite argent dans B, ou il l'a.
  -- Les groupes de restaurants existent dans ce produit: ce cas n'est pas
  -- theorique.
  --
  -- Deplacer une commande d'un restaurant a l'autre est en outre une violation
  -- d'isolation en soi. Mesure faite: AUCUN chemin applicatif ne reecrit
  -- `orders.tenant_id`. La borne ne retire donc aucune capacite reelle.
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
    RAISE EXCEPTION
      'Une commande ne change pas de restaurant'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.total IS DISTINCT FROM OLD.total
     OR NEW.subtotal IS DISTINCT FROM OLD.subtotal
     OR NEW.discount_amount IS DISTINCT FROM OLD.discount_amount
     OR NEW.service_charge_amount IS DISTINCT FROM OLD.service_charge_amount
     -- Audit securite du 2026-12-13, constat L3-B1 : la TVA etait la seule
     -- composante du montant laissee reecrivable. Le rapport fiscal additionne
     -- cette colonne : un caissier pouvait fausser la TVA declaree.
     OR NEW.tax_amount IS DISTINCT FROM OLD.tax_amount
  THEN
    RAISE EXCEPTION
      'Les montants d''une commande ne se reecrivent pas apres sa creation'
      USING ERRCODE = '42501';
  END IF;

  -- Contre-audit 2 du lot B2b-1 (B67): le coupon d'une commande et la trace de
  -- son rendu ne se reecrivent pas apres la creation. Le coupon est rendu par
  -- `rendre_coupon_commande` (service_role) a partir de CETTE colonne: un
  -- employe qui la reecrivait faisait rendre un coupon de son choix, y compris
  -- d'un autre restaurant.
  IF NEW.coupon_id IS DISTINCT FROM OLD.coupon_id
     OR NEW.coupon_rendu_at IS DISTINCT FROM OLD.coupon_rendu_at
  THEN
    RAISE EXCEPTION
      'Le coupon d''une commande ne se reecrit pas apres sa creation'
      USING ERRCODE = '42501';
  END IF;

  -- --------------------------------------------------------------------------
  -- Une commande REGLEE ne se deregle pas.
  -- --------------------------------------------------------------------------
  -- POURQUOI CECI PASSE AVANT LE POURBOIRE. Une premiere version ne gardait que
  -- le pourboire, et seulement quand `OLD.payment_status = 'paid'`. Elle se
  -- contournait en trois coups: repasser la commande payee en `pending`, ecrire
  -- le pourboire (OLD vaut alors `pending`, la garde ne voit rien), puis
  -- remettre `paid`. Elle ratait aussi `partial` entierement.
  --
  -- Et le dereglement ouvre bien pire que le pourboire: `markPaid` ne reagit
  -- qu'a `payment_status = 'pending'`. Un employe qui repasse une commande
  -- payee en attente peut donc la REENCAISSER, et le ledger `payments`
  -- compterait deux fois la meme recette.
  --
  -- UN RETOUR EN ARRIERE EST POURTANT LEGITIME - mesure, pas supposition.
  -- `recompute` (src/services/payment.queries.ts) rederive le statut depuis le
  -- ledger apres chaque ecriture, et peut donc repasser `paid` a `partial` ou
  -- `pending` APRES UN REMBOURSEMENT. Il tourne avec le jeton de l'employe,
  -- donc sous RLS. Mais un remboursement exige l'autorite argent
  -- (ORDER_MONEY_ROLES cote application, et un montant negatif ou un statut
  -- non-`completed` exige `has_tenant_money_permission` cote base): exempter
  -- cette autorite preserve donc exactement ce flux. Un encaissement ordinaire,
  -- lui, ne fait JAMAIS reculer le statut - il ajoute un tender positif.
  -- NULL est classe PLUS BAS que tout, et ce n'est pas un detail. Une premiere
  -- version le faisait tomber dans le `ELSE 3`, donc au-DESSUS de `paid`:
  -- passer une commande payee a NULL comptait comme un progres et etait
  -- autorise. Or `payment_status` EST nullable, et un NULL echappe au CHECK de
  -- la colonne (une contrainte est satisfaite quand elle vaut "inconnu", pas
  -- seulement quand elle est vraie). Mesure faite: une commande au statut NULL
  -- est invisible A LA FOIS des lectures de revenu (`= 'paid'`) et des impayes
  -- (`in ('pending','partial')`). Un employe pouvait donc faire DISPARAITRE
  -- une commande encaissee des deux cotes a la fois.
  rang_ancien := CASE
                   WHEN OLD.payment_status IS NULL          THEN -1
                   WHEN OLD.payment_status = 'pending'      THEN 0
                   WHEN OLD.payment_status = 'partial'      THEN 1
                   WHEN OLD.payment_status = 'paid'         THEN 2
                   ELSE 3
                 END;
  rang_nouveau := CASE
                    WHEN NEW.payment_status IS NULL         THEN -1
                    WHEN NEW.payment_status = 'pending'     THEN 0
                    WHEN NEW.payment_status = 'partial'     THEN 1
                    WHEN NEW.payment_status = 'paid'        THEN 2
                    ELSE 3
                  END;

  -- L'autorite est jugee sur le tenant PROPRIETAIRE (`OLD`), jamais sur celui
  -- que l'ecriture propose. La borne de tenant ci-dessus rend les deux egaux,
  -- mais les deux verrous valent mieux qu'un: si cette borne sautait un jour,
  -- les gardes resteraient jugees au bon endroit.
  IF rang_nouveau < rang_ancien
     AND NOT public.has_tenant_money_permission(OLD.tenant_id)
  THEN
    RAISE EXCEPTION
      'Une commande reglee ne se deregle pas sans l''autorite argent'
      USING ERRCODE = '42501';
  END IF;

  -- --------------------------------------------------------------------------
  -- Le pourboire reste ecrivable A L'ENCAISSEMENT, pas apres.
  -- --------------------------------------------------------------------------
  -- Mesure: les deux seuls chemins qui l'ecrivent (`markPaid` et
  -- `applyPosFinalState`) filtrent `payment_status = 'pending'`. Un pourboire
  -- ne s'ecrit donc legitimement que sur une commande ENCORE EN ATTENTE, dans
  -- le meme UPDATE que la bascule. La borne porte sur `<> 'pending'` et non sur
  -- `= 'paid'`: sans cela, `partial`, `comp` et `refunded` passaient au travers.
  IF NEW.tip_amount IS DISTINCT FROM OLD.tip_amount
     AND coalesce(OLD.payment_status, '') <> 'pending'
     AND NOT public.has_tenant_money_permission(OLD.tenant_id)
  THEN
    RAISE EXCEPTION
      'Le pourboire ne se reecrit pas sur une commande deja reglee'
      USING ERRCODE = '42501';
  END IF;

  -- Et il ne BAISSE pas, quel que soit le statut (20261124100100, constat B150,
  -- contre-audit 1). La borne ci-dessus laissait reecrire le pourboire d'une
  -- commande encore 'pending' dans les DEUX sens: un caissier effacait le
  -- pourboire laisse par le client dans la meme requete que la bascule a
  -- 'paid', avec un registre qui couvrait le total sans le pourboire. Le
  -- controle "le registre couvre le du" (20261124100000) lit le pourboire
  -- courant, donc celui que le caissier venait de baisser: l'ecart
  -- disparaissait. Mesure: aucun chemin applicatif ne baisse le pourboire sous
  -- le jeton d'un employe. `encaisser_commande` refuse un ajout negatif et ne
  -- fait qu'ajouter; la route POS tourne en service_role; il n'existe aucun
  -- ecran de correction du pourboire. Une correction reste possible par
  -- l'autorite sur l'argent (owner, admin, manager).
  IF coalesce(NEW.tip_amount, 0) < coalesce(OLD.tip_amount, 0)
     AND NOT public.has_tenant_money_permission(OLD.tenant_id)
  THEN
    RAISE EXCEPTION
      'Le pourboire laisse par le client ne se baisse pas sans l''autorite argent'
      USING ERRCODE = '42501';
  END IF;

  -- --------------------------------------------------------------------------
  -- L'HORODATAGE DU PAIEMENT NE SE DEPLACE PAS.
  -- --------------------------------------------------------------------------
  -- Trouve en relisant cette garde en adversaire, pas signale. `paid_at`
  -- decide du JOUR auquel une recette est comptee: le reecrire deplace de
  -- l'argent d'une journee a l'autre dans les rapports et fait echouer un
  -- rapprochement de caisse, sans qu'aucun montant ne change.
  --
  -- Figer un `paid_at` deja pose est EXACTEMENT l'invariant que l'application
  -- s'impose: `recompute` ne l'ecrit que s'il est absent
  -- (`becomesPaid && !order.paid_at`), et `markPaid` ne touche qu'une commande
  -- `pending`. Une commande deregle puis re-reglee garde donc l'horodatage de
  -- son PREMIER paiement, ici comme dans le code.
  IF NEW.paid_at IS DISTINCT FROM OLD.paid_at
     AND OLD.paid_at IS NOT NULL
     AND NOT public.has_tenant_money_permission(OLD.tenant_id)
  THEN
    RAISE EXCEPTION
      'L''horodatage du paiement ne se reecrit pas'
      USING ERRCODE = '42501';
  END IF;

  -- Et il ne s'ANTIDATE pas au PREMIER reglement non plus. La borne ci-dessus
  -- ne gardait que la reecriture d'un horodatage DEJA pose: tant qu'il etait
  -- absent, l'appelant fournissait la date de son choix dans le meme UPDATE
  -- que la bascule, et deplacait la recette d'une journee a l'autre.
  --
  -- Ici on NORMALISE plutot que de refuser, et c'est voulu: les deux chemins
  -- applicatifs envoient deja `new Date()`, donc forcer `now()` ne change rien
  -- pour eux et retire la marge de manoeuvre a un appel direct. Un refus
  -- ferait echouer un encaissement legitime pour un ecart d'horloge de
  -- quelques secondes - un prix trop eleve pour la meme protection.
  --
  -- La normalisation n'est possible que parce que ce declencheur est BEFORE:
  -- en AFTER, `NEW` n'est plus modifiable.
  IF OLD.paid_at IS NULL
     AND NEW.paid_at IS NOT NULL
     AND NOT public.has_tenant_money_permission(OLD.tenant_id)
  THEN
    NEW.paid_at := now();
  END IF;

  -- --------------------------------------------------------------------------
  -- LE MOYEN DE PAIEMENT NE SE REECRIT PAS APRES LE REGLEMENT.
  -- --------------------------------------------------------------------------
  -- C'est le vecteur de vol le plus classique en caisse: encaisser en ESPECES,
  -- puis reetiqueter la commande en CARTE. Plus aucune espece n'est attendue
  -- dans le tiroir, donc le comptage ne signale aucun manque, et l'argent
  -- part.
  --
  -- Le registre `payments` porte lui aussi `method` et il est IMMUABLE (aucune
  -- policy UPDATE ni DELETE, par decision de 20261107190000), donc un
  -- rapprochement fait sur le registre voit la verite. Mais la colonne de la
  -- commande est ce que lisent les ecrans et les rapports: la laisser libre,
  -- c'est laisser mentir l'affichage.
  --
  -- Mesure: `markPaid` et `applyPosFinalState` n'ecrivent la methode qu'en
  -- basculant une commande `pending`, et aucun chemin ne la reecrit ensuite.
  --
  -- EXCEPTION (20261121200400): le PREMIER enregistrement du moyen, quand une
  -- commande payee en plusieurs fois devient soldee. `recompute` ecrit alors,
  -- dans le meme UPDATE, `payment_status` de 'partial' a 'paid' et le moyen
  -- dominant du registre, jusque-la NULL. Sans cette exception, un caissier
  -- ne pouvait jamais terminer un encaissement en plusieurs fois. Rien n'est
  -- reetiquete: le moyen etait vide, et la commande ne peut pas rester
  -- 'partial' avec un moyen pose (la bascule a 'paid' est exigee).
  IF NEW.payment_method IS DISTINCT FROM OLD.payment_method
     AND coalesce(OLD.payment_status, '') <> 'pending'
     AND NOT (OLD.payment_method IS NULL
              AND coalesce(OLD.payment_status, '') = 'partial'
              AND NEW.payment_status = 'paid'
              -- Et seulement si le REGISTRE couvre le du: meme regle que
              -- `recompute` (payment.calc.ts: du = total + pourboire, net =
              -- encaisse - rembourse, solde si net > 0 et net >= du). Sans
              -- cela, un caissier passait par l'API une commande a 400 sur
              -- 1000 en 'paid' avec un moyen. Lecture sous les droits de
              -- l'appelant (SECURITY INVOKER): la politique SELECT de
              -- `payments` ouvre au membre les paiements de son restaurant.
              AND (SELECT coalesce(sum(CASE WHEN p.status = 'refunded' THEN -p.amount
                                            ELSE p.amount END), 0)
                     FROM public.payments p
                    WHERE p.order_id = OLD.id
                      AND p.tenant_id = OLD.tenant_id)
                  >= greatest(coalesce(NEW.total, 0) + coalesce(NEW.tip_amount, 0), 1))
     AND NOT public.has_tenant_money_permission(OLD.tenant_id)
  THEN
    RAISE EXCEPTION
      'Le moyen de paiement ne se reecrit pas apres le reglement'
      USING ERRCODE = '42501';
  END IF;

  -- --------------------------------------------------------------------------
  -- LA DATE DE CREATION NE SE DEPLACE PAS.
  -- --------------------------------------------------------------------------
  -- Les tableaux de bord et les rapports regroupent par `created_at`: le
  -- reecrire deplace une commande d'une journee de service a l'autre. Mesure:
  -- aucun chemin applicatif ne reecrit `orders.created_at` apres l'insertion.
  IF NEW.created_at IS DISTINCT FROM OLD.created_at
     AND NOT public.has_tenant_money_permission(OLD.tenant_id)
  THEN
    RAISE EXCEPTION
      'La date de creation d''une commande ne se deplace pas'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

-- ----------------------------------------------------------------- L3-B2
-- Liste reelle des moyens : celle de `record_tender` en production et de
-- `src/lib/payments/methods.ts` (cash, card, wave, orange_money, moov_money,
-- mtn_momo, free_money). `select distinct method from payments` en production
-- le 2026-12-14 : uniquement `cash`, donc aucune ligne ne viole et la
-- validation passe. `record_refund` herite de la contrainte sans changer de
-- code : un moyen inconnu est refuse a l'insertion (23514).
DO $methode$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.payments'::regclass
       AND conname = 'payments_method_check'
  ) THEN
    ALTER TABLE public.payments
      ADD CONSTRAINT payments_method_check
      CHECK (method IN ('cash', 'card', 'wave', 'orange_money', 'moov_money',
                        'mtn_momo', 'free_money'))
      NOT VALID;
  END IF;
END
$methode$;

ALTER TABLE public.payments VALIDATE CONSTRAINT payments_method_check;

-- ----------------------------------------------------------------- L1-B3
-- Verifie table par table en production le 2026-12-14 :
--   - aucune politique SELECT applicable a `anon` (roles anon ou public) ne
--     rend de ligne sans `auth.uid()` ;
--   - aucune politique d'une AUTRE table evaluee pour `anon` ne lit ces
--     tables (une sous-requete de politique s'execute avec les droits de
--     l'appelant : la retirer ferait echouer la lecture de l'autre table) ;
--   - aucune fonction SECURITY INVOKER executable par `anon` ne les lit, hors
--     declencheurs de tables ou `anon` n'a aucun droit d'ecriture ;
--   - aucun code public (cle publique) ne les lit dans src/.
-- Deux tables de la liste de l'audit sont GARDEES, et c'est voulu :
--   - `item_suggestions` : le panier du site public (useCartSuggestions) la
--     lit avec la cle publique ; un refus remplacerait 0 ligne par une erreur ;
--   - `restaurant_groups` : la politique "group_owner_can_read_tenants" de
--     `tenants` (role public) la lit en sous-requete ; la retirer a `anon`
--     ferait echouer toute lecture de `tenants` par le site public.
-- REVOKE ALL et non SELECT seul : en production `anon` n'a que SELECT sur ces
-- tables, REVOKE ALL y revient au meme et aligne les bancs de test.
REVOKE ALL ON TABLE
  public.payments,
  public.house_accounts,
  public.user_sessions,
  public.notifications,
  public.settings,
  public.suppliers,
  public.ingredients,
  public.recipes,
  public.stock_counts,
  public.stock_count_lines,
  public.table_sessions,
  public.table_assignments,
  public.order_notes,
  public.order_mutation_requests,
  public.coupon_redemptions,
  public.ai_credits_ledger,
  public.ai_photo_credits,
  public.dish_photo_drafts,
  public.onboarding_progress,
  public.user_preferences,
  public.qr_designs,
  public.tenant_supports,
  public.newsletter_subscriber,
  public.stock_alert_notifications
FROM anon;

-- ----------------------------------------------------------------- L1-B2
-- Production (pg_default_acl, 2026-12-14) :
--   postgres       public tables    authenticated=arwd
--   postgres       public sequences authenticated=rwU
--   postgres       public fonctions authenticated=X
--   supabase_admin public tout      anon et authenticated
-- `anon` est deja retire pour postgres (20261212090000) ; on retire
-- `authenticated`. Les migrations tournent sous `postgres`, qui N'EST PAS
-- membre de `supabase_admin` en production : Postgres refuse alors de
-- modifier ses droits par defaut. Le bloc ci-dessous le fait la ou c'est
-- permis (bancs de test, superutilisateur) et le signale sinon. Les objets de
-- `public` sont tous possedes par `postgres` en production (71 tables, 200
-- fonctions) : le cas `supabase_admin` ne concerne que l'editeur du tableau
-- de bord, couvert par la garde pgTAP ci-dessous (RLS active partout).
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON FUNCTIONS FROM anon, authenticated;

DO $defauts$
BEGIN
  IF pg_has_role(current_user, 'supabase_admin', 'MEMBER') THEN
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public '
         || 'REVOKE ALL ON TABLES FROM anon, authenticated';
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public '
         || 'REVOKE ALL ON SEQUENCES FROM anon, authenticated';
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public '
         || 'REVOKE ALL ON FUNCTIONS FROM anon, authenticated';
  ELSE
    RAISE NOTICE 'droits par defaut de supabase_admin non modifiables par % (limite Supabase)', current_user;
  END IF;
END
$defauts$;

-- ----------------------------------------------------------------- L1-B4
-- Les autres tables passent par `get_my_tenant_ids_array()` (membre actif,
-- non retire, double authentification satisfaite). Ces politiques lisaient
-- `admin_users` directement : un membre retire (deleted_at) mais reste
-- `is_active`, ou une session sans la double authentification exigee,
-- lisait ces tables de SON restaurant. Memes noms, memes commandes, memes
-- roles : seule l'expression change (ALTER POLICY).
--
-- Politiques d'un RESTAURANT : `tenant_id = ANY (get_my_tenant_ids_array())`.
-- Origine : tenant_id IN (SELECT admin_users.tenant_id FROM admin_users
--           WHERE admin_users.user_id = auth.uid() [AND is_active]).
ALTER POLICY "Admins read own ledger" ON public.ai_credits_ledger
  USING (tenant_id = ANY ((SELECT public.get_my_tenant_ids_array())::uuid[]));

ALTER POLICY "Admins read own credits" ON public.ai_photo_credits
  USING (tenant_id = ANY ((SELECT public.get_my_tenant_ids_array())::uuid[]));

ALTER POLICY "Tenant members can view qr designs" ON public.qr_designs
  USING (tenant_id = ANY ((SELECT public.get_my_tenant_ids_array())::uuid[]));

ALTER POLICY "order_mutation_requests_tenant_rw" ON public.order_mutation_requests
  USING (tenant_id = ANY ((SELECT public.get_my_tenant_ids_array())::uuid[]))
  WITH CHECK (tenant_id = ANY ((SELECT public.get_my_tenant_ids_array())::uuid[]));

-- Origine : (tenant_id IN (...admin_users...)) AND user_id = auth.uid().
ALTER POLICY "Admins can update own notifications" ON public.notifications
  USING (tenant_id = ANY ((SELECT public.get_my_tenant_ids_array())::uuid[])
         AND user_id = (SELECT auth.uid()))
  WITH CHECK (tenant_id = ANY ((SELECT public.get_my_tenant_ids_array())::uuid[])
              AND user_id = (SELECT auth.uid()));

-- Politiques d'une PERSONNE (ses propres lignes membre) :
-- `<colonne> = ANY ((SELECT private.mes_lignes_membre())::uuid[]) AND (SELECT public.mfa_satisfait())`.
-- `mes_lignes_membre()` (deja utilise par `payments` et `orders`) ne rend que
-- les lignes actives et non retirees ; `mfa_satisfait()` est la regle de
-- double authentification de `get_my_tenant_ids_array()`.
-- Origine : <colonne> IN (SELECT admin_users.id FROM admin_users
--           WHERE admin_users.user_id = auth.uid()).
--
-- GARDEE TELLE QUELLE, et c'est voulu : "Users can insert own sessions" de
-- `user_sessions`. Elle exige deja is_active et deleted_at IS NULL, et le
-- retour de connexion (auth/callback) l'ecrit AVANT la double
-- authentification : y ajouter `mfa_satisfait()` casserait le suivi des
-- connexions des comptes proteges.
ALTER POLICY "Users can view own sessions" ON public.user_sessions
  USING (user_id = ANY ((SELECT private.mes_lignes_membre())::uuid[]) AND (SELECT public.mfa_satisfait()));

ALTER POLICY "Users can insert own preferences" ON public.user_preferences
  WITH CHECK (user_id = ANY ((SELECT private.mes_lignes_membre())::uuid[]) AND (SELECT public.mfa_satisfait()));

ALTER POLICY "Users can update own preferences" ON public.user_preferences
  USING (user_id = ANY ((SELECT private.mes_lignes_membre())::uuid[]) AND (SELECT public.mfa_satisfait()))
  WITH CHECK (user_id = ANY ((SELECT private.mes_lignes_membre())::uuid[]) AND (SELECT public.mfa_satisfait()));

-- La seconde branche (preferences des collegues) passait deja par le helper.
ALTER POLICY "Users can view own preferences" ON public.user_preferences
  USING ((user_id = ANY ((SELECT private.mes_lignes_membre())::uuid[]) AND (SELECT public.mfa_satisfait()))
         OR user_id IN (SELECT au.id FROM public.admin_users au
                         WHERE au.tenant_id IN (SELECT public.get_my_tenant_ids())));

ALTER POLICY "reminders_select_own" ON public.reminders
  USING (recipient_id = ANY ((SELECT private.mes_lignes_membre())::uuid[]) AND (SELECT public.mfa_satisfait()));

ALTER POLICY "reminder_preferences_select_own" ON public.reminder_preferences
  USING (admin_user_id = ANY ((SELECT private.mes_lignes_membre())::uuid[]) AND (SELECT public.mfa_satisfait()));

ALTER POLICY "reminder_preferences_delete_own" ON public.reminder_preferences
  USING (admin_user_id = ANY ((SELECT private.mes_lignes_membre())::uuid[]) AND (SELECT public.mfa_satisfait()));

-- Insertion et modification : la ligne membre doit aussi appartenir au
-- restaurant de la preference (couplage d'origine conserve).
ALTER POLICY "reminder_preferences_insert_own" ON public.reminder_preferences
  WITH CHECK (admin_user_id = ANY ((SELECT private.mes_lignes_membre())::uuid[])
              AND (SELECT public.mfa_satisfait())
              AND EXISTS (SELECT 1 FROM public.admin_users au
                           WHERE au.id = reminder_preferences.admin_user_id
                             AND au.tenant_id = reminder_preferences.tenant_id));

ALTER POLICY "reminder_preferences_update_own" ON public.reminder_preferences
  USING (admin_user_id = ANY ((SELECT private.mes_lignes_membre())::uuid[]) AND (SELECT public.mfa_satisfait()))
  WITH CHECK (admin_user_id = ANY ((SELECT private.mes_lignes_membre())::uuid[])
              AND (SELECT public.mfa_satisfait())
              AND EXISTS (SELECT 1 FROM public.admin_users au
                           WHERE au.id = reminder_preferences.admin_user_id
                             AND au.tenant_id = reminder_preferences.tenant_id));

-- ----------------------------------------------------------------- L1-B5
-- Meme patron que `enforce_item_child_menu_item_tenant` : SECURITY INVOKER,
-- l'existence est jugee sous les droits et la RLS de l'appelant. Un appelant
-- qui ne voit pas l'ingredient ou le plat est refuse (echec ferme). Les RPC
-- `set_recipe_tx` et `import_recipes_tx` (SECURITY DEFINER) verifiaient deja
-- le restaurant : le declencheur ne change rien pour elles. Production le
-- 2026-12-14 : 0 recette croisee sur 18.
CREATE OR REPLACE FUNCTION public.enforce_recipe_same_tenant()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO 'public', 'pg_temp'
AS $fonction$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.ingredients i
     WHERE i.id = NEW.ingredient_id AND i.tenant_id = NEW.tenant_id
  ) THEN
    RAISE EXCEPTION 'ingredient belongs to another restaurant' USING ERRCODE = '23503';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.menu_items mi
     WHERE mi.id = NEW.menu_item_id AND mi.tenant_id = NEW.tenant_id
  ) THEN
    RAISE EXCEPTION 'menu item belongs to another restaurant' USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END
$fonction$;

REVOKE ALL ON FUNCTION public.enforce_recipe_same_tenant() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_recette_meme_restaurant ON public.recipes;
CREATE TRIGGER trg_recette_meme_restaurant
  BEFORE INSERT OR UPDATE OF tenant_id, ingredient_id, menu_item_id ON public.recipes
  FOR EACH ROW EXECUTE FUNCTION public.enforce_recipe_same_tenant();

-- ----------------------------------------------------------------- L1-B8
-- Decision du proprietaire (2026-12-14) : `get_orders_for_tracking`,
-- executable par anon (suivi de commande du site public), coupait les montants
-- apres 24 heures mais rendait `customer_notes` des articles sans limite.
-- Corps STOCKE en production le 2026-12-14 repris A L'IDENTIQUE ; seul ce
-- masquage est ajoute. `orders` n'expose aucune autre note dans cette
-- fonction. CREATE OR REPLACE conserve les droits (anon garde EXECUTE). La
-- page de confirmation traite deja une note absente (`?? null`).
CREATE OR REPLACE FUNCTION public.get_orders_for_tracking(p_tenant_id uuid, p_order_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_ids uuid[];
  v_n integer;
begin
  -- Aplatissement: neutralise un tableau imbrique ET renormalise les bornes a 1.
  v_ids := array(select unnest(p_order_ids));
  v_n := coalesce(cardinality(v_ids), 0);

  -- Les 200 plus recentes: le client empile a la fin a chaque commande.
  if v_n > 200 then
    v_ids := v_ids[(v_n - 199):v_n];
  end if;

  -- C.8 : les montants ne sont rendus que pour une commande de moins de 24
  -- heures. Une fuite d'identifiant ne donne alors, au pire, que la journee.
  return (
    select coalesce(jsonb_agg(row_to_json(o) order by o.created_at desc), '[]'::jsonb)
    from (
      select
        ord.id,
        ord.order_number,
        ord.table_number,
        ord.status,
        case when ord.created_at >= now() - interval '24 hours' then ord.total end as total,
        case when ord.created_at >= now() - interval '24 hours' then ord.subtotal end as subtotal,
        case when ord.created_at >= now() - interval '24 hours' then ord.tip_amount end as tip_amount,
        case when ord.created_at >= now() - interval '24 hours' then ord.discount_amount end as discount_amount,
        case when ord.created_at >= now() - interval '24 hours' then ord.tax_amount end as tax_amount,
        case when ord.created_at >= now() - interval '24 hours' then ord.service_charge_amount end as service_charge_amount,
        ord.service_type,
        ord.created_at,
        coalesce((
          select jsonb_agg(jsonb_build_object(
            'item_name', oi.item_name,
            'item_name_en', oi.item_name_en,
            'quantity', oi.quantity,
            'price_at_order', case when ord.created_at >= now() - interval '24 hours' then oi.price_at_order end,
            'menu_item_id', oi.menu_item_id,
            'image_url', mi.image_url,
            -- les options portent un prix : passe 24 heures, libelles seuls
            'modifiers', case when ord.created_at >= now() - interval '24 hours'
                              then coalesce(oi.modifiers, '[]'::jsonb)
                              else coalesce(private.sans_prix(oi.modifiers), '[]'::jsonb) end,
            -- L1-B8 (2026-12-14) : les notes du convive suivent la meme borne
            -- que les montants. Passe 24 heures, NULL.
            'customer_notes', case when ord.created_at >= now() - interval '24 hours'
                                   then oi.customer_notes end
          ))
          from order_items oi
          left join menu_items mi on mi.id = oi.menu_item_id
          where oi.order_id = ord.id
        ), '[]'::jsonb) as order_items
      from orders ord
      where ord.tenant_id = p_tenant_id
        and ord.id = any(v_ids)
    ) o
  );
end;
$function$;


-- ----------------------------------------------------------------- logos
-- Valeurs lues en production le 2026-12-14 :
--   logos | public | 5242880 | {image/jpeg,image/png,image/webp}
-- Figees ici pour que le depot decrive la production. Le schema `storage`
-- n'existe pas sur le banc pgTAP de la CI : garde d'existence, comme
-- 20261204170200. Aucun fichier n'est touche.
DO $logos$
BEGIN
  IF to_regclass('storage.buckets') IS NULL THEN
    RAISE NOTICE 'schema storage absent : espace logos non modifie';
    RETURN;
  END IF;

  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES ('logos', 'logos', true, 5242880,
          ARRAY['image/jpeg', 'image/png', 'image/webp'])
  ON CONFLICT (id) DO UPDATE
    SET public = EXCLUDED.public,
        file_size_limit = EXCLUDED.file_size_limit,
        allowed_mime_types = EXCLUDED.allowed_mime_types;
END
$logos$;
