# Lot 2, tour de corrections : preuves

Date : 2026-11-29. Branche `feat/roles-lot2-lectures-argent`. Rien n'a ete applique en production, aucun identifiant de production n'a ete lu, `supabase db push` n'a pas ete lance, aucun fichier protege n'a ete touche.

Bancs utilises :

- **Banc pgTAP** : bases jetables dans le Postgres local `127.0.0.1:57322`, chargees par `scripts/run-pgtap.sh`. Toutes supprimees a la fin (0 base `corr_*` restante).
- **Pile Supabase dediee `lot2b`** (ports 57920 a 57929), demarree pour les preuves par vraies connexions, puis arretee et effacee (`supabase stop --no-backup` : 0 conteneur et 0 volume restants). Les piles `bancattabl`, `lot4-rapports` et `web` n'ont pas ete touchees. Restaurant de test `attabl-qa` (script `seed-qa.ts`, 6 comptes) et un cuisinier ajoute a la main.
- **Ancien code** : `origin/main` (`7d4aacd9`) extrait par `git archive` dans un dossier temporaire, avec ses dependances (meme `pnpm-lock.yaml`), supprime a la fin.

Chaque preuve porte un temoin : un cas ou la meme mesure repond dans l'autre sens.

## 1. Portes

| Porte                                     | Resultat                                                            |
| ----------------------------------------- | ------------------------------------------------------------------- |
| `pnpm typecheck`                          | PASS                                                                |
| `pnpm lint --max-warnings 0`              | 0 avertissement                                                     |
| `pnpm format:check`                       | OK                                                                  |
| `pnpm test`                               | 524 fichiers, 6 053 sur 6 053 (avant ce tour : 519 fichiers, 5 986) |
| `pnpm build`                              | OK                                                                  |
| pgTAP complet (L2-A, L2-B dans ses tests) | 103 fichiers, 2 760 sur 2 760 (avant ce tour : 100 fichiers, 2 677) |

## 2. Repetition : l'ANCIEN code contre la base apres L2-A corrigee

