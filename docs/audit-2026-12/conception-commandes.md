# Conception : lot "commandes et argent" (audit du 2026-12-03)

Source : `audit-attabl-2026-12/architecture-et-logique.md`, sections 3.2, 3.3, 3.4,
3.5, 3.8, 3.10 et tableau 5 (offert). Decisions du proprietaire prises le 2026-12-03
(D5 a D9, 3.2, 3.10). Ce document dit QUOI et DANS QUEL ORDRE ; le detail ligne a
ligne est dans les migrations et le code, commentes.

## 1. Ordre de mise en production

Regle : ce qui AJOUTE s'applique avant le code ; ce qui RETIRE ou durcit apres.

| Etape | Quoi                                                                                   | Compatible avec le code actuel ?                                                                                                                                                                                                 |
| ----- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0     | Variable `QR_TABLE_SIGNING_SECRET` posee sur Vercel (Production ET Preview)            | oui, l'ancien code l'ignore                                                                                                                                                                                                      |
| 1     | `20261204100000_registre_devise_et_devise_figee.sql`                                   | oui (colonne remplie par declencheur ; le changement de devise d'un restaurant qui a des commandes est refuse : l'ancien ecran affiche une erreur generique)                                                                     |
| 2     | `20261204100100_record_tender_encaissement_atomique.sql`                               | oui (fonction nouvelle ; `record_refund` recalcule desormais le statut lui-meme, l'ancien code le recalcule une 2e fois sans effet)                                                                                              |
| 3     | `20261204100200_offert_annulable_journee.sql`                                          | oui (fonction nouvelle)                                                                                                                                                                                                          |
| 4     | `20261204100300_qr_signe_et_validation_serveur.sql`                                    | oui (colonnes avec defaut, vues cuisine filtrees sur une colonne a `false` partout)                                                                                                                                              |
| 5     | `20261204100400_creation_commande_numero_en_transaction.sql`                           | oui (nouveau parametre a defaut ; un numero fourni par l'ancien code reste utilise)                                                                                                                                              |
| 6     | Deploiement du code (cette PR)                                                         | -                                                                                                                                                                                                                                |
| 7     | Reimprimer les QR de table (l'ancien QR n'a pas de jeton : commande sur place refusee) | -                                                                                                                                                                                                                                |
| 8     | `20261204100500_creation_commande_total_verifie.sql` (APRES le code)                   | NON avec l'ancien code : il calculait le total en unites majeures puis convertissait, d'ou un ecart d'une unite possible avec une remise en pourcentage. Le nouveau code calcule le total depuis les parties en unites mineures. |

Aucune etape ne s'applique en production depuis cette PR. Jamais `supabase db push`.

## 2. 3.2 : un seul encaissement transactionnel

`public.record_tender(p_order_id uuid, p_tenant_id uuid, p_amount bigint DEFAULT NULL,
p_method text DEFAULT NULL, p_client_request_id uuid DEFAULT NULL,
p_created_by uuid DEFAULT NULL, p_require_pending boolean DEFAULT false) RETURNS jsonb`

- SECURITY DEFINER, `search_path = ''`, EXECUTE a `authenticated` et `service_role`
  seulement. En DEFINER les gardes de table (qui lisent `current_user`) ne jouent
  plus : la fonction porte donc elle-meme chaque controle.
- Tenant jamais cru : `assert_tenant_member` puis, pour un membre connecte,
  `has_tenant_write_permission(p_tenant_id, 'orders.pay')` et une ligne de membre
  active ; l'auteur (`created_by`) est derive de `auth.uid()`. Le role service (route
  caisse) a deja verifie la session et passe l'auteur.
- Sous verrou de la commande (`FOR UPDATE`) : rejeu par `client_request_id`, refus
  d'une commande annulee ou offerte, plafond au solde du (`payments_bound_balance`),
  insertion au registre, puis `private.recalculer_reglement` qui pose
  `payment_status`, `paid_at` (une fois), `payment_method` (moyen dominant, meme
  regle que l'ancien TypeScript) et ferme la session de table si tout est solde.
- `p_amount` NULL = "le solde restant" (chemin caisse) ; solde nul = rien a faire,
- Caisse : la cle d'idempotence du versement est le `client_request_id` de la vente
  (index unique en base) et `p_require_pending = true` : un rejeu retombe sur la ligne
  d'origine, et une commande deja payee en partie par un autre geste n'est jamais
  soldee par la caisse (`not_payable`).
  reponse `inserted: false` (rejeu idempotent).
- `record_refund` appelle la meme fonction de recalcul : plus aucun recalcul en
  TypeScript.
- Supprime : `revertPaidFlip`, `resyncStatus`, `recompute`, `isReplayedTender`, le cas
  "commande coincee" et son message.
- Non touche : `encaisser_commande` (encaissement complet avec pourboire de la
  caisse, deja atomique depuis le 2026-11-20).

## 3. D5 : QR signe et validation par un serveur

- Jeton : HMAC-SHA256(`v1:<tenant>:<table_id>:<qr_version>`) avec
  `QR_TABLE_SIGNING_SECRET`, base64url tronque a 22 caracteres, parametre `k` de l'URL
  du QR. Genere cote serveur dans l'ecran QR admin ; `tables.qr_version` (defaut 1)
  s'incremente par le bouton "Renouveler le QR" et invalide l'ancien.
- Exige cote serveur pour `dine_in` (`/api/orders`, `checkDineInTable`). La caisse
  (personnel connecte) n'est pas concernee.
- Sans secret (ou de moins de 32 caracteres), partout : toute commande sur place par
  QR est REFUSEE avec "Commande a table indisponible pour le moment, appelez un
  serveur." et une erreur journalisee (Sentry) ; l'ecran QR admin l'annonce. A
  emporter et caisse restent possibles. Aucun secret par defaut : il ne prouverait
  rien. Le banc des parcours en tire un au hasard a chaque passage.
- Reglage `tenants.qr_orders_require_validation` (defaut `false`) dans l'onglet
  Securite des reglages. Active : la commande convive nait avec
  `orders.awaiting_validation = true`. Les vues `kitchen_orders` et
  `kitchen_order_items` l'excluent ; la liste des commandes l'affiche dans un bloc
  "A valider" ; `public.validate_qr_order(p_order_id, p_tenant_id)` (DEFINER, droit
  `orders.take`) la libere et la cuisine la recoit (diffusion `kitchen:<restaurant>`).

## 4. D6 : file hors ligne du convive

`maxAgeFor(endpoint)` : 10 minutes pour `/api/orders`, 6 heures pour le reste. Une
commande convive expiree n'est pas envoyee ; le bandeau du convive dit "Commande non
envoyee, appelez un serveur."

## 5. D7 : devise figee

- Declencheur `BEFORE UPDATE OF currency ON tenants` : refus (23514, indice
  `tenants_devise_figee`) des qu'une commande existe, pour tous les roles.
- `payments.currency` NOT NULL, remplie a l'insertion par declencheur avec la devise du
  restaurant (valeur imposee), historique repris avec la devise actuelle (jamais
  changee jusqu'ici sans garde : c'est la meilleure valeur connue).
- Reglages : la liste des devises est grisee avec l'explication quand des commandes
  existent ; le refus de la base est traduit en message clair.

## 6. D8 : limites de debit

Les cles ne sont plus l'IP seule. Commande : `(restaurant, appareil)` a 20/min, ou
l'IP a defaut d'identifiant d'appareil. Code promo : `(restaurant, code, appareil)` a
3/h. L'identifiant d'appareil est un UUID tire au premier passage et envoye dans le
corps (il voyage donc avec la file hors ligne). Comme un script peut changer
d'identifiant, deux filets par IP restent dans `rate-limit.ts` (fichier protege, deux
ajouts) : 120 commandes/min par (IP, restaurant), 30 reclamations/h par (IP,
restaurant, code). Aucune protection retiree : les seuils par IP sont relevés pour ne
plus bloquer une salle sur un seul Wi-Fi, et le seuil historique s'applique a
l'appareil.

## 7. D9 : offert annulable

`public.cancel_comp(p_order_id, p_tenant_id, p_reason)` : DEFINER, poste `owner` ou
`manager` actif (ou super admin), seulement si `comped_at` est dans la journee de
service en cours (`private.debut_journee_service`). Remet la commande a encaisser,
efface les colonnes de l'offert, ecrit le journal d'audit dans la meme transaction
(ancien motif, montant, auteur, motif d'annulation). Refus clair sinon.

## 8. 3.10 : creation de commande

- Etape 5 : `create_order_with_items` gagne `p_awaiting_validation` et attribue
  lui-meme le numero (`next_order_number`) quand `p_order_number` est NULL, DANS la
  transaction : plus de trou de numerotation en cas d'echec, plus de numero "hors
  sequence". `next_order_number` compte par journee de service du restaurant (fuseau
  et heure de debut), plus par jour UTC.
- Etape 8 : la meme fonction refuse (23514, indice `orders_total_incoherent`) un total
  different de `max(0, somme des lignes - remise) + taxes + service`, la somme des
  lignes etant `quantite x (prix + options)` en unites mineures.

## 9. Tests

Chaque regle SQL a un test pgTAP avec temoin positif et negatif :
`supabase/tests/rls/lot_commandes_*.test.sql`. Vitest couvre le code (signature,
route, file, limites, services).
