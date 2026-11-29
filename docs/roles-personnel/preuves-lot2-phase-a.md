# Lot 2, phase A (base de donnees) : preuves

Date : 2026-11-28. Branche `feat/roles-lot2-lectures-argent`. Rien n'a ete applique en production, aucun identifiant de production n'a ete lu, `supabase db push` n'a pas ete lance.

Deux bancs ont servi :

- **Banc pgTAP** : bases jetables creees dans le Postgres local `127.0.0.1:57322` (`createdb` sous `supabase_admin`), chargees par `scripts/run-pgtap.sh` (amorce, `supabase/schema.sql`, migrations posterieures au marqueur). Toutes supprimees a la fin.
- **Pile Supabase dediee** `lot2-preuves` (ports 57920 a 57929, PostgREST, Realtime, GoTrue, Kong), demarree pour les preuves par vraies connexions puis arretee et effacee (`supabase stop --no-backup`). Les piles `bancattabl`, `lot4-rapports` et `web` n'ont pas ete touchees. Sur cette pile, `schema.sql` et les deux migrations ont ete appliquees sous le role `postgres`, comme en production.

Chaque preuve porte un temoin : un cas ou la meme mesure repond dans l'autre sens.

## 1. Points de la section 0 de la conception

| #   | Point                                                                                                                           | Commande                                                                                                             | Resultat                                                                                                                                                                                                                                                                                                         | Temoin                                                                                                                               |
| --- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | `kitchen_orders` reste modifiable malgre la sous-requete `server_name`                                                          | `PATCH /rest/v1/kitchen_orders?id=eq.<kitchen_id>` sous le jeton du cuisinier ; test `lot2_vues_cuisine_ecritures`   | TIENT. 200 et la ligne de `orders` change en base (`delivered`, `served_at` pose)                                                                                                                                                                                                                                | une colonne non accordee (`notes`) rend 403 / 42501                                                                                  |
| 2   | `current_user` vaut `authenticated` dans un declencheur tire a travers la vue                                                   | `PATCH kitchen_orders {status: cancelled}` sous le jeton du cuisinier                                                | TIENT. 403 / 42501, message de la garde d'argent ("Encaisser, annuler ... exige le droit d'encaisser") : la garde s'est declenchee, donc `current_user = authenticated`                                                                                                                                          | le meme UPDATE par la vue en superutilisateur passe (`lot2_vues_cuisine_ecritures`)                                                  |
| 3   | PostgREST accepte `PATCH` sur les vues avec les seuls droits de colonnes, pour les six ecritures ; relie les deux vues          | script Node `supabase-js`, jeton reel du cuisinier, six `PATCH`                                                      | TIENT pour les six ecritures (`status` preparing, ready ; `item_status` ; `held` ; `held` + `fired_at` ; `delivered` + `served_at`) : 200 a chaque fois. NE TIENT PAS pour la relation : `kitchen_orders?select=id,kitchen_order_items(id)` rend 400 PGRST200 (aucune relation entre les deux vues)              | repli prevu par la conception (D.1 ligne 1) : deux requetes, la seconde filtree par `order_id`. Verifie : 200, `modifiers` sans prix |
| 4   | Realtime evalue la politique de `realtime.messages` avec le jeton du membre, `mfa_satisfait()` compris                          | canal prive `kitchen:<A>` ; membre de cuisine avec un facteur verifie                                                | TIENT. Jeton `aal1` : `CHANNEL_ERROR Unauthorized`. Jeton `aal2` : `SUBSCRIBED` et les messages arrivent                                                                                                                                                                                                         | les deux cas sont le temoin l'un de l'autre                                                                                          |
| 5   | `postgres` peut creer la politique par migration ; presence du schema `realtime`                                                | L2-A appliquee sous `postgres` sur la pile dediee ; `select count(*) from pg_policies where schemaname = 'realtime'` | TIENT. Politique creee (1). Sur le banc pgTAP, `realtime` existe mais vide : l'amorce `supabase/tests/bootstrap.sql` recoit `realtime.messages`, `realtime.send` et `realtime.topic`, recopies de la pile (meme corps, memes privileges)                                                                         | sans la table, le bloc `DO` saute la politique (`to_regclass`)                                                                       |
| 6   | Un canal PUBLIC `kitchen:<A>` ne recoit rien de ce qui est envoye en prive                                                      | anonyme abonne au canal public du meme nom pendant trois ecritures                                                   | TIENT. `SUBSCRIBED`, 0 message                                                                                                                                                                                                                                                                                   | le cuisinier de A, canal prive, en recoit 3                                                                                          |
| 7   | Un UPDATE doit voir l'ancienne et la nouvelle ligne : gestes de caisse et de salle sur une commande d'avant le debut de journee | `lot2_ecritures_inchangees.test.sql` (30 assertions)                                                                 | TIENT. Encaisser, annuler, servir, prendre en charge : chaque ecriture reussit et la ligne reste lisible. Encaisser et annuler posent `caisse_at`, servir non                                                                                                                                                    | S1 ne modifie pas la commande de S2 ; le chef ne modifie plus `orders`                                                               |
| 8   | Service worker : rechargement d'un onglet cuisine ancien                                                                        | non joue                                                                                                             | HORS PHASE A. Il n'y a pas encore de nouveau code a servir : la preuve se fait en phase B, dans la condition exacte du point 8                                                                                                                                                                                   |                                                                                                                                      |
| 9   | Les journaux de l'API gardent les parametres de requete                                                                         | `docker logs supabase_kong_lot2-preuves`                                                                             | TIENT EN LOCAL. Les lignes d'acces portent la requete entiere : `"GET /rest/v1/orders?select=id%2Ctotal HTTP/1.1"` (parametres encodes en URL : la recherche du critere E.4 doit chercher `order_items%28` autant que `order_items(`). L'explorateur de journaux de la PRODUCTION reste a confirmer le jour meme | la pile locale n'a pas le service de journaux de Supabase : ce n'est pas la meme source                                              |
| 10  | Aucune ecriture par la cle de service ou par une migration ne pose `caisse_at`                                                  | `lot2_marque_caisse_et_entretien.test.sql` (38 assertions)                                                           | TIENT. Anonymisation sous `service_role`, UPDATE de masse en superutilisateur : `caisse_at` reste nul et le caissier ne lit pas la commande                                                                                                                                                                      | l'annulation et l'encaissement par le caissier posent la marque                                                                      |