Ancien code servi par `next dev`, base chargee SANS L2-A, puis L2-A appliquee par-dessus (l'ordre de la production).

| Controle                                                                                | Resultat                                                   |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Parcours `03` (equipe et droits), `04` (service et commandes), `08` (isolation)         | 16 tests verts sur 16                                      |
| Pages cuisine, commandes (chef, caissier, serveur), caisse                              | 200 partout                                                |
| Chef, statut `pending` vers `preparing` avec `orders.id` (ce que l'ancien ecran envoie) | 200, la base passe a `preparing`, `caisse_at` reste nul    |
| Chef, bouton "Termine"                                                                  | 200, `delivered`, `served_at` pose                         |
| Temoin : le chef annule une commande                                                    | refuse ("Permissions insuffisantes"), la base ne bouge pas |
| Temoin : l'ancien code recoit un `kitchen_id`                                           | "Commande introuvable", attendu                            |
| Suivi du convive, anonyme, vrai `orders.id`                                             | 1 ligne, total rendu                                       |
| Temoin : suivi avec un `kitchen_id`                                                     | 0 ligne                                                    |
| Chef, lecture de `orders` par l'ancienne requete de l'ecran cuisine                     | 9 lignes (L2-A ne retire rien)                             |

### Rappels : le chemin est cette fois exerce par de vraies requetes

La phase B n'avait aucun rappel du sur son jeu (ecart B17). Ici deux commandes en attente et une commande prete ont ete vieillies pour que des rappels soient dus.

| Etape                                                                                                          | Tache des rappels      | Rappels ouverts | Notifications |
| -------------------------------------------------------------------------------------------------------------- | ---------------------- | --------------- | ------------- |
| Ancien code, base sans L2-A, premier passage                                                                   | 6 envois               | 10              | 6             |
| Temoin : second passage                                                                                        | 0 envoi, 0 solde       | 10              | 6             |
| L2-A corrigee appliquee, ancien code                                                                           | **0 envoi, 0 solde**   | 10              | 6             |
| Temoin du defaut : les cles sont reprises avant l'ancien code (ce que faisait L2-A avant ce tour), ancien code | 0 envoi, **10 soldes** | **0**           | **0**         |
| Meme etat, second passage                                                                                      | 0 envoi, 0 solde       | 0               | 0             |

Le defaut d'origine n'etait pas une alerte en double mais une alerte PERDUE : l'ancien code soldait ses 10 rappels et retirait les 6 notifications de la cloche, alors que les commandes attendaient toujours, et ne les renvoyait pas. L'etat a ete remis (10 rappels, 6 notifications) avant la suite.

Conclusion : L2-A corrigee ne retire rien a l'ancien code, rappels compris.

## 3. Le NOUVEAU code, par vraies requetes

Nouveau code servi par `next dev`, meme base, L2-A seule puis L2-A et L2-B.

| Controle                                                           | L2-A seule                                                                                        | L2-A et L2-B                            |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Tache des rappels, premier passage apres l'ancien code             | 0 envoi, 0 solde ; les 10 cles passent de `orders.id` a `kitchen_id` ; 6 notifications inchangees | sans objet                              |
| Second passage                                                     | 0 envoi, 0 solde                                                                                  | 0 envoi, 0 solde, 0 cle sur `orders.id` |
| Chef, page Commandes (decision 3)                                  | 307 vers `/unauthorized`                                                                          | idem                                    |
| Chef, statut avec un `kitchen_id`                                  | 200, la base avance                                                                               | 200, la base avance                     |
| Chef, statut avec un ancien `orders.id`                            | 200, traduit, ligne `cuisine_ecriture_par_vue_depuis_orders_id` journalisee                       | 200, idem                               |
| Temoin : le chef annule                                            | refuse                                                                                            | refuse                                  |
| Chef, lecture de `orders`                                          | 8 lignes                                                                                          | **0 ligne**                             |
| Chef, lecture de `kitchen_orders`                                  | 8 lignes                                                                                          | 8 lignes                                |
| Parcours `03`, `04`, `08` (17 tests, dont le nouveau test du chef) | 17 sur 17                                                                                         | 17 sur 17, quatre passages de suite     |

Le nouveau test du parcours `03` lit, sous la session du chef, la fonction que la page des rapports appelle : au moins une ligne (une vente vient d'etre encaissee par le test precedent), des quantites, aucun montant ; la synthese d'argent lui est refusee (42501). Temoin : le gerant, memes fonctions, voit le montant.

## 4. S1, conformite 1 et S2 par vraies requetes a l'API de la base

Pile `lot2b`, L2-A et L2-B, sous le jeton de vrais comptes (`supabase-js`, cle publique).

| Tentative                                                                                             | Resultat                                                     |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Caissier : `PATCH orders` avec `server_id` = sa ligne, sur tout le restaurant (14 commandes lisibles) | REFUSE 42501 ; 0 commande ne porte le caissier comme serveur |
| Meme tentative AVANT la regle "commande ouverte" (temoin, ecart C2)                                   | acceptee, 14 lignes                                          |
| Caissier : lecture d'une commande QR soldee, creee une seconde avant le debut de sa journee           | 0 ligne                                                      |
| Temoin : le serveur lit cette commande (decision 2, 24 heures)                                        | 1 ligne                                                      |
| Temoin : le gerant la lit                                                                             | 1 ligne                                                      |
| Serveur 1 prend la commande de serveur 2                                                              | 0 ligne touchee (il ne la lit pas)                           |
| Serveur 1 attribue une commande libre a serveur 2                                                     | REFUSE 42501                                                 |
| Temoin : serveur 1 prend en charge la commande libre                                                  | acceptee                                                     |
| Temoin : le gerant la reaffecte                                                                       | accepte                                                      |
| Gerant prive de `reports.money` : `PATCH tenants` avec une autre heure de journee                     | REFUSE 42501                                                 |
| Temoin : le meme enregistre un autre reglage, heure inchangee                                         | accepte                                                      |
| Temoin : le gerant normal change l'heure                                                              | accepte                                                      |
| Cuisinier : `get_restaurant_day_start`                                                                | le debut de la journee de service                            |
| Cuisinier : `get_service_day_start` (borne de caisse)                                                 | NULL                                                         |
| Caissier : les deux bornes                                                                            | egales                                                       |

## 5. Tests ajoutes, chacun avec son temoin

### pgTAP

| Fichier                                                  | Ce qu'il prouve                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lot2_serveur_de_commande.test.sql` (nouveau, 22)        | appropriation de masse par un caissier refusee ; commandes libres prises par un caissier non lues le lendemain ; commande d'un collegue, attribution a un collegue, retrait de soi, ligne d'un autre restaurant, commande libre deja soldee, reaffectation par un gerant qui a `settings.edit` sans `reports.money` : refuses ; QR de la veille non lue par le caissier. Temoins : prise en charge d'une commande libre, reaffectation par le gerant, cle de service, lecture par le serveur |
| `lot2_journee_pour_tous_et_garde.test.sql` (nouveau, 24) | debut et fin de journee sur des instants fixes (les memes que le test Vitest) ; `get_restaurant_day_start` pour tout membre actif, NULL pour un non membre et un membre desactive, egale a la borne de caisse ; garde du reglage (heure, fuseau) sans `reports.money`. Temoins : le meme membre enregistre sans changer l'heure, le gerant change l'heure, la cle de service passe                                                                                                           |
| `lot2_gardes_rapports.test.sql` (191 a 198)              | cout des pertes rendu au chef (`inventory.view`), NULL sans ce droit ; fenetre de 2 secondes : le chef recoit la journee entiere (10), le gerant la fenetre (4), sur les trois fonctions de carte                                                                                                                                                                                                                                                                                            |
| `lot2_reglages_par_personne.test.sql` (17 a 22)          | le caissier ne lit pas la commande ancienne dont il est le serveur ; sans `reports.own`, ni commande ancienne, ni encaissements, ni `get_my_sales` ; le serveur sans `reports.own` garde son travail en cours et perd son historique                                                                                                                                                                                                                                                         |
| `lot2_reprise_rappels.test.sql` (8 a 15)                 | la reprise par la fonction : bornee par la date, exacte, sans effet a la seconde passe, sans echec sur un doublon, reservee a la cle de service                                                                                                                                                                                                                                                                                                                                              |
| `lot2_vues_cuisine.test.sql` (19 a 20)                   | la vue rend `delivery_address`                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `lot2_aucun_identifiant_commande_en_cuisine.test.sql`    | la fonction nouvelle a son cas : le parcours generique la couvre                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `lot2_series_par_jour.test.sql` (nouveau, 17)            | les series par jour suivent la journee de service : la vente de 02:00 est a la veille avec la bascule de 06:00 (chiffre par jour, jour de la semaine de la carte des heures et du bilan hebdomadaire), semaine et mois de la comparaison commencent a 06:00. Temoin : avec une bascule a minuit, la MEME vente est au jour meme. Les gardes n'ont pas bouge (chef refuse, fonctions internes fermees)                                                                                        |
| `rapports_par_espace.test.sql` (41, inchange)            | adapte : 0 h 30 a Douala compte le 10 avec la bascule de 06:00, le 11 avec une bascule a minuit                                                                                                                                                                                                                                                                                                                                                                                              |

### Vitest (67 tests de plus)

Journee de service (`service-day.test.ts`, instants fixes partages avec pgTAP) ; periodes des rapports avec bascule (01:30, 1er du mois a 02:00, mois dernier) ; "Mes ventes" part de la journee lue en base, de minuit si la base ne repond pas ; accueil : journee de service pour L1 et L2, 24 heures glissantes pour la tuile de cuisine, compteur "cuisine" d'un chef avec "Ses propres ventes", aucun appel de `get_my_sales` sans `reports.own` ; `DashboardClient` : aucun lien vers une page refusee, pas de tuile a zero ; ecran cuisine : bornes des tickets actifs et des terminees, journee non relue a chaque rechargement ; lots de 40, reponse tronquee, adresse de livraison ; message du service worker acquitte et rechargement avec les gardes, marque du son effacee ; push : ligne de journal sans `kitchen_id`, un groupe en panne ne prive pas le suivant ; reglages : champ vide refuse, changement d'heure ou de pays refuse sans `reports.money`, liste desactivee ; refus 42501 de la base traduit ; cout des pertes selon `inventory.view` ; graphique de l'accueil par journee de service (paiement de 02:00 a la veille avec 06:00, au jour meme avec minuit) ; reprise des cles avant la recherche des rappels, panne toleree.

## 6. Rechargement de l'ecran cuisine et son (F1, M2), vrai navigateur

Build de PRODUCTION locale, service worker reel, Chromium pilote par Playwright, onglet cuisine du chef.

| Cas                                                                                                  | Observe                                                                                                                                                      |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Onglet de l'ANCIEN code, le nouveau build remplace le serveur, 20 s sans verification de mise a jour | 0 rechargement (l'ancien code ne verifie pas, comme en phase B)                                                                                              |
| Verification de mise a jour du worker declenchee                                                     | le nouveau worker interroge la page ; l'ancienne page ne repond pas ; il la recharge **5 s apres** (2 s d'attente de reponse comprises), sur le nouveau code |
| Page du NOUVEAU code, marque du son posee (temoin)                                                   | l'ecran "Appuyez pour activer le son" n'est PAS affiche                                                                                                      |
| Temoin : un message inconnu du worker                                                                | sans reponse, 0 rechargement                                                                                                                                 |
| Message `KDS_UPDATE_READY`                                                                           | la page ACQUITTE (le worker ne la recharge donc pas lui-meme) et se recharge elle-meme **1 s apres**                                                         |
| Apres ce rechargement automatique                                                                    | l'ecran "Appuyez pour activer le son" EST affiche (capture `cuisine-apres-rechargement-automatique-1280-light.png`)                                          |

Limite : le message de la phase 2 est presente a la page par le script (un second build du nouveau code aurait le meme service worker, donc aucune mise a jour reelle). Le cote worker de l'echange est exerce par la phase 1 et par le test unitaire `askPageToReload`.

## 7. Controle visuel des ecrans modifies

Build de production locale servi sur `http://localhost:3373`, pile `lot2b` avec L2-A et L2-B, 375 et 1280 px, clair et sombre.

| Ecran                                                        | Postes                                                                                                          |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| Accueil                                                      | gerant, caissier, serveur, chef, cuisinier ; chef avec "Ses propres ventes" ; serveur sans "Ses propres ventes" |
| Ecran cuisine                                                | cuisinier (tickets), chef (ecran "activer le son")                                                              |
| Mes ventes                                                   | caissier, serveur                                                                                               |
| Rapports, rapports avances                                   | chef ; gerant (rapports avances)                                                                                |
| Reglages, onglet Facturation, champ de la journee de service | gerant ; gerant prive de `reports.money`                                                                        |
| Fiche commande du convive                                    | commande recente (montants), commande de plus de 24 heures (phrase, sans montant)                               |

- 76 cas rendus et mesures. Debordement horizontal : **0 sur 76**. Element hors cadre : 0. Erreur de page ou de console : 0. Aucun renvoi vers `/unauthorized`.
- Regarde a l'oeil, pas seulement mesure : accueil du chef (tuile "Tickets a preparer", bouton vers l'ecran cuisine) ; accueil du serveur a 375 px en sombre ("Mes commandes du jour", bouton "Voir mes commandes") ; ecran "activer le son" a 375 px ; rapports avances du chef (colonne "Valeur" des pertes presente, marge par plat en pourcentages seulement) ; reglages du gerant sans `reports.money` (liste grisee, phrase "Ce reglage demande aussi le droit Rapports d'argent") ; fiche d'une commande ancienne du convive (phrase a la place des montants).
- Lu dans le texte rendu : le chef avec "Ses propres ventes" voit "Tickets a preparer 8" et le bouton de l'ecran cuisine ; le serveur sans "Ses propres ventes" n'a pas de tuile "Mes commandes du jour".

