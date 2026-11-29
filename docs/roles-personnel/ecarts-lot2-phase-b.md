# Lot 2, phase B (code applicatif) : ecarts avec la conception

Dates : 2026-11-28 et 2026-11-29. Chaque ecart dit ce que la conception ecrivait, ce qui a ete fait, pourquoi, et s'il reste une decision a prendre. Les preuves citees sont dans `preuves-lot2-phase-b.md`.

## Ecarts qui corrigent un defaut

### B9. Le rechargement par le service worker figeait l'onglet (D.1 ligne 4, N8)

- Conception : a son activation, le worker recharge les onglets cuisine par `client.navigate(client.url)`.
- Mesure sur le banc : ecrit tel quel et attendu dans l'activation, l'onglet restait fige. La navigation est servie par ce meme worker, qui ne recoit aucune requete tant que son activation n'est pas terminee.
- Fait : le worker prend d'abord la main des onglets (`clients.claim()`, sans quoi `navigate` est refuse), lance la navigation et ne l'attend pas. Il ne recharge que pour une MISE A JOUR, jamais a la premiere installation (aucun ancien code a remplacer, et le rechargement couperait le premier service). Prouve : onglet ancien recharge 4 s apres la verification de mise a jour, onglet temoin non recharge.

### B12. L'alerte "commande prete" lisait encore `orders` pour un poste de cuisine (D.2)

- Conception : aucun changement attendu sur `useOrderReadyAlert`.
- Constat au controle visuel : montee dans tout l'espace admin, elle emettait une lecture de `orders` et un abonnement pour le chef et le cuisinier, qui ne lisent plus cette table et n'ont aucune commande "a eux" a servir.
- Fait : elle est inactive pour qui ne lit pas les commandes (niveaux L3 et L4). Test avec temoin.

## Ecarts de perimetre, sans decision a prendre

### B1. Quel identifiant ecrit par quel chemin (D.1 lignes 5, 6 et 7)

- Conception : tout ancien `orders.id` recu par les actions de cuisine est traduit et ecrit par la vue.
- Constat : ces actions servent aussi la fiche commande, la salle et la caisse, qui envoient `orders.id` a bon droit.
- Fait (`src/services/order/kitchen-target.ts`) : un identifiant de cuisine s'ecrit TOUJOURS par les vues, pour tous les postes (remarque E2 de la phase A : un chef avec les rapports d'argent lit `orders` mais ne l'ecrit que par les vues). Un `orders.id` venu d'un membre qui ecrit la table (`orders.take`) garde le chemin d'avant. Un `orders.id` venu d'un membre qui ne l'ecrit pas est un ancien ecran ou un geste en file : il est traduit, ecrit par la vue et journalise `cuisine_ecriture_par_vue_depuis_orders_id`. Ce chemin est PERMANENT (correction du 2026-11-29, voir `ecarts-lot2-corrections.md`, M1) : il sert aussi un membre qui a `kitchen.track` sans `orders.take` et qui agit depuis la page Commandes.
- Ligne 7 (`assert-tenant-serving.ts` accepte `kitchen_id`) : inutile. La resolution rend le vrai `orders.id`, passe tel quel a la garde ; le fichier n'est pas modifie.

### B2. Deux requetes pour l'ecran cuisine

PostgREST ne relie pas les deux vues (ecart E12 de la phase A). La seconde requete filtre par les identifiants de la premiere, par lots de 80 pour garder l'adresse courte.

### B3. La salle garde l'occupation des tables sur l'accueil (D.1 ligne 10)

La conception reserve `table_sessions` aux niveaux L1 et L1c. La table ne porte ni montant ni identifiant de commande, la base ne la ferme pas, et l'ecran de service la lit deja : l'accueil du serveur garde sa tuile "Tables actives". Les postes de cuisine ne la lisent plus (la tuile disparait pour eux).

### B4. Le selecteur de periode de l'accueil est reserve a `reports.money`

