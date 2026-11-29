# Lot 2, phase A (base de donnees) : ecarts avec la conception

Date : 2026-11-28. Chaque ecart dit ce que la conception ecrivait, ce qui a ete mesure, ce qui a ete fait, et s'il reste une decision a prendre. Les preuves citees sont dans `preuves-lot2-phase-a.md`.

## Ecarts qui corrigent un defaut de la conception

### E1. La politique DELETE de `orders` fermait un cycle (C.2)

- Conception : `payments` herite de `orders` par `EXISTS (SELECT 1 FROM orders ...)`.
- Mesure : la politique DELETE existante de `orders` lit `payments` ("une commande qui a un paiement ne se supprime pas"). Avec L2-B, `orders` lit `payments` qui lit `orders` : PostgreSQL refuse toute suppression de commande par `42P17 infinite recursion detected in policy for relation "orders"`. Trois tests existants le montraient (`garde_argent`, `argent_write_roles`, `revue_lot_a`).
- Fait : L2-B cree `private.commande_a_un_paiement(uuid)` (`SECURITY DEFINER`) et recree la politique DELETE avec elle. Second gain : l'autorite sur l'argent (quatre droits) n'implique pas `reports.money` ; sans cette fonction, "aucun paiement" aurait ete vrai a tort pour une personne qui ne lit pas les paiements anciens. Le retour arriere remet la politique d'origine.

### E2. Un poste de cuisine ecrivait encore toutes les commandes par un UPDATE sans filtre (C.2, C.3)

- Conception : fermer la LECTURE suffit, "le chef ne modifie plus `orders` directement".
- Mesure : PostgreSQL n'applique la politique SELECT a un UPDATE que si la requete lit une colonne. Sous le jeton du chef, `update public.orders set status = 'served'` (sans WHERE) a modifie les 8 commandes du restaurant : la politique UPDATE admettait encore `kitchen.track`.
- Fait : L2-B recree "Order managers can update own tenant orders" sur `orders.take` seul. La cuisine ecrit par la vue `kitchen_orders`, qui ne depend pas de cette politique. `order_items` n'a pas le defaut (sa politique UPDATE lit deja `orders`).
- Attenuation mesuree : PostgREST refuse lui-meme un `PATCH` sans filtre (400, "UPDATE requires a WHERE clause"). Le defaut n'etait donc atteignable que par un filtre qui ne lit aucune colonne, ou si ce reglage change. La base ne doit pas en dependre.
- Consequence sur un test de la conception (W4) : "sous le jeton d'un poste de cuisine, ecrire `caisse_at` leve 42501". Le cuisinier ne touche plus aucune ligne : 0 ligne, aucune erreur. Le serveur, lui, recoit bien 42501.
- A VERIFIER EN PHASE B : une personne qui n'aurait QUE `kitchen.track` et `reports.money` (un chef a qui on donne les rapports d'argent) lit `orders` mais ne l'ecrit que par les vues. Le code de cuisine doit donc passer par les vues pour tous, pas seulement pour les postes sans lecture.

### E4. `tenants.timezone` n'etait ecrivable par aucun membre (C.1)

- Conception : declencheur qui appelle `public.assert_valid_timezone`.
- Mesure : cette fonction n'est executable que par `service_role`. Sous le jeton du proprietaire, toute ecriture de `timezone` levait 42501, fuseau valide compris.
- Fait : `private.valider_fuseau_restaurant()` est `SECURITY DEFINER`. Teste : fuseau inconnu 22023, fuseau valide accepte, sous le jeton du proprietaire.

### E17. Une ecriture "aveugle" pouvait rouvrir l'historique a la caisse (C.2, C.12 ; revue de securite du 2026-11-28)

- Conception : la marque `caisse_at` se pose quand le paiement change sous le jeton d'un membre ; la politique UPDATE de `orders` ne regarde que le droit.
- Constat : un UPDATE sans filtre n'est pas juge par la politique SELECT (meme mecanisme que E2). Un membre pouvait donc changer le paiement de commandes qu'il ne LIT pas ; elles entraient alors dans sa fenetre du jour (non soldees, ou marquees) et il lisait l'historique reserve a `reports.money`.
- Mesure : le caissier par defaut est deja arrete par les gardes d'argent du lot 1 ("une commande reglee ne se deregle pas sans l'autorite argent", "l'horodatage du paiement ne se reecrit pas"). Le cas REEL est la personne a qui le proprietaire donne les quatre droits d'argent sans `reports.money` : sans garde, son remboursement aveugle marquait les trois anciennes commandes soldees du jeu commun et il les lisait.
- Fait, deux gardes :
  1. L2-B : la politique UPDATE de `orders` exige que la ligne soit lisible par l'appelant, par `private.commande_lisible(id)`. La fonction est en plpgsql et s'execute avec les droits de l'appelant : sa requete subit la politique SELECT, sans recopier le predicat ni fermer de cycle.
  2. L2-A : le declencheur ne pose `caisse_at` que si l'appelant lisait deja la commande.
