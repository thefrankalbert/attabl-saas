# Conception : lot "commandes et argent" (audit du 2026-12-03)

Source : `audit-attabl-2026-12/architecture-et-logique.md`, sections 3.2, 3.3, 3.4,
3.5, 3.8, 3.10 et tableau 5 (offert). Décisions du propriétaire du 2026-12-03 (D5 à
D9, 3.2, 3.10), puis décisions du responsable après les deux audits de la PR #531
(marquées [DÉCISION]). Ce document dit QUOI et DANS QUEL ORDRE ; le détail ligne à
ligne est dans les migrations et le code, commentés.

Fichiers protégés touchés avec l'autorisation du propriétaire : `src/lib/rate-limit.ts`
(deux filets ajoutés, valeurs et commentaires), `src/services/order/order-lifecycle.ts`
(logique d'`order.service.ts` : `markPaid`, `updateStatus`), `src/contexts/CartContext.tsx`
(une ligne : l'identifiant d'appareil envoyé à la validation de code promo).

## 1. Ordre de mise en production

Règle : ce qui AJOUTE s'applique avant le code ; ce qui RETIRE ou durcit après.

| Étape | Quoi                                                                                                                                                                                                                                                      | Compatible avec le code actuel ?                                                                                                                                                                                                |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0     | Variable `QR_TABLE_SIGNING_SECRET` posée sur Vercel (Production ET Preview)                                                                                                                                                                               | oui, l'ancien code l'ignore                                                                                                                                                                                                     |
| 1     | `supabase/migrations/20261204130000_registre_devise_et_devise_figee.sql`                                                                                                                                                                                  | oui (colonne remplie par déclencheur ; un changement de devise d'un restaurant qui a des commandes est refusé : l'ancien écran affiche une erreur générique)                                                                    |
| 2     | `supabase/migrations/20261204130100_record_tender_encaissement_atomique.sql`                                                                                                                                                                              | oui : `record_tender` est nouvelle ; `encaisser_commande` garde ses 4 premiers arguments (2 nouveaux à défaut) et délègue à `record_tender` ; `record_refund` recalcule le statut lui-même (l'ancien code le refait sans effet) |
| 3     | `supabase/migrations/20261204130200_offert_annulable_journee.sql`                                                                                                                                                                                         | oui (fonction nouvelle)                                                                                                                                                                                                         |
| 4     | `supabase/migrations/20261204130300_qr_signe_et_validation_serveur.sql`                                                                                                                                                                                   | oui (colonnes à défaut ; aucune commande n'est "à valider" tant que le réglage n'est pas activé)                                                                                                                                |
| 5     | `supabase/migrations/20261204130400_creation_commande_numero_en_transaction.sql`                                                                                                                                                                          | oui (nouveau paramètre à défaut ; un numéro fourni par l'ancien code reste utilisé)                                                                                                                                             |
| 6     | Déploiement du code (cette PR)                                                                                                                                                                                                                            | -                                                                                                                                                                                                                               |
| 7     | Réimprimer les QR de table. [DÉCISION] pas de période de transition : un QR sans jeton est refusé pour manger sur place (message "Ce QR doit être réimprimé par le restaurant. Appelez un serveur."), un bandeau le rappelle au propriétaire et au gérant | -                                                                                                                                                                                                                               |
| 8     | `supabase/migrations-differees/A_DATER_creation_commande_total_verifie.sql`, à horodater et déplacer APRÈS que le code est servi                                                                                                                          | NON avec l'ancien code (total converti à part : écart d'une unité possible avec une remise en pourcentage)                                                                                                                      |

Aucune étape ne s'applique en production depuis cette PR. Jamais `supabase db push`.
Retour arrière : écrit en tête de chaque fichier, dans l'ordre inverse.

## 2. 3.2 : un seul encaissement transactionnel

`public.record_tender(order, tenant, amount bigint = NULL, method, client_request_id
uuid = NULL, created_by uuid = NULL, require_pending boolean = false, tip_ajout bigint
= 0) RETURNS jsonb`

- SECURITY DEFINER, `search_path = ''`, EXECUTE à `authenticated` et `service_role`.
  Les gardes de table lisent `current_user` et ne jouent pas en DEFINER : la fonction
  porte chaque contrôle.
- Tenant jamais cru : `assert_tenant_member`, puis pour un membre connecté
  `orders.pay` en entier et une ligne de membre active (auteur dérivé de
  `auth.uid()`). Pour le rôle service, l'auteur nommé doit être un membre du
  restaurant.
- Sous verrou de la commande : rejeu par clé (même commande = rejeu ; autre commande =
  conflit 23505), refus annulée/offerte, `require_pending` (la caisse ne solde jamais
  une commande commencée ailleurs), pourboire de la caisse sous le même verrou, plafond
  `payments_bound_balance`, versement, marque de caisse du lot 2 pour un membre, puis
  `private.recalculer_reglement` (statut, `paid_at` une fois, moyen dominant, fermeture
  de la table). Commande à 0 : ligne à 0, réservée à l'autorité argent.
- Réponse : un membre ne reçoit que `inserted` et `payment_id` (sa lecture de la
  commande passe par la RLS) et un appel qui n'encaisse rien n'écrit rien pour lui ; le
  rôle service reçoit aussi l'état.
- `encaisser_commande` (payer le total + pourboire) : enveloppe INVOKER qui lit l'état
  comme l'appelant puis délègue à `record_tender` ; la fermeture de table TypeScript de
  `markPaid` est supprimée. `markPaid` transmet la clé du geste et l'auteur.
- Commandes historiques restées `partial` au registre soldé : l'action caisse appelle
  `recalculer_reglement_commande` (rôle service seulement), qui verrouille la commande
  et refait le statut sans JAMAIS insérer de versement.
- Supprimés : `revertPaidFlip`, `resyncStatus`, `recompute`, `isReplayedTender`,
  `dominantMethod`, le cas "commande coincée".

## 3. D5 : QR signé et validation par un serveur

- Jeton HMAC-SHA256(`v1:<tenant>:<table_id>:<qr_version>`), 22 caractères, paramètre
  `k` du QR, calculé côté serveur dans l'écran QR ; "Renouveler le QR" fait passer
  `tables.qr_version` à la suivante.
- Exigé pour toute commande convive qui annonce une table : jeton absent =
  `TABLE_TOKEN_MISSING` (QR à réimprimer), faux ou ancien = `TABLE_TOKEN_INVALID`,
  secret absent = `TABLE_TOKEN_UNAVAILABLE` (journalisé une fois par instance). Sur
  place : refus avec le message. À emporter avec une table non prouvée : la table est
  ignorée. La caisse n'est pas concernée.
- Sans secret de 32 caractères au moins, partout : aucune commande sur place par QR.
  Aucun secret par défaut. Le banc des parcours en tire un au hasard.
- Bandeau "Réimprimez vos QR de table" : seulement si `tenants.qr_reimpression_requise`
  (posé par la migration 4 sur les restaurants qui existent alors et ont une table
  active ; un nouveau restaurant naît à false) ET au moins une table active. Le
  propriétaire ou le gérant qui télécharge ou imprime des QR de table signés l'éteint
  pour tout le restaurant (`marquer_qr_reimprimes`, droit `settings.edit`, poste
  vérifié en base) ; fermer le bandeau ne le masque que sur l'appareil.
- Une commande annulée ne déduit pas le stock : `destock_order` lit la commande
  `FOR SHARE` sous son verrou et rend 0 si elle est annulée (une annulation
  concurrente attend la fin du destockage) ; `scheduleDestock` ne déduit pas une
  commande annulée, ni quand son statut est illisible (journal, restaurant prévenu).
- Le rejeu d'une commande déjà créée est dédupliqué AVANT le contrôle de table.
- Panier : jamais de bascule silencieuse à emporter. Table sans jeton : rien ne part,
  message, bouton "Commander à emporter" (choix explicite). Le sélecteur manuel de
  table n'est proposé que sans table prouvée et n'écrase jamais un jeton.
- Réglage "Un serveur valide chaque commande QR" (onglet Sécurité, défaut désactivé) :
  `orders.awaiting_validation`, exclue des vues cuisine, bloc "À valider" alimenté par
  une requête dédiée (index partiel), `validate_qr_order` (droit `orders.take`, tenant
  revérifié). Avant validation, aucun changement de statut (sauf annulation) : boutons
  masqués, refus de l'action serveur et déclencheur en base. Le stock se déduit à la
  validation. La page de confirmation dit "Un serveur va valider votre commande."

## 4. D6 : file hors ligne du convive

`maxAgeFor(endpoint)` : 10 minutes pour `/api/orders`, 6 heures pour le reste. Une
commande convive expirée n'est pas envoyée ; le bandeau du convive dit "Commande non
envoyée, appelez un serveur."

## 5. D7 : devise figée

Déclencheur `trg_tenants_devise_figee` (tous rôles) dès qu'une commande existe ;
`payments.currency` NOT NULL, imposée à l'insertion ; liste des devises grisée avec
l'explication ; refus de la base traduit.

## 6. D8 : limites de débit

Commandes, aperçu du panier et validation de code promo : 20/min par (restaurant,
appareil), l'IP à défaut d'identifiant, ET un filet de 30/min par (IP, restaurant)
[DÉCISION]. Réclamation de code promo : 3/h par (restaurant, code, appareil) ET un
filet de 6/h par (IP, restaurant, code) [DÉCISION]. Les deux limites doivent passer.
L'aperçu et la validation de code promo ont leurs propres compteurs (clés préfixées
`preview:` et `coupon-validate:`) : une commande convive ne consomme qu'un jeton du
compteur de création.
Le filet par IP est plus large qu'avant pour qu'une salle sur un seul Wi-Fi ne soit
plus bloquée ; un script qui change d'identifiant d'appareil reste borné par lui.

## 7. D9 : offert annulable

`cancel_comp` : poste propriétaire ou gérant ET autorité argent (double
authentification et retraits personnels respectés), ou super administrateur en aal2 ;
journée de service du geste ; motif ; journal d'audit dans la transaction ; la commande
redevenue due est rattachée à une session ouverte de sa table (ouverte au besoin).
Bouton visible du seul propriétaire ou gérant.

## 8. 3.10 : création de commande

- Étape 5 : numéro attribué DANS la transaction, par journée de service locale.
- Étape 8 (différée) : total vérifié en base, `max(0, somme des lignes - remise) +
taxes + service`, le code calculant déjà le total depuis les parties mineures.

## 9. Tests

pgTAP : `lot_commandes_encaissement`, `lot_commandes_qr_offert_creation` (qui applique
la migration différée dans sa transaction, `supabase/tests/appliquer_total_verifie.sql`),
`lot_commandes_revue`, `numerotation_commandes` (journée de service, avant l'heure de
début, autour de minuit UTC). Chaque règle a un témoin positif et un négatif. Vitest
couvre routes, services, panier et file.