## 2. Appels directs a l'API (F.1, dernier paragraphe)

Pile dediee, L2-A et L2-B appliquees, jeu commun charge, un jeton par poste.

| Appel                                                                        | Cuisinier                             | Chef                                   | Caissier (temoin)                                          |
| ---------------------------------------------------------------------------- | ------------------------------------- | -------------------------------------- | ---------------------------------------------------------- |
| `orders?select=id,total`                                                     | 0 ligne                               | 0 ligne                                | 5 lignes                                                   |
| `payments?select=order_id,amount`                                            | 0                                     | 0                                      | 2                                                          |
| `order_items?select=order_id,price_at_order`                                 | 0                                     | 0                                      | 5                                                          |
| `order_notes?select=order_id`                                                | 0                                     | 0                                      | 1                                                          |
| `stock_movements?select=reference_id`                                        | 1 (un `kitchen_id`)                   | 1 (un `kitchen_id`)                    | 0 (pas `inventory.view`)                                   |
| `house_accounts?select=id`                                                   | 0                                     | 0                                      | 1                                                          |
| `orders?select=total.sum()`                                                  | 400 PGRST123                          | 400 PGRST123                           | 400 PGRST123                                               |
| `rpc/get_order_summary`                                                      | 403 / 42501                           | 403 / 42501                            | 403 / 42501                                                |
| `rpc/get_top_items`                                                          | 403 / 42501                           | 200, `quantity_sold` 3, `revenue` null | 403 / 42501                                                |
| `rpc/get_house_account_balances`                                             | 403 / 42501                           | 403 / 42501                            | 200                                                        |
| `PATCH /rest/v1/orders` sans filtre                                          | 400, "UPDATE requires a WHERE clause" |                                        |                                                            |
| `rpc/get_orders_for_tracking` avec les 4 uuid recoltes par cuisinier et chef | `[]`                                  | `[]`                                   | temoin : un vrai `orders.id` rend la commande et son total |