Captures : `docs/roles-personnel/captures-lot2-corrections/`, 17 images, et `mesures.json` (les 76 mesures).

Limites : la politique de securite du contenu d'un build de production n'autorise que l'origine de l'application et `*.supabase.co` ; la pile locale etant sur un autre port, le navigateur de test a ete lance avec le contournement de cette politique (`bypassCSP` de Playwright), comme en phase B. La fiche commande du convive n'a pas de theme sombre : ses quatre captures "sombres" sont identiques aux claires. Aucune perte n'etait declaree sur le jeu de test : le tableau des pertes du chef montre sa colonne "Valeur" sans ligne (le montant lui-meme est prouve par pgTAP).

## 8. Ce qui n'a pas ete prouve

1. Rien sur la production (aucune migration appliquee, aucun controle E.0 joue).
2. Un onglet cuisine inactif depuis plus de 24 heures (limite B18 de la phase B, inchangee).
3. Une vraie tablette pour le son : le retour de l'ecran "activer le son" est observe dans Chromium, pas sur l'appareil d'un restaurant.
4. L'enregistrement des reglages par l'ecran lui-meme pour un gerant sans `reports.money` : la garde est prouvee par la requete directe a la base, par le test de l'action et par le rendu de la liste desactivee, pas par un clic de bout en bout.

