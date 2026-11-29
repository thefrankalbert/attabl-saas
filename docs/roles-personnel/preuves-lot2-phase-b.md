# Lot 2, phase B (code applicatif) : preuves

Dates : 2026-11-28 et 2026-11-29. Branche `feat/roles-lot2-lectures-argent`. Rien n'a ete applique en production, aucun identifiant de production n'a ete lu, `supabase db push` n'a pas ete lance, `next.config.mjs` et les autres fichiers proteges n'ont pas ete touches.

Bancs utilises :

- **Banc pgTAP** : bases jetables dans le Postgres local `127.0.0.1:57322`, chargees par `scripts/run-pgtap.sh`. Toutes supprimees a la fin.
- **Pile Supabase dediee `lot2b`** (ports 57920 a 57929), demarree pour les preuves par vraies connexions, puis arretee et effacee (`supabase stop --no-backup`, 0 conteneur et 0 volume restants). Les piles `bancattabl`, `lot4-rapports` et `web` n'ont pas ete touchees. `schema.sql` et L2-A y ont ete charges sous le role `postgres`, puis le restaurant de test `attabl-qa` (script `seed-qa.ts`, 6 comptes) et un cuisinier ajoute a la main.
- **Ancien code** : `origin/main` (`7d4aacd9`) extrait par `git archive` dans un dossier temporaire, avec une copie des dependances (meme `pnpm-lock.yaml`).

Chaque preuve porte un temoin : un cas ou la meme mesure repond dans l'autre sens.

## 1. Repetition : l'ANCIEN code contre la base apres L2-A (E.1)

Ancien code servi par `next dev`, base avec L2-A seule.

