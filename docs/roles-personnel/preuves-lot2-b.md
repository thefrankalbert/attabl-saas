# Lot 2, L2-B (fermeture des lectures d'argent) : preuves

La migration `20261203120000_lot2_b_fermeture_lectures_argent.sql` (ex fichier differe) est maintenant une vraie migration, rejouee par `scripts/run-pgtap.sh`. Elle ne s'applique en production qu'apres le critere des 72 heures (voir `deroule-production-lot2.md`, etape 6).

## Ce qui change dans le depot

- Le fichier differe est deplace dans `supabase/migrations/`, son retour arriere dans `supabase/retour-arriere/20261203120000_retour_lot2_b.sql`.
- L'assistant de test `supabase/tests/appliquer_lot2_b.sql` est supprime, ainsi que ses inclusions dans douze fichiers de test. Les assertions sont inchangees.
- `lot2_notifications_sans_montant` lit desormais le bloc de nettoyage dans `supabase/migrations/`.

## Tests existants adaptes (une ligne par fichier, intention conservee)

| Fichier                             | Cause                                                                                                                                                                                                                                                                                                             |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `argent_orders_pay.test.sql`        | le chef ne lit plus `orders` : il fait avancer la commande par `kitchen_orders` (id = `kitchen_id`) et son annulation est refusee en 42501 par la vue ; ses ecritures directes (pourboire, quantite, sortie de la note de table) touchent 0 ligne et le refus se prouve par relecture hors du role (7 assertions) |
| `postes_ecritures_reelles.test.sql` | la relecture sous le jeton d'un serveur prive de `orders.take` rendait NULL (il ne lit plus `orders`) : relue hors du role ; le chef change le statut par `kitchen_orders`                                                                                                                                        |
| `statut_cuisine_garde.test.sql`     | le cuisinier ecrivait `orders` et `order_items` directement : ses temoins passent par `kitchen_orders` et `kitchen_order_items` ; les refus du caissier et du serveur sont inchanges                                                                                                                              |
| `lot3_write_roles.test.sql`         | le serveur ne lit plus `house_accounts` : la relecture du compte maison se fait hors du role                                                                                                                                                                                                                      |
| `revue_lot_a.test.sql`              | le test cherchait `payments` dans le texte de la politique DELETE de `orders` ; elle passe par la fonction `private.commande_a_un_paiement` (ecart E1) : il verifie la politique et le corps de la fonction                                                                                                       |

Aucun rouge inexplique : tous les echecs de la suite relevent de L2-B. Les dix-huit fichiers `lot2_*` sont verts sans l'assistant supprime.