## 9. Preuves rejouees apres les deux dernieres corrections (garde `settings.edit`, series par jour)

Pile `lot2b` redemarree pour cela, base chargee avec L2-A FINALE, puis arretee et effacee (0 conteneur, 0 volume ; `bancattabl`, `lot4-rapports` et `web` non touchees). Ancien code `origin/main` (`7d4aacd9`) extrait de nouveau, supprime a la fin.

### Repetition : l'ancien code contre la base avec L2-A finale

| Controle                                                                                                | Resultat                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Parcours `03`, `04`, `08`                                                                               | 16 tests verts sur 16                                                                                                                                       |
| Pages cuisine, commandes (chef, caissier, serveur), caisse                                              | 200 partout                                                                                                                                                 |
| Chef, statut avec `orders.id` ; bouton "Termine"                                                        | 200, la base avance, `served_at` pose, `caisse_at` nul                                                                                                      |
| Temoins : le chef annule ; l'ancien code recoit un `kitchen_id`                                         | refuse ; "Commande introuvable"                                                                                                                             |
| Suivi du convive, vrai `orders.id` ; temoin avec un `kitchen_id`                                        | 1 ligne et son total ; 0 ligne                                                                                                                              |
| Rappels : premier passage, puis second                                                                  | 6 envois, 10 rappels ouverts, 6 notifications ; puis 0 envoi, 0 solde, tout inchange (les 10 cles sont restees sur `orders.id`, l'ancien code les retrouve) |
| Rapports, proprietaire : pages accueil, rapports, rapports avances                                      | 200                                                                                                                                                         |
| `get_daily_revenue`, `get_sales_heatmap`, `get_period_comparison` appelees comme le fait l'ancien ecran | aucune erreur. Une vente de 02:00 (Douala) du 26 est sur la barre du 25, case "jour de la veille, heure 2" ; la semaine commence a 06:00 locale             |

Conclusion : L2-A finale ne retire rien a l'ancien code. Seul effet visible, voulu : ses barres par jour passent a la journee de service.

### Garde de `server_id` sans `reports.money`, par vraies requetes (L2-A et L2-B)

| Tentative, sous le jeton du gerant                                                                                              | Resultat                                            |
| ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Gerant prive de `reports.money` (il garde `settings.edit`) : `PATCH orders` avec `server_id` = sa ligne, sur tout le restaurant | REFUSE 42501 ; 0 commande ne le porte comme serveur |
| Le meme reaffecte une commande du jour d'un serveur a un autre                                                                  | REFUSE 42501                                        |
| Temoin : le gerant avec `reports.money` reaffecte la meme commande                                                              | accepte                                             |

### Series par jour, par vraies requetes puis a l'ecran

- Sous le jeton du proprietaire, bascule de 06:00 : la vente de 02:00 du 26 est sur la barre du 25. Temoin, bascule a minuit : la MEME vente est sur la barre du 26.
- Build de production locale servi sur `http://localhost:3373`, proprietaire, 1280 px, clair et sombre (et 375 px, mesure seulement) : accueil avec son graphique, page des rapports. 8 cas, 0 debordement, 0 erreur de page ou de console. Regarde a l'oeil : sur la page des rapports, "Evolution des revenus" montre une barre unique libellee 25/11 pour cette vente de 02:00 du 26 ; le graphique de l'accueil se dessine en sombre, sans chevauchement. Captures `proprio-rapports-par-jour-1280-*.png` et `proprio-accueil-graphique-1280-*.png`.

Limite : sur le graphique de l'accueil, la date de la barre ne se lit pas sur la capture (axe de 90 jours). Son rangement par journee de service est prouve par le test Vitest `channel-buckets`, pas par l'image.

## 10. Suites du contre-audit du tour : second rechargement de l'ecran cuisine (N2)

Pile `lot2b` redemarree, deux builds de PRODUCTION DISTINCTS du code corrige (versions `corr-a` et `corr-b`, service workers differents : le second build porte une ligne de plus dans son worker, pour le banc seulement), vrai navigateur, onglet cuisine du chef, son deverrouille au depart. Pile et second build effaces a la fin (0 conteneur, 0 volume).

| Moment                                                      | Observe                                                                                                                          |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Depart, version `corr-a`                                    | son deverrouille, 0 message du worker                                                                                            |
| Le serveur passe a `corr-b`                                 | la page voit le changement de version et se recharge seule **49 s apres**                                                        |
| Juste apres ce rechargement                                 | ecran "Appuyez pour activer le son" affiche (le document est neuf : attendu) ; quelqu'un touche l'ecran, le son est deverrouille |
| 8 s apres le rechargement                                   | le nouveau worker, installe par cette navigation, a envoye `KDS_UPDATE_READY` a la page deja a jour (1 message recu)             |
| 6 minutes et demie plus tard, garde des cinq minutes passee | **0 rechargement de plus**, son toujours deverrouille, pas d'ecran "activer le son", 2 chargements au total                      |

Temoin dans l'autre sens : par le test unitaire `useKitchenAutoReload` (une page d'une AUTRE version que celle servie acquitte puis se recharge ; une page deja a jour acquitte et ne bouge pas, marque du son intacte ; version illisible ou page sans version : pas de rechargement). Le second rechargement d'avant la correction n'a pas ete reproduit sur le banc : il aurait fallu un troisieme build, du code non corrige.

Portes apres ces corrections : typecheck PASS, lint 0 avertissement, format OK, build OK, Vitest 524 fichiers et 6 055 sur 6 055, pgTAP 103 fichiers et 2 760 sur 2 760.