Les agregats (`total.sum()`) sont refuses a tout le monde par PostgREST : le reglage de la pile locale les interdit. A verifier en production (E.0).

## 3. Temps reel par vraies connexions (F.3)

Trois ecritures (deux changements de statut, une insertion) et une notification, par la cle de service, dix secondes apres les abonnements.

| Cas                                                | Attendu                | Observe                                                                                       |
| -------------------------------------------------- | ---------------------- | --------------------------------------------------------------------------------------------- |
| Cuisinier de A, canal prive `kitchen:<A>` (temoin) | recoit en moins de 2 s | `SUBSCRIBED`, 3 messages en 15 a 27 ms, charge `{id: <kitchen_id>, op, source, status, zone}` |
| Caissier de A, meme canal prive                    | refus                  | `CHANNEL_ERROR Unauthorized`                                                                  |
| Cuisinier de B, canal prive `kitchen:<A>`          | refus                  | `CHANNEL_ERROR Unauthorized`                                                                  |
| Anonyme, canal PUBLIC `kitchen:<A>`                | connecte, rien         | `SUBSCRIBED`, 0 message                                                                       |
| Cuisinier de A, changements de `orders`            | rien                   | 0 ; le caissier en recoit 3 (temoin)                                                          |
| Serveur S1, changements de `orders`                | les siennes            | 2 : sa commande et la nouvelle sans serveur ; pas celle de S2                                 |
| Cuisinier de A, changements de `notifications`     | aucun montant          | 1 ligne, corps "3 articles" (corps ecrit par le test : le corps reel vient du code, phase B)  |

Non mesure : 200 changements avec 5 abonnes de caisse et le temps d'evaluation par changement dans les journaux Realtime (C.7). A faire avant L2-B, avec le reste de F.3.

## 4. Plans et temps (C.7)

Pile dediee, restaurant A charge a 50 012 commandes sur un an (97 % soldees), 250 009 lignes, 60 490 paiements, plus 20 000 commandes d'un autre restaurant ; `ANALYZE` ; `EXPLAIN (ANALYZE, BUFFERS)`.

| Requete                                    | Plan                                                                                           | Lignes lues                 | Temps    | Cible                                |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------- | --------------------------- | -------- | ------------------------------------ |
| Cuisinier, `kitchen_orders`                | `BitmapOr` de `idx_orders_status` et `idx_orders_created_at`                                   | 322 lues, 250 rendues       | 9,9 ms   | 20 ms : TENUE                        |
| Cuisinier, `kitchen_order_items`           | commandes de la fenetre puis `idx_order_items_order_kitchen` ; aucun parcours de `order_items` | 1 250 lignes rendues        | 32,2 ms  | pas de parcours sequentiel : TENUE   |
| Caissier, `orders` sans filtre de date     | `Index Scan` sur `idx_orders_tenant`, filtre ensuite                                           | 50 011 lues, 1 623 rendues  | 61,0 ms  | 50 ms, lignes du jour : NON TENUE    |
| Caissier, `payments` sans filtre           | `Seq Scan` de `payments` et de `orders` (sous-plan hache)                                      | 60 490 lues, 202 rendues    | 84,9 ms  | NON TENUE                            |
| Caissier, `sum(amount)` de `payments`      | idem                                                                                           | idem                        | 109,0 ms | NON TENUE                            |
| Caissier, `order_items` d'une commande     | `idx_order_items_order` puis `orders_pkey`                                                     | 1                           | 5,5 ms   | TENUE                                |
| Serveur S1, ses 50 dernieres commandes     | `idx_orders_created_at`                                                                        | 271 lues                    | 4,9 ms   | TENUE                                |
| Serveur S1, toutes ses commandes (`count`) | `Seq Scan` de `orders`                                                                         | 70 012 lues, 12 507 rendues | 23,2 ms  | sous 50 ms, mais parcours sequentiel |