- Test : `lot2_ecriture_aveugle_ne_rouvre_rien.test.sql` (13 assertions). Temoins : garde 1 retiree, la garde 2 seule tient ; les deux retirees, il lit les trois commandes.
- Cout : une lecture par cle primaire par ligne modifiee dans `orders` par un membre.

## Ecart de performance, a trancher

### E3. Le plan du poste de caisse n'utilise pas les index de branche (C.7, W3)

- Conception : `BitmapOr` de quatre acces indexes, et le plan doit NOMMER `idx_orders_non_soldees`.
- Mesure, 50 012 commandes pour un restaurant : la liste des commandes du caissier sans filtre de date passe par `idx_orders_tenant`, lit 50 011 lignes pour en rendre 1 623, en 61 ms (cible 50 ms). `payments` sans filtre : parcours sequentiel, 85 ms ; somme : 109 ms. Les bornes de journee ne sont connues qu'a l'execution, l'optimiseur leur donne sa selectivite par defaut et prefere un index sur `tenant_id` seul. Essais sans effet : un seul restaurant, `enable_seqscan = off`, suppression des autres index sur `tenant_id`.
- Ce qui tient : aucune requete de cuisine ni de serveur ne depasse 33 ms ; l'equivalence du predicat et de l'index est prouvee (la branche stockee, posee en filtre, utilise l'index, avec temoin).
- Fait : les trois index de la conception sont crees (ils servent des qu'une requete porte son propre filtre). L'index de repli `(tenant_id, created_at)` n'a PAS ete ajoute : le plan ne l'aurait pas choisi davantage. Le test `lot2_predicat_non_soldee` verrouille "aucun parcours sequentiel de `orders`" et l'equivalence, pas le nom de l'index dans le plan de la liste.
- Portee reelle : avant L2-B, la meme requete sans filtre rend les 50 012 lignes. Les ecrans de caisse filtrent deja par date ou par statut. Le cout est celui d'une lecture de l'historique du restaurant par requete NON filtree.
- DECISION A PRENDRE avant L2-B : accepter ces temps (au-dessus de la cible de 11 ms pour la liste, de 35 a 59 ms pour `payments`), ou reecrire la politique. Piste : faire porter par chaque requete de caisse du code (phase B) un filtre de date explicite, et le mesurer.

## Ecarts de forme, sans decision a prendre

### E5. Suivi du convive : les options perdent aussi leur prix apres 24 heures (C.8)

La conception liste sept montants. `modifiers` porte le prix de chaque option. L2-B le fait passer par `private.sans_prix` apres 24 heures : plus strict que le texte, dans son esprit ("aucun montant apres 24 heures"). Teste des deux cotes.

### E6. `get_venue_top_items` ne recoit pas de colonnes de pourcentage (C.5)

La conception dit "pourcentages toujours rendus, colonnes ajoutees si elles manquent" pour `get_dish_margins` ET `get_venue_top_items`. Cette seconde fonction ne connait aucun cout : il n'y a rien a calculer. Sa signature est inchangee, `revenue` est NULL sans `reports.money`. `get_dish_margins` recoit `food_cost_pct` et `margin_pct` (arrondis a une decimale), donc `DROP` puis `CREATE` avec droits et proprietaire reposes ; les trois autres fonctions gardent leur signature (`CREATE OR REPLACE`).

### E7. Classement des rapports de la carte sans montant

`get_dish_margins` et `get_stock_losses_report` etaient tries par le montant. Sans `reports.money`, ils sont tries par la quantite : l'ordre des lignes ne revele pas le classement en argent. Avec `reports.money`, l'ordre est celui d'avant.

### E8. Ecrivain de `orders` absent du releve C.12

`src/services/order-annotation.service.ts` ecrit `orders` sous le jeton d'un membre. Il ne change ni `payment_status`, ni `paid_at`, ni le statut : il ne pose pas la marque. A l'inverse, `anonymize_closed_tenants` et `destock_order`, cites par la conception, n'ecrivent pas `orders`.

### E9. `private.sans_prix` : la cle `name_fr` s'ajoute a la liste blanche

Cles relevees dans le code : `modifiers` `{name, price}`, `selected_variant` `{id, name_fr, price}`. Liste blanche : `id`, `name`, `name_fr`, `name_en`, `label`. Sans `name_fr`, la cuisine ne verrait plus le nom de la variante.

### E10. Deux gardes ajoutees sur les colonnes d'identifiant de cuisine

- `orders.kitchen_id` : le declencheur de la marque de caisse remet aussi l'ancienne valeur quand un membre tente de la reecrire (les lignes, le stock et les rappels la portent).
- `order_items.order_kitchen_id` : le declencheur passe a l'insertion ET quand `order_id` ou `order_kitchen_id` est modifie ; la colonne suit toujours la commande.

### E11. La politique Realtime compare aussi le sujet de la ligne

Ajout de `realtime.messages.topic = (SELECT realtime.topic())`. Sans lui, une lecture SQL directe de `realtime.messages` avec le sujet du canal cuisine rendait aussi les lignes des autres canaux, dont la diffusion publique `order:<orders.id>`. Le schema `realtime` n'est pas expose a l'API ; la condition ne coute rien et l'autorisation Realtime fonctionne avec elle (prouve par vraies connexions).

### E12. PostgREST ne relie pas les deux vues

Repli prevu par la conception : l'ecran cuisine fera deux requetes. Aucune cle etrangere n'a ete ajoutee pour forcer la relation.

### E13. Fichier d'application de L2-B dans les tests

L2-B attend dans `supabase/migrations-differees/`, qu'aucun outil ne lit. Ses tests l'appliquent dans leur propre transaction par `supabase/tests/appliquer_lot2_b.sql` (BEGIN et COMMIT retires a la volee), puis `rollback`. Le jour ou le fichier est deplace dans `migrations/`, ce script ne fait plus rien et les tests restent valables. Le reste de la suite tourne sur l'etat reel du depot (L2-A seule).

### E14. Amorce des tests : objets Realtime

`supabase/tests/bootstrap.sql` recoit `realtime.messages`, `realtime.send` et `realtime.topic`, recopies de la pile Supabase locale. Sans eux la politique n'etait pas creee sur le banc et chaque ecriture de commande emettait un avertissement.

### E15. Reprise des mouvements de stock sans condition de restaurant

L'instruction de la conception est reprise telle quelle (sans `tenant_id`). Une premiere ecriture filtrait par restaurant alors que le controle de fin ne le faisait pas : un mouvement pointant vers la commande d'un autre restaurant aurait annule la migration. Les deux sont alignes.

### E16. Retour arriere de L2-B ecrit des maintenant

La tache ne demandait que celui de L2-A. Celui de L2-B (`supabase/retour-arriere/A_DATER_retour_lot2_b.sql`) est genere par programme et teste (0 ecart). Il garde l'accent d'un commentaire d'origine de `get_orders_for_tracking` : c'est le corps exact de la production.

## Ce que la phase A ne prouve pas

1. Point 8 de la section 0 (service worker, onglet ancien) : phase B.
2. Journaux de l'API en PRODUCTION (point 9) : prouve seulement sur la pile locale.
3. Temps reel sous charge (200 changements, 5 abonnes de caisse) : non mesure.
4. Parcours a l'ecran et repetition "ancien code contre la base apres L2-A" (E.1) : phase B, avant d'appliquer L2-A en production.
5. Controles E.0 sur la production (publication reelle, valeurs de `payment_status`, reglages a reprendre) : lecture seule a faire le jour venu.

## A dire au proprietaire

Rapports de la carte (decision 6) : le chef lit la quantite vendue et le pourcentage de cout matiere de chaque plat. Il a aussi `inventory.view`, donc le cout de chaque recette. Avec ces trois nombres il peut recalculer le chiffre d'affaires d'un plat, a l'arrondi pres (une decimale). La decision demande ces pourcentages : ils sont rendus. Si ce calcul gene, la parade est de ne rendre les pourcentages que par tranches, ou de retirer `reports.menu` a la personne.