Sans ce droit, seule la journee en cours est lisible en entier ("aucun total ampute"). Le selecteur (Hier, 7 jours, 30 jours) n'est donc plus propose, et la periode est forcee a "Aujourd'hui" cote donnees.

### B5. Filtre explicite de la liste des commandes du poste de caisse (decision du responsable sur E3)

- Fait : pour un poste de caisse sans `reports.money`, la page Commandes et son rafraichissement portent le filtre de `src/lib/orders/cashier-window.ts` (journee de service lue en base, plus les notes non soldees). Mesure a 50 000 commandes : le compte passe de 306,6 ms et 48 348 lignes ecartees a 44,0 ms et 44 lignes ecartees, avec les quatre index de branche.
- Consequences a connaitre :
  1. Le filtre agit des le deploiement du CODE, avant L2-B : le caissier ne voit plus l'historique dans la page Commandes des ce jour (la conception annoncait ce changement pour le jour de L2-B).
  2. Ses propres commandes anciennes et les commandes sans serveur de la veille (34 lignes sur le jeu de mesure) ne sont pas dans la liste, alors que la politique les lui laisse. Ses ventes sont dans "Mes ventes".
  3. La borne est celle du chargement de la page : apres l'heure de bascule, la liste garde la veille jusqu'au prochain chargement. La base, elle, suit l'heure.
- Une phrase l'explique a l'ecran. La fiche d'une commande que le caissier ne lit plus affiche la page "introuvable" standard, sans message propre.

### B6. Les rapports avances s'ouvrent aussi avec `reports.menu` (D.1 ligne 12)

La conception ne nommait que `/reports`. Les marges par plat et les pertes sont des fonctions de carte et vivent sur `/reports/advanced` : la page s'ouvre avec l'un ou l'autre droit, et chaque bloc d'argent (comparaison de periodes, heures de vente, moyens de paiement) n'est monte et n'est appele qu'avec `reports.money`.

### B7. `get_venue_top_items` n'a pas d'ecran pour le chef (D.1 ligne 15)

La page des rapports par espace reste a `reports.money` (decision de la ligne 12) : elle montre le chiffre par espace. La fonction rend bien `revenue` a NULL sans ce droit (phase A), mais aucun ecran ne l'appelle pour un chef.

### B8. La cloche partage une ligne de notification

La ligne "nouvelle commande" est commune a tout le restaurant, avec le lien `/orders`. Le lien est resolu au clic selon les droits (`orderLandingPath`) : un poste de cuisine va a son ecran. Meme regle pour l'adresse ouverte par le push.

### B10. Jamais deux rechargements automatiques en moins de cinq minutes

Garde ajoutee au rechargement automatique de l'ecran cuisine, pour qu'un deploiement en cours (deux versions servies en alternance) ne fasse pas tourner l'ecran en boucle.

### B11. La cle de version du cache passe par une propriete

Aucune variable publique ne porte la version. Elle est lue cote serveur (`APP_VERSION`) et passee a `QueryProvider`, qui en fait le `buster`.

### B13. Fuseau sans pays