Le plan attendu par la conception pour le caissier (`BitmapOr` de quatre index, dont `idx_orders_non_soldees`) ne sort pas. Voir l'ecart E3.

Ce qui tient sur le predicat (`lot2_predicat_non_soldee.test.sql`) : la branche "non soldee" telle que la base l'a STOCKEE dans la politique, posee en filtre, est servie par `idx_orders_non_soldees` ; index supprime dans la transaction, il ne l'est plus. Les deux predicats sont donc bien equivalents.

## 5. Retour arriere

Etat compare par programme sur quatre bases (corps et droits de toutes les fonctions de `public` et `private`, colonnes, declencheurs, index, politiques de `public` et `realtime`, droits de colonnes) :

| Comparaison                                                            | Lignes differentes |
| ---------------------------------------------------------------------- | ------------------ |
| base d'origine contre L2-A + L2-B (temoin : la mesure voit les ecarts) | 235                |
| L2-A seule contre L2-A + L2-B puis `A_DATER_retour_lot2_b.sql`         | 0                  |
| base d'origine contre le tout puis les deux retours                    | 0                  |

Premier essai : 2 lignes differentes (proprietaire de `get_dish_margins`, recreee par l'utilisateur du banc). Corrige par `ALTER FUNCTION ... OWNER TO postgres` dans L2-A et dans son retour, puis 0.

## 6. Releve par programme des ecrivains de `orders` (W2, P2)

Fonctions de `public` et `private` dont le corps contient `UPDATE`, `DELETE FROM` ou `INSERT INTO` sur `orders`, ou un `EXECUTE` qui nomme `orders` (recherche dans `pg_proc.prosrc`) :

| Fonction                        | Droits   | Ecrit  | Pose `caisse_at` ?                     |
| ------------------------------- | -------- | ------ | -------------------------------------- |
| `create_order_with_items`       | appelant | INSERT | non (le declencheur est BEFORE UPDATE) |
| `encaisser_commande`            | appelant | UPDATE | oui sous le jeton d'un membre          |
| `expire_stale_payment_sessions` | DEFINER  | UPDATE | non                                    |
| `reassign_order_table`          | DEFINER  | UPDATE | non                                    |
| `rendre_coupon_commande`        | appelant | UPDATE | non (ni statut ni paiement)            |
| `reset_tenant_data`             | DEFINER  | DELETE | sans objet                             |

Aucun SQL dynamique n'ecrit `orders`. P2 confirme : `anonymize_closed_tenants` et `destock_order` n'ecrivent PAS `orders` (la conception les citait).

Code (`src/`, toute ecriture apres `.from('orders')`, tests exclus) : `actions/orders.ts` (delete), `api/orders/pos/apply-pos-payment.ts`, `assignment.service.ts`, `order/order-lifecycle.ts` (3), `payment.queries.ts:153`, `payment.service.ts`, `retention.service.ts`, et `order-annotation.service.ts`, absent du releve de la conception (ecart E8).

## 7. Suite pgTAP

| Mesure                                            | Fichiers | Assertions  |
| ------------------------------------------------- | -------- | ----------- |
| Avant le lot (base d'origine)                     | 82       | 2053 / 2053 |
| Apres (L2-A appliquee, L2-B jouee dans ses tests) | 100      | 2677 / 2677 |

Commande : `bash scripts/run-pgtap.sh --db-url postgresql://supabase_admin:postgres@127.0.0.1:57322/<base jetable>`.

Dix-huit fichiers nouveaux (`lot2_*.test.sql`, 523 assertions) et quatre fichiers etendus : `anon_exposure` (18 a 41), `privileges_fonctions_droits` (62 a 117), `lectures_une_fois_par_requete` (17 a 30), `lecture_croisee_restaurants` (57 a 67).

## 8. Recensement F.0 des tests existants

### Casses par L2-A (etat reel du depot) : 3 fichiers, adaptes dans ce lot

| Fichier                                    | Cause                                                                                                                         | Adaptation                                              |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `revue_lot_b2b1.test.sql` (2 rouges)       | (c) reference de stock changee : le test inserait une sortie de stock avec `reference_id = orders.id`                         | la reference inseree est le `kitchen_id` de la commande |
| `tenants_column_grants.test.sql` (1)       | colonnes nouvelles `timezone` et `service_day_start_hour`, ouvertes en ecriture comme `country` (V2 de la conception)         | les deux colonnes ajoutees a la liste attendue          |
| `verrous_plan_suite.test.sql` (interrompu) | le jeu du test coupe les declencheurs (`session_replication_role = replica`) : `order_kitchen_id`, NOT NULL, n'etait pas pose | le test fournit la colonne                              |

Les deux dernieres causes n'etaient pas dans la liste (a) a (d) de la conception. Elles sont expliquees et sans effet hors des tests : aucun rouge inexplique.

### Casses par L2-B (mesure en copiant le fichier differe dans `migrations/`, puis retire) : A ADAPTER le jour ou L2-B est deplace

Mesure rejouee apres toutes les corrections de L2-B (E1, E2), dans l'etat exact du jour du deplacement (fichier present dans `migrations/`, absent de `migrations-differees/`) : 5 fichiers existants rouges, 9 assertions. Les fichiers `lot2_*` restent verts dans cet etat (mesure faite avant l'ajout du dix-huitieme, ecart E17 : a rejouer le jour du deplacement).

| Fichier                             | Rouges | Cause                                                                                                                          |
| ----------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `argent_orders_pay.test.sql`        | 3      | (b) le chef ecrit `orders` directement ("la commande a reellement avance") ; deux refus attendus en 42501 deviennent "0 ligne" |
| `postes_ecritures_reelles.test.sql` | 2      | (b) "un chef change le statut" par ecriture directe ; (a) relecture sous le jeton d'un serveur prive de `orders.take`          |
| `statut_cuisine_garde.test.sql`     | 1      | (b) ecritures directes du cuisinier                                                                                            |
| `lot3_write_roles.test.sql`         | 1      | (a) le serveur ne lit plus `house_accounts` : la relecture sous son jeton rend NULL                                            |
| `revue_lot_a.test.sql`              | 1      | le test lit le TEXTE de la politique DELETE de `orders` et y cherche `payments` ; elle passe par une fonction depuis E1        |

Premiere mesure, avant les corrections : `garde_argent`, `argent_write_roles` et `revue_lot_a` echouaient sur une recursion de politiques a la suppression d'une commande. C'etait un DEFAUT de la conception, corrige dans L2-B (ecart E1) ; les deux premiers sont verts depuis.

Ces cinq fichiers ne sont pas modifies dans ce lot : ils decrivent l'etat reel de la base tant que L2-B attend, et ils sont verts. Les adapter fait partie du deplacement de L2-B.

Deux tests `lot2_*` dependaient a tort du moment ou L2-B est appliquee (trouve par cette seconde mesure, corrige) : `lot2_notifications_sans_montant` rejoue desormais le bloc de nettoyage entre ses marques, et `lot2_diffusion_cuisine` ne lit plus `orders` sous le jeton du cuisinier.

## 9. Portes

| Porte                        | Resultat                  |
| ---------------------------- | ------------------------- |
| pgTAP complet                | 2677 / 2677               |
| `pnpm typecheck`             | PASS                      |
| `pnpm lint --max-warnings 0` | 0 avertissement           |
| `pnpm format:check`          | OK                        |
| `pnpm test`                  | 496 fichiers, 5752 / 5752 |
| `pnpm build`                 | OK                        |