| Controle                                                                                | Resultat                                                                                                                                  |
| --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Parcours `03` (equipe et droits), `04` (service et commandes), `08` (isolation)         | 16 tests verts sur 16                                                                                                                     |
| Pages cuisine, commandes (chef, caissier, serveur), caisse                              | 200 partout                                                                                                                               |
| Chef, statut `pending` vers `preparing` avec `orders.id` (ce que l'ancien ecran envoie) | 200, la base passe a `preparing`, `caisse_at` reste nul                                                                                   |
| Chef, bouton "Termine" (`delivered`)                                                    | 200, `delivered`, `served_at` pose                                                                                                        |
| Temoin : le chef annule une commande                                                    | refuse ("Permissions insuffisantes"), la base ne bouge pas                                                                                |
| Temoin : l'ancien code recoit un `kitchen_id`                                           | "Commande introuvable" : l'ancien code ne le connait pas, attendu                                                                         |
| Suivi du convive, anonyme, vrai `orders.id`                                             | 1 ligne, total rendu                                                                                                                      |
| Temoin : suivi avec un `kitchen_id`                                                     | 0 ligne                                                                                                                                   |
| Chef, lecture de `orders` par l'ancienne requete de l'ecran cuisine                     | 9 lignes (L2-A ne retire rien)                                                                                                            |
| Tache planifiee des rappels                                                             | 200, `{"tenants":2,"sent":0,"resolved":0}`. Aucun rappel n'etait du : le chemin "cle sur `orders.id`" n'a pas ete exerce (voir ecart B17) |

Deux tests du harnais echouent hors des parcours demandes, a l'identique avec l'ancien et le nouveau code : `02` "le menu seede est visible" (`/api/menu-search` repond "Recherche invalide") et `07` "un coupon valide reduit le total" ("Ce restaurant n'accepte pas les codes promo"). Aucun des deux ne lit un objet modifie par L2-A. Ils n'ont pas ete rejoues sur une base sans L2-A.

Conclusion : L2-A ne retire rien a l'ancien code.

## 2. Le NOUVEAU code, par vraies requetes

Nouveau code servi par `next dev`, memes controles, base avec L2-A puis avec L2-A et L2-B.

| Controle                                                      | L2-A seule                                                                                                                                            | L2-A et L2-B        |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Chef, page Commandes (decision 3)                             | 307 vers `/unauthorized`                                                                                                                              | idem                |
| Chef, page cuisine ; caissier, caisse et commandes            | 200                                                                                                                                                   | 200                 |
| Chef, statut avec un `kitchen_id` (nouvel ecran)              | 200, la base avance                                                                                                                                   | 200, la base avance |
| Chef, statut avec un ancien `orders.id` (geste reste en file) | 200, traduit, ligne de journal ecrite (`cuisine_identifiant_ancien` a cette date, renommee `cuisine_ecriture_par_vue_depuis_orders_id` le 2026-11-29) | 200, idem           |
| Chef, "Termine"                                               | `delivered`, `served_at` pose                                                                                                                         | idem                |
| Temoin : le chef annule                                       | refuse                                                                                                                                                | refuse              |
| `caisse_at` apres les gestes de cuisine                       | nul                                                                                                                                                   | nul                 |
| Chef, lecture de `orders` (ancien ecran)                      | 8 lignes                                                                                                                                              | **0 ligne**         |
| Chef, lecture de `kitchen_orders` (nouvel ecran)              | 8 lignes                                                                                                                                              | **13 lignes**       |
| Suivi du convive, vrai `orders.id` recent                     | total rendu                                                                                                                                           | total rendu         |

Parcours `03`, `04`, `08` avec le nouveau code, L2-A et L2-B : 16 tests verts sur 16. Le test "le chef ne voit pas les rapports d'argent" du parcours `03` a ete adapte : le chef ouvre desormais `/reports` (rapports de la carte) et reste refuse sur `/reports/venues` et sur `/orders`.

## 3. Plan du poste de caisse a 50 000 commandes (decision du responsable sur l'ecart E3)

Base jetable, L2-A et L2-B, restaurant A charge a 50 008 commandes (97 % soldees) plus 20 000 commandes d'un autre restaurant, `ANALYZE`, jeton d'un caissier, `EXPLAIN (ANALYZE, BUFFERS)`. La page Commandes emet deux requetes : la page (50 lignes) et le compte exact.

| Requete           | Sans filtre (avant)                                                        | Avec le filtre de `cashier-window.ts`                                                                                                                        |
| ----------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Page de 50 lignes | `idx_orders_created_at`, 19 lignes ecartees, 28,7 ms                       | idem, 8,6 ms                                                                                                                                                 |
| Compte exact      | `Index Scan` sur `idx_orders_tenant`, **48 348 lignes ecartees**, 306,6 ms | `BitmapOr` de `idx_orders_created_at`, `idx_orders_tenant_paid`, `idx_orders_tenant_caisse` et **`idx_orders_non_soldees`**, 44 lignes ecartees, **44,0 ms** |

Le plan attendu par la conception (quatre acces indexes, dont l'index partiel des non soldees, nomme) sort des que la requete porte sa borne. Cible de 50 ms tenue, aucun parcours de l'historique. La politique reste en place comme filet.

Lignes rendues : 1 660 sans filtre, 1 626 avec. Les 34 lignes d'ecart sont des commandes sans serveur des 24 dernieres heures, creees avant le debut de la journee de service : la politique les ouvre au caissier par sa branche de salle, le filtre s'en tient a la journee de service (ecart B5).

## 4. Temps reel sous charge (C.7) : 200 changements, 5 abonnes de caisse

Pile `lot2b`, L2-A et L2-B, 5 comptes de caissier distincts abonnes aux changements de `orders`, un cuisinier abonne a la table (temoin) et au canal prive. La machine etait chargee par un autre travail pendant les mesures (charge systeme entre 65 et 100) : les delais sont des majorants.

| Essai                                         | Recus par chaque caissier | Delai mediane | p95      | Max      | Canal prive de la cuisine |
| --------------------------------------------- | ------------------------- | ------------- | -------- | -------- | ------------------------- |
| 200 changements a 8 par seconde               | **200 sur 200**           | 106 ms        | 472 ms   | 853 ms   | 200 sur 200               |
| Temoin : proprietaire et gerant, meme cadence | 200 sur 200               | 79 ms         | 199 ms   | 380 ms   | 200 sur 200               |
| Rafale : 200 changements en 1,2 s (165 par s) | 147 sur 200               | 2 466 ms      | 2 754 ms | 2 781 ms | 200 sur 200               |

- Le cuisinier abonne a la table `orders` ne recoit **rien** (0 sur les trois essais) ; les caissiers recoivent (temoin).
- Aucune charge utile du canal prive ne contient un `orders.id` (`{"id": <kitchen_id>, "op", "zone", "source", "status"}`).
- Rafale : le journal de Realtime dit `MessagePerSecondRateLimitReached: Too many postgres changes messages per second`. C'est la limite de debit de la pile locale, pas la politique : le canal prive, lui, a tout recu. 165 changements de commande par seconde est hors de l'usage d'un restaurant.
- Un essai lance pendant un pic de charge de la machine (100) a rendu 191 sur 200 avec un delai maximal de 21 s : le script s'arretait 8 s apres la derniere ecriture, les 9 derniers evenements sont arrives apres. Essai ecarte, signale ici.
- Cout de la politique pour UNE ligne (ce que Realtime evalue par changement et par abonne), `EXPLAIN ANALYZE` : caissier 2,1 a 3,3 ms une fois chaud (12 ms a froid), gerant 0,3 ms. Cinq caissiers coutent donc 10 a 16 ms par changement.

## 5. Point 8 de la conception : rechargement de l'ecran cuisine

Build de PRODUCTION locale, service worker reel, navigateur Chromium pilote par Playwright, onglet cuisine du chef et onglet temoin (rapports).

| Cas                                                                                                           | Observe                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Onglet NOUVEAU, une nouvelle version est servie (`/api/version` change)                                       | l'onglet cuisine se recharge **seul 50 s apres** ; l'onglet temoin n'est pas recharge (il garde son bandeau)                                          |
| Onglet ANCIEN (ancien build), le nouveau build le remplace, aucune navigation                                 | **aucun rechargement** en 180 s (premier essai) et en 60 s (second) : l'ancien code n'interroge pas sa mise a jour, comme la conception le prevoyait  |
| Meme onglet ancien, la verification de mise a jour du service worker est declenchee (`registration.update()`) | le nouveau worker s'installe et prend la main ; l'onglet cuisine est recharge **4 s apres**, sur le nouveau code ; l'onglet temoin n'est pas recharge |
| Ancien ecran cuisine ouvert, L2-B appliquee                                                                   | tableau vide, "Aucune commande active", sans message d'erreur ; recharger la page repare (capture `ancien-ecran-cuisine-apres-l2b-1280-light.png`)    |

La condition exacte du point 8 (onglet inactif depuis plus de 24 heures, avec puis sans abonnement push) n'a PAS ete reproduite : elle demande 24 heures d'attente. Ce qui est etabli : sans verification de mise a jour, l'onglet ancien n'est jamais recharge ; des qu'une verification a lieu (une navigation, ou un push apres 24 heures selon la regle des navigateurs), il l'est. Sans navigation ni push, il reste ancien. Le critere E.4 (journaux de l'API) reste donc LA porte, et le geste humain ("rechargez la page") son complement.

Defaut trouve par cette preuve et corrige : la premiere ecriture du rechargement par le service worker attendait la navigation DANS l'activation. La navigation etant servie par ce meme worker, qui ne recoit aucune requete tant que son activation n'est pas finie, l'onglet restait fige. Le worker prend maintenant la main des onglets, lance la navigation et n'attend pas.

Recherche du critere E.4 sur les journaux de l'API du banc (`docker logs supabase_kong_lot2b`) : la signature de l'ancien ecran (`GET /rest/v1/orders?select=...order_items%28...server%3Aadmin_users...status=in.`) apparait 5 fois, toutes a la minute ou l'onglet ancien etait ouvert. Temoin : pendant tout le controle visuel du nouveau code (67 lectures de `kitchen_orders`), elle n'apparait pas une fois.

## 6. Controle visuel sur le build de production

Build de production locale, pile `lot2b` avec L2-A et L2-B, six postes (proprietaire, gerant, chef, cuisinier, caissier, serveur), neuf ecrans (accueil, cuisine, caisse, commandes, rapports, rapports avances, mes ventes, droits, reglages), cinq largeurs (375, 768, 1024, 1280, 1440), clair et sombre.

- 364 cas : 320 ecrans rendus et mesures, 44 refus attendus (le poste est renvoye vers `/unauthorized`).
- Debordement horizontal : **0 sur 320**. Element hors cadre : 0. Erreur de page ou de console : 0.
- Deux elements nouveaux sous la ligne de flottaison ont ete captures a part aux cinq largeurs, clair et sombre (20 cas) : le champ "La journee de service commence a" et les lignes "Rapports de la carte" et "Ses propres ventes" de l'ecran des droits (interrupteurs actifs, plus de mention "a venir").

Qui ouvre quoi (identique en clair et en sombre) :

| Poste        | Accueil | Cuisine | Caisse | Commandes | Rapports | Rapports avances | Mes ventes | Droits | Reglages |
| ------------ | ------- | ------- | ------ | --------- | -------- | ---------------- | ---------- | ------ | -------- |
| Proprietaire | oui     | oui     | oui    | oui       | oui      | oui              | oui        | oui    | oui      |
| Gerant       | oui     | oui     | oui    | oui       | oui      | oui              | oui        | oui    | oui      |
| Chef         | oui     | oui     | non    | non       | oui      | oui              | non        | non    | non      |
| Cuisinier    | oui     | oui     | non    | non       | non      | non              | non        | non    | non      |
| Caissier     | oui     | non     | oui    | oui       | non      | non              | oui        | non    | non      |
| Serveur      | oui     | non     | oui    | oui       | non      | non              | oui        | non    | non      |

Regarde a l'oeil, pas seulement mesure : accueil du chef (compteur "Tickets a preparer", renvoi vers l'ecran cuisine), accueil du serveur ("Mes commandes du jour"), ecran cuisine du cuisinier (tickets des vues, sans prix), commandes du caissier (journee en cours et notes non soldees, phrase d'explication), rapports du chef (quantites seules), rapports avances du chef (cout matiere et marge en pourcentage, aucune colonne en monnaie), mes ventes, reglages, droits.

Captures : `docs/roles-personnel/captures-lot2/`, 39 images (une par poste et par ecran ouvert, en faisant tourner les largeurs et les themes, plus les captures ciblees). Le tableau complet des 364 mesures est dans `captures-lot2/mesures.json`.

Limite : la politique de securite du contenu d'un build de production n'autorise que l'origine de l'application et `*.supabase.co`. La pile locale etant sur un autre port, le navigateur de test a ete lance avec le contournement de cette politique (`bypassCSP` de Playwright). Aucun fichier de configuration n'a ete modifie.

## 7. Tests

| Mesure                            | Avant la phase B          | Apres                         |
| --------------------------------- | ------------------------- | ----------------------------- |
| Vitest                            | 496 fichiers, 5 752 tests | 519 fichiers, 5 986 tests     |
| pgTAP (L2-A, L2-B dans ses tests) | 100 fichiers, 2 677       | 100 fichiers, 2 677 sur 2 677 |

Recensement F.0 cote Vitest : la premiere execution apres les changements a rendu 67 tests rouges dans 18 fichiers. Chacun entre dans une cause attendue :

| Cause                                                                                  | Fichiers                                                                                                                                                       |
| -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Decision 3 : `kitchen.track` n'ouvre plus la page Commandes                            | `permissions.test`, `admin-route-permissions.test`, `role-access-matrix.test`, `proxy.test`, `money-gates.action.test` (lecture du reglement par le cuisinier) |
| Rapports de la carte ouverts au chef, "Mes ventes"                                     | `role-access-matrix.test`, `proxy.test`, `admin-routes.reachable.test`, `AdminBottomNav.permissions`, `CommandPalette`                                         |
| Droits `reports.menu` et `reports.own` sortis de "a venir"                             | `PermissionsClient.rollback`, `UserPermissionsDialog`                                                                                                          |
| Gestes de cuisine : resolution de l'identifiant, ecriture par les vues                 | `money-gates.action.test`, `orders.action.test`                                                                                                                |
| Notification et push sans montant, etiquette sur `kitchen_id`, destinataires par droit | `route.helpers.test`, `order-ready.service.test`, `NotificationCenter.component.test`                                                                          |
| Cle de rappel sur `kitchen_id`                                                         | `rules.test`                                                                                                                                                   |
| Signature d'une fonction de carte ou d'un crochet                                      | `useAdvancedReports.test`, `useDashboardStats.revenue-gate.test`, `ShellHeader.date-filter`                                                                    |

Aucun rouge hors de ces causes. Chaque test adapte garde son intention et un temoin (le poste qui passe encore). Tests nouveaux, chacun avec un cas positif et un cas negatif : resolution de l'identifiant de cuisine, actions par les vues, lecture des vues (jamais `orders`, aucun prix), canal prive, rechargement automatique (trois cas : libre, geste en cours, file non vide), onglets recharges par le service worker, niveau de lecture par poste, tableau de bord par niveau (borne de la base pour la caisse, aucune requete sur `orders` pour la cuisine), rapports sans argent (aucune fonction d'argent appelee, jamais "0 FCFA", export compris), "Mes ventes", filtre de caisse, push (cuisinier recoit, membre sans droit non), chemin d'arrivee d'une alerte, rappels, fuseau (trois ecrivains, script, parite du defaut avec la migration), heure de journee (0 a 23), suivi du convive sans montant, cle de version du cache, refus 42501, alerte "commande prete" inactive en cuisine.

## 8. Portes

| Porte                        | Resultat                      |
| ---------------------------- | ----------------------------- |
| pgTAP complet                | 2 677 sur 2 677               |
| `pnpm typecheck`             | PASS                          |
| `pnpm lint --max-warnings 0` | 0 avertissement               |
| `pnpm format:check`          | OK                            |
| `pnpm test`                  | 519 fichiers, 5 986 sur 5 986 |
| `pnpm build`                 | OK                            |