Le defaut de la base est `Africa/Douala` (pays par defaut : Cameroun). Sans pays, les ecrans calculent `Africa/Abidjan` (defaut de l'application, inchange). Les trois ecrivains ecrivent le fuseau avec le pays, et n'ecrivent rien si le pays n'est pas dans la saisie. Un restaurant sans pays qui n'a jamais ete reenregistre est donc signale en ecart par `scripts/verifier-fuseaux-restaurants.ts` (une heure de difference) ; la reprise le corrige.

### B20. Refus 42501 (D.1 ligne 22)

Les deux appelants sont deja gardes en amont par le meme droit (action des ardoises : `orders.pay` ; dialogue du rapport de stock : page a `inventory.view`). Le refus de la base est tout de meme traduit ("Votre role ne permet pas de consulter les ardoises") et n'est plus reessaye.

### B21. Cache et droits (F.2)

Le plan de tests demandait "une requete d'argent n'est pas ecrite dans le cache pour un poste L3". La conception a abandonne ce filtrage (C.10, N14) : seul le `buster` de version existe, et un poste L3 n'emet plus aucune requete d'argent. Le test porte sur le `buster` et sur l'absence de requete.

### B22. "Mes commandes du jour" du serveur

Le compteur de l'accueil d'un poste de salle vient de `get_my_sales`, qui exige `reports.own`. Un serveur a qui le proprietaire retire ce droit voit 0.

## Limites des preuves

### B14. Controle visuel avec la politique de securite du contenu contournee

Un build de production n'autorise que l'origine de l'application et `*.supabase.co`. La pile locale est sur un autre port : le navigateur de test a ete lance avec `bypassCSP`. `next.config.mjs` et `src/lib/csp.ts` ne sont pas modifies.

### B15. 320 captures prises, 39 versees au depot

Toutes les combinaisons ont ete rendues et mesurees (`captures-lot2/mesures.json`). Le depot recoit une capture par poste et par ecran ouvert, en faisant tourner largeurs et themes, plus les captures ciblees (2,7 Mo).

### B16. Deux tests du harnais de parcours echouent hors du lot

`02` (recherche de carte) et `07` (coupon), a l'identique avec l'ancien et le nouveau code. Non corriges ici, non rejoues sur une base sans L2-A.

### B17. Rappels : chemin non exerce par vraie requete

La tache planifiee a tourne sans erreur avec les deux codes, mais aucun rappel n'etait du sur le jeu de test. Les cles sur `kitchen_id` et la resolution par `kitchen_id` sont prouvees par les tests unitaires ; la reprise des cles par les tests pgTAP de la phase A.

### B18. Point 8 : les 24 heures d'inactivite ne sont pas reproduites

Voir la section 5 des preuves. Etabli : sans verification de mise a jour, un onglet ancien n'est jamais recharge ; avec, il l'est en 4 s.

### B19. Temps reel sous charge : machine occupee, limite de debit locale

Les delais sont des majorants (charge systeme entre 65 et 100 pendant les mesures). A 165 changements par seconde, la pile locale coupe par sa limite de debit ; a 8 par seconde, tout est recu.

## Constat hors du lot (corrige le 2026-11-29, voir `ecarts-lot2-corrections.md`, M3)

L'ecran cuisine borne ses listes a minuit de l'APPAREIL (`setHours(0, 0, 0, 0)`, code d'avant le lot, inchange). Observe pendant les preuves : a 00 h 12, les tickets ouverts la veille au soir ne sont plus sur l'ecran, alors que les vues les rendent. Pour un etablissement ouvert apres minuit, c'est le meme defaut que celui que la decision 7 corrige pour la caisse. A decider : borner l'ecran cuisine par le statut seul (les vues bornent deja a 24 heures) ou par la journee de service.

## Ce que la phase B ne fait pas

1. Appliquer L2-A ou L2-B en production, et les controles E.0 sur la production.
2. Deplacer L2-B dans `supabase/migrations/` et adapter les cinq fichiers pgTAP recenses par la phase A.
3. Lancer la reprise des fuseaux en production (`scripts/verifier-fuseaux-restaurants.ts --write`), apres le deploiement du code.
4. La page de confirmation de commande du convive n'a pas de test propre : le cas "montants absents" est couvert par la page de detail et par la liste.

## A dire au proprietaire

1. Rapports de la carte (decision 6) : avec la quantite, le pourcentage de cout matiere et le cout de ses recettes (`inventory.view`), un chef peut recalculer le chiffre d'un plat, a l'arrondi pres. Les prix de la carte sont publics de toute facon. Limite acceptee.
2. Poste de caisse : la page Commandes ne montre plus que la journee de service et les notes non soldees des la mise en ligne du code, avant meme la fermeture en base.
3. Reglages, onglet Facturation : nouveau champ "La journee de service commence a", 06:00 par defaut.
