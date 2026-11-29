# Contre-audit de la conception du lot 2 (rapports separes, fermeture des lectures d'argent)

Verdict : **ACCEPT WITH FIXES**. L'architecture (quatre niveaux, vues de cuisine, diffusion privee, additif puis code puis retrait) est bonne. Mais l'affirmation centrale du document ("un poste de cuisine ne recoit jamais l'identifiant d'une commande") est fausse a trois endroits verifies, un geste de l'ecran cuisine casse, et la condition d'application de L2-B n'est pas verifiable. Les constats C1, H1, H2, H3 doivent etre integres dans une version 2 du document AVANT d'ecrire les migrations.

Methode : lecture seule de `origin/main` (`c9f7fa2b`, un commit apres celui lu par l'architecte, `2197f1ad`), `supabase/schema.sql`, code `src/`, cahier des charges en entier, `conception-lot1.md` (D.5, D.5 bis, D.6, G, notes N7 a N9 lus en entier ; le reste par recherche), `ecarts-*.md`, `deroule-production.md`, `preuves-*.md`, `audit-conception-lot1.md` (recherche "lot 2", "a venir", `reports.menu`, `reports.own`). Aucune base touchee, aucune requete executee : "CONFIRME" veut dire confirme par lecture du schema et du code, pas par execution. Les points de semantique PostgreSQL ou Realtime que seule une execution prouve sont marques PLAUSIBLE.

Non lu en entier : `conception-lot1.md` sections A a C et E (268 Ko), les migrations 20261128100000 a 120000 (je me suis appuye sur `schema.sql` comme l'architecte). Un ecart entre migrations et instantane m'echapperait.

---

## Constats

### C1. CRITIQUE, CONFIRME. L'identifiant reel d'une commande reste lisible par la cuisine, donc les montants aussi

Section visee : A.2 (dernier paragraphe), C.2 ("`order_notes` ... INCHANGES"), C.3, C.5 ("un poste L3 ne recoit jamais `orders.id`").

`get_orders_for_tracking` (`schema.sql:3311`, appelable par `anon`, `:14478`) rend total, sous-total, pourboire, remise, taxes et prix des lignes a qui presente un `orders.id`, par paquets de 200. La conception garde cette fonction et fait reposer toute la fermeture sur le secret de l'identifiant. Or un poste L3 le lit encore par trois canaux :

1. `order_notes.order_id` : la politique `order_notes_tenant_select` (`schema.sql:13395`) ouvre la table a tout membre, et la colonne est une cle etrangere vers `orders.id` (`:11479`). La conception la laisse explicitement inchangee.
2. `stock_movements.reference_id` : `destock_order` y ecrit `p_order_id` (`schema.sql:1821`), la politique de lecture demande `inventory.view` (`:12399`), que chef, cuisinier et fabrication ont par defaut (`matrice_postes`, `:223`). `get_stock_movements_page` (`:3657`) rend aussi `reference_id`. Sur un restaurant avec stock et fiches techniques, c'est TOUTE l'histoire des commandes.
3. Notifications push : `scheduleOrderNotification` envoie a tous les membres vivants du restaurant (`src/services/push.service.ts:217-239`, aucun filtre de droit) une charge avec `tag: commande-<orderId>` et un corps contenant le total (`src/app/api/orders/route.helpers.ts:98, 116-126`). La conception ne traite que le corps, "a verifier a l'implementation".

Scenario : un cuisinier lit `GET /rest/v1/stock_movements?select=reference_id&movement_type=eq.order_destock` avec son jeton, puis appelle `rpc/get_orders_for_tracking` avec la cle publique. Il obtient le chiffre d'affaires exact, jour par jour, sur tout l'historique. La decision 1 du proprietaire n'est toujours pas tenue par la base.

Correctif :

- `order_notes` : politique SELECT qui herite de `orders` (`EXISTS (SELECT 1 FROM orders o WHERE o.id = order_notes.order_id)`), et INSERT de la cuisine a revoir (elle ne connait plus `orders.id`).
- `stock_movements` : ne plus stocker `orders.id` comme reference lisible. Le plus simple : ecrire `orders.kitchen_id` dans `reference_id` pour `order_destock` et `order_restock` (reprise des lignes existantes, adaptation de `destock_order`, `restock_order`, `get_stock_movements_page`, `schema.sql:1784, 1845, 3677, 6194-6220`).
- Push : `tag` construit sur `kitchen_id` (ou le numero de commande), corps sans montant, dans les deux services (`route.helpers.ts`, `order-ready.service.ts:56`).
- Defense en profondeur : `get_orders_for_tracking` ne rend les montants que pour une commande de moins de 24 heures (le suivi du convive est un usage du jour). Une fuite d'identifiant ne donne alors que ce que B.3 concede deja.
- Test pgTAP generique, avec temoin : sous le jeton d'un cuisinier, AUCUNE colonne uuid d'aucune relation ou fonction lisible ne contient une valeur de `orders.id`. Le test `lot2_identifiant_cuisine_ne_suit_pas` prevu ne prouve que l'inverse (que `kitchen_id` n'ouvre rien).

### H1. HAUT, CONFIRME. Le bouton "Termine" de l'ecran cuisine casse a travers la vue

Section visee : C.3 (`GRANT UPDATE (status)`), D.1 lignes 4 et 5.

Un ticket pret passe a `delivered` depuis l'ecran cuisine (`src/components/features/kitchen/kds-ticket.config.ts:58`, droit `ORDERS_ADVANCE`, `src/lib/admin-roles.ts:23`). `updateStatus` ecrit alors `{ status, served_at }` (`src/services/order/order-lifecycle.ts:222-232`). La vue n'accorde que `UPDATE (status)` : PostgREST repondra "permission denied" sur `served_at`. Le ticket pret ne peut plus etre termine par la cuisine, et la table n'est plus liberee (`releaseTableWhenDone`).

Correctif : `GRANT UPDATE (status, served_at) ON kitchen_orders`, et un test "le cuisinier passe `delivered` par la vue". Le declencheur `refuser_argent_sans_orders_pay` tolere deja ces deux colonnes (`schema.sql:5369`). Relever dans le meme temps TOUTES les colonnes ecrites par les trois actions de cuisine avant de figer la liste des droits de colonnes.

### H2. HAUT, PLAUSIBLE (risque d'exploitation). La condition "plus aucun ecran cuisine ancien n'est ouvert" n'est pas verifiable

Section visee : E.1 (L2-B), D.2 (dernier paragraphe).

L'application est une PWA (`src/app/sw.ts:88-89`) et la mise a jour d'un onglet ouvert depend d'un bandeau que l'utilisateur clique (`src/hooks/useUpdateAvailable.ts`). Une tablette de cuisine reste ouverte plusieurs jours. Apres L2-B, un ancien ecran cuisine tenu par un poste L3 lit `orders` : la RLS ne leve aucune erreur, elle masque. L'ecran affiche "aucune commande" pendant le service. C'est la panne la plus grave possible pour ce lot, et rien dans le plan ne permet de savoir qu'elle n'arrivera pas.

Correctif : (a) dans la PR de code, l'ecran cuisine se recharge seul quand `/api/version` change et qu'aucun geste n'est en cours ; (b) L2-B s'applique hors service, au moins N jours apres le code ; (c) critere mesurable ecrit dans le deroule (par exemple zero appel a `kds_orders_*` ou zero lecture `orders` par un poste L3 dans les journaux sur 24 heures) ; (d) essai sur le banc : ancien ecran + L2-B, pour ecrire dans le deroule ce que voit le cuisinier.

### H3. HAUT, CONFIRME (ecart de specification non pose au proprietaire). Cinq postes sans "Rapports d'argent" lisent tout le chiffre d'affaires

Section visee : B.1 (L1 inclut `orders.pay` en `full`), B.2, G.

Caissier, barman, reception, equipier, vente : "Rapports d'argent : Non" dans le cahier des charges (section 5), mais L1 leur ouvre toutes les lignes de `orders` et `payments`, sans borne de temps. `GET /rest/v1/orders?select=total.sum()` ou la page Commandes leur donne le chiffre d'affaires de n'importe quelle periode. Le test F.1 le consacre ("Caissier ... : tout A"). C'est repris de D.5 bis du lot 1, donc pas une invention de ce lot, mais la question "un poste recupere-t-il encore le chiffre d'affaires" a pour reponse oui, et elle manque dans G. Elle pese aussi sur le lot 3 : un comptage de caisse "a l'aveugle" n'a pas de sens si le caissier lit tous les paiements du jour.

Correctif : ajouter la question au proprietaire, avec une proposition. Par exemple, pour `orders.pay` sans `reports.money` : commandes non soldees sans limite d'age, plus les commandes et paiements des dernieres 24 a 48 heures (un remboursement plus ancien passe par le gerant). Si le proprietaire accepte l'etat propose, l'ecrire en B.3 comme limite connue.

### M1. MOYEN, CONFIRME. `cashier_id` n'est ecrit nulle part

Section visee : B.1 (L2), C.2, C.5 (`get_my_sales`).

Aucune ecriture de `orders.cashier_id` dans `src/` ni dans les fonctions de `schema.sql` (seules occurrences : la colonne, l'index, la cle etrangere, un type). La clause `cashier_id = ANY (...)` de la politique est morte, et "commandes ou `cashier_id` est a soi" dans `get_my_sales` ne comptera jamais rien. Consequence : un caissier a qui on retire `orders.pay` et qui garde `reports.own` ne voit que les commandes qu'il a saisies (`server_id`), pas celles qu'il a encaissees.

Correctif : retirer la clause, ou faire ecrire `cashier_id` par `encaisser_commande` (alors c'est une modification d'une fonction d'argent, a tester). Definir "mes ventes" sur `server_id` et `payments.created_by`, qui sont fiables.

### M2. MOYEN, CONFIRME. Les "rapports de la carte" rendent le chiffre d'affaires exact, et G.1 contredit C.5

Section visee : C.5, G.1, B.3 point 2.

`get_top_items` rend `revenue` par plat avec un `p_limit` libre (`schema.sql:3776`), `get_category_breakdown` ne rend QUE des montants (`:2934`), `get_dish_margins` et `get_venue_top_items` rendent `revenue`. Un chef additionne et obtient le chiffre exact de n'importe quelle periode, par un appel direct. La proposition de G.1 ("pas la ligne de total ni la repartition par categorie en montant") est un reglage d'ecran : la base rend toujours les montants. Et C.5 range `get_category_breakdown` dans la carte alors que G.1 propose de la laisser a l'argent.

Correctif : ecrire les deux variantes en SQL. Si le proprietaire choisit "le chef ne voit pas les montants" : les fonctions de carte rendent quantites, cout matiere et taux de marge, pas `revenue`, et `get_category_breakdown` reste sur `reports.money`. Sinon, dire en B.3 que `reports.menu` donne le chiffre exact, pas "a peu pres".

### M3. MOYEN, PLAUSIBLE. Performance de `kitchen_order_items`

Section visee : C.3, C.7.

`order_id` est une sous-requete scalaire : un filtre `.in('order_id', ...)` ne peut utiliser aucun index. Le `EXISTS` sur `orders` ne porte pas `tenant_id` : le plan probable part de toutes les lignes `order_items` du restaurant (tout l'historique) et sonde `orders` par cle primaire, a chaque rechargement (toutes les 15 s, par ecran). C.7 demande un `EXPLAIN` mais n'annonce pas ce risque.

Correctif : ajouter `o.tenant_id = oi.tenant_id` et le filtre de restaurant dans le `EXISTS`, ou, plus simple et plus robuste, une colonne `order_items.order_kitchen_id` posee par declencheur (colonne simple : indexable, filtrable, relation PostgREST possible, une seule requete cote ecran).

### M4. MOYEN, CONFIRME. Controles negatifs du temps reel absents

Section visee : F.1 (`lot2_diffusion_cuisine`), F.3.

La politique `realtime.messages` n'est testee qu'en SQL, et F.3 ne teste que le cas positif. Manquent, par vraie connexion websocket sur le banc : un caissier et un cuisinier du restaurant B qui tentent le canal prive `kitchen:<A>` (refus attendu) ; un anonyme qui s'abonne au canal PUBLIC du meme nom (rien recu : l'isolation public/prive est une propriete de Realtime a prouver, pas a supposer) ; un cuisinier abonne aux changements de `orders` apres L2-B (rien recu) ; un cuisinier abonne a `notifications` (aucun montant). Temoin : le cuisinier de A recoit.

### M5. MOYEN, PLAUSIBLE. La reprise `reports.menu` ne traite qu'un sens

Section visee : C.5 (reprise), E.0 point 3.

Au lot 1, le seul interrupteur de rapports actif etait `reports.money`. Un gerant a qui le proprietaire l'a retire (`false`) ne voit aujourd'hui aucun rapport. Apres L2-A il gagne les rapports de la carte par la matrice, donc des montants par plat (voir M2). E.0 ne compte que le sens inverse.

Correctif : compter aussi les reglages `reports.money: false` sans `reports.menu`, et soit y ecrire `reports.menu: false`, soit le dire au proprietaire.

### M6. MOYEN, CONFIRME. Inventaire incomplet

Section visee : A.1, A.3, D.

- Abonnements temps reel a `orders` oublies : `src/hooks/usePosUnpaidOrders.ts:166`, `src/hooks/usePOSData.ts:147` (A.3 annonce une recherche exhaustive et en liste quatre). Sans danger (RLS par abonne), mais a tester pour le serveur L2.
- `notifications` EST dans la publication temps reel (`20260226000002_notifications.sql:53`), contrairement a la phrase "seule `orders` ...". Le nettoyage C.6 le couvre, a dire.
- L'etat reel de la publication en production n'est pas dans `schema.sql`. `usePosOccupancy.ts:40` s'abonne a `table_sessions`, qu'aucune migration n'ajoute. Ajouter a E.0 : `SELECT * FROM pg_publication_tables WHERE pubname = 'supabase_realtime'` en production.
- Cache de lecture persistant (`src/components/providers/QueryProvider.tsx:53-70`, 24 heures, sans cle de version) : la tablette d'un cuisinier garde les commandes avec montants lues avant L2-B. Ajouter un `buster` de version dans la PR de code.
- Documents admin mis en cache par le service worker (`src/app/sw.ts:34-39`) : l'accueil rendu cote serveur avec le chiffre reste en cache jusqu'a la deconnexion. Faible, a noter.

### L1. FAIBLE, PLAUSIBLE. Gestes de cuisine en file au moment de L2-B

Section visee : D.2 (file hors ligne).

Un geste mis en file par l'ancien ecran porte `orders.id` (duree de vie 6 heures, `src/lib/offline/outbox.ts:121`). Apres L2-B, "recherche par `id` puis par `kitchen_id`" avec le client membre ne trouve rien pour un poste L3 : "Commande introuvable", classe en refus definitif, geste perdu. Correctif : resoudre `id` vers `kitchen_id` avec le client de service (cela ne revele rien), puis ecrire par la vue. Ou appliquer L2-B plus de 6 heures apres la fermeture.

### L2. FAIBLE, CONFIRME. Droits par defaut des nouvelles fonctions publiques

Les privileges par defaut donnent `EXECUTE` a `anon` et `authenticated` sur toute fonction creee dans `public` (`schema.sql:16601-16604`). C.1 revoque pour `private`, mais rien n'est dit pour `get_my_sales`, `assert_tenant_reports_carte`, `assert_tenant_business_reports_carte`. Ajouter `REVOKE ... FROM PUBLIC, anon` et les inscrire dans `anon_exposure.test.sql`.

### L3. FAIBLE, PLAUSIBLE. Diffusion muette en cas d'erreur

`diffuser_commande_cuisine` avale toute erreur (`EXCEPTION WHEN OTHERS THEN NULL`). Une erreur de type ou de droit rend la diffusion inoperante sans aucune trace ; seul le rechargement de 15 secondes masque la panne. Ajouter un `RAISE WARNING` dans le bloc d'exception et un test qui verifie qu'un message est reellement ecrit.

### L4. FAIBLE. Ecarts de nommage avec D.5 du lot 1

D.5 nommait les gardes `assert_tenant_reports_menu` et `assert_tenant_reports_money`, et `get_house_account_balances` sur `orders.pay` seul. Le lot 2 choisit d'autres noms et `orders.pay OU reports.money`. Sans consequence, a consigner comme ecart assume.

---

## Ce qui a ete verifie et tient

- **Declencheurs a travers la vue** : `garder_statut_cuisine`, `refuser_argent_sans_orders_pay`, `refuser_articles_argent_sans_orders_pay`, `refuser_reecriture_montants_commande` sortent si `current_user` n'est ni `authenticated` ni `anon` (`schema.sql:2844, 5323, 5446`). Une vue ne change pas `current_user` (elle ne change que le role des controles de droits) : les gardes restent actives. PLAUSIBLE tant que le point 2 de la section 0 n'est pas prouve sur le banc, mais je n'ai trouve aucune raison d'en douter. Le repli propose (fonctions d'ecriture) est sain.
- **Vue modifiable** : une table dans le `FROM`, sous-requetes en liste de colonnes et dans le `WHERE` : conforme aux regles des vues modifiables automatiquement ; `id` (renommage simple de `kitchen_id`) reste modifiable et indexe. `security_barrier` est compatible.
- **Fonctions `SECURITY INVOKER` qui lisent des tables fermees** : `exiger_registre_rembourse_pour_annuler`, `encaisser_commande` lisent `payments` et `orders` avec les droits de l'appelant, mais ne sont atteintes que par un poste L1. `close_table_session_if_settled` est `SECURITY DEFINER` (`schema.sql:1200`) : un serveur L2 ne peut pas fermer une table en ignorant la note d'un collegue.
- **Regle du serveur et UPDATE** : la prise en charge (`assignment.service.ts:124`) et le passage a "servie" gardent la ligne visible avant et apres. La fenetre de 24 heures plutot qu'un filtre de statut est le bon choix.
- **`orders.pay` en `limited`** n'ouvre pas L1 : `tenants_avec_droit` a `'full'` par defaut (`schema.sql:6651`).
- **`anon`** : la nouvelle politique est `TO authenticated`, `anon` n'a aucune politique sur `orders` ; ses droits de colonnes ne lui ouvrent pas `kitchen_id`.
- **Liens de suivi des convives** : inchanges, rien ne casse.
- **Evaluation unique par requete** : toutes les fonctions sont sous `(SELECT ...)`, et le premier membre du `OU` court-circuite pour L1.
- **Ordre additif, code, retrait** et retour arriere de L2-B : conformes aux regles du depot.
- **Frontiere des lots** : rien du lot 3 a moitie construit ; `cash.close` et `cash.count` restent "a venir".
- **`payments.created_by`** reference bien `admin_users.id` (`schema.sql:11583`) et est pose par la base.

## Les quatre questions au proprietaire

| Question                           | Avis                                                                                                                                     |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| G.1 rapports de la carte           | Bonne question, proposition insuffisante (M2) : elle doit dire que la base rend les montants, et proposer une variante SQL sans montants |
| G.2 commandes sans serveur         | Bonne question, proposition saine                                                                                                        |
| G.3 page Commandes pour la cuisine | Bonne question, proposition saine. Dependance : fermer `order_notes` (C1)                                                                |
| G.4 "Mes ventes" sur Starter       | Decision technique raisonnable, peut rester une information                                                                              |
| Manquante                          | H3 : caissier, barman, reception, equipier, vente lisent tout le chiffre d'affaires. C'est la question la plus importante du lot         |
| Manquante                          | M5 : un gerant prive de "Rapports d'argent" gagne les rapports de la carte                                                               |

## A integrer avant d'ecrire les migrations

1. C1 : fermer `order_notes`, `stock_movements.reference_id`, l'etiquette et le corps des push ; borner les montants de `get_orders_for_tracking` ; test generique "aucun `orders.id` lisible par L3".
2. H1 : `served_at` dans les droits de colonnes de la vue, apres releve complet des colonnes ecrites.
3. H2 : rechargement automatique de l'ecran cuisine et critere mesurable avant L2-B.
4. H3, M2, M5 : poser les questions au proprietaire.
5. M1, M3, M4, M6 : corriger le document et le plan de tests.

---

# Contre-audit v2

Verdict : **ACCEPT WITH FIXES**. La version 2 traite reellement les constats de la version 1, et les deux decisions du proprietaire (journee de service, rapports de la carte sans montant) sont appliquees par la base. Deux constats nouveaux bloquent l'ecriture des migrations : N1 (un sixieme canal donne encore `orders.id` a la cuisine) et N2 (un poste de caisse ne peut plus annuler une note de la veille, ni une note d'avant minuit). N3 a N9 sont a integrer au document.

Methode : lecture seule de `origin/main` (`7d4aacd9`), rien d'execute. Document v2 lu en entier. `conception-lot1.md` : sections A.5, A.6, B.3 a B.6, C, D.1 a D.4, E.0, E.2 et F lues en entier ; E.1 lue en entier pour sa prose et ses corps de declencheurs, mais les copies mot pour mot des anciennes fonctions du script de retour arriere (environ 370 lignes recopiees de `schema.sql`) n'ont ete que parcourues. Migrations du lot 1 : `100400` lue en entier ; `100000`, `100100`, `120000` lues par leurs instructions et les passages touchant commandes, rapports et postes ; `100200` et `100300` non relues (elles ne touchent ni commandes ni rapports d'apres la conception). "CONFIRME" veut dire confirme par lecture.

## 1. Etat des constats de la version 1

| Constat                               | Etat                                                                                                     | Verification                                                                                                                                                                                                                  |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1 `orders.id` lisible par la cuisine | PARTIEL                                                                                                  | Les cinq fermetures sont justes. Il reste un sixieme canal (N1), une reference oubliee dans `destock_order` (N6) et un ordre d'application a corriger pour le suivi du convive (N7)                                           |
| H1 bouton "Termine"                   | CORRIGE                                                                                                  | `GRANT UPDATE (status, served_at)`. Releve compare au code : `order-lifecycle.ts:222-232`, `actions/orders.ts:525-529`, `order-lifecycle.ts:270-287`. Aucune autre colonne ecrite                                             |
| H2 anciens ecrans                     | PARTIEL                                                                                                  | Rechargement automatique et delai de 72 heures : bien. Le critere ne mesure pas ce qu'il faut (N8)                                                                                                                            |
| H3 postes de caisse                   | CORRIGE par la decision 5, avec trois defauts nouveaux (N2, N3, N4) et la question de minuit (section 4) |
| M1 `cashier_id`                       | CORRIGE                                                                                                  | clause retiree, "mes ventes" sur `server_id` et `payments.created_by`                                                                                                                                                         |
| M2 rapports de la carte               | CORRIGE                                                                                                  | montants a NULL dans les fonctions, `get_category_breakdown` reste a l'argent. Note : ajouter des colonnes de pourcentage change le type de retour, donc `DROP FUNCTION` puis `CREATE` et droits a reposer, a ecrire dans C.5 |
| M3 performance des lignes             | CORRIGE                                                                                                  | `order_kitchen_id` indexee. Voir N11                                                                                                                                                                                          |
| M4 temps reel, essais negatifs        | CORRIGE                                                                                                  | sept cas par vraie connexion, avec temoins                                                                                                                                                                                    |
| M5 reprise                            | CORRIGE                                                                                                  | symetrique, trois colonnes. `reports.view` traduit vers les deux codes : confirme dans `conception-lot1.md` B.5 et MIG1. Voir N12                                                                                             |
| M6 inventaire                         | CORRIGE                                                                                                  | abonnements, publication, cache                                                                                                                                                                                               |
| L1, L2, L3, L4                        | CORRIGES                                                                                                 | traduction par le client de service ; privileges en clair ; `RAISE WARNING` ; noms alignes                                                                                                                                    |

## 2. Constats nouveaux

### N1. HAUT, CONFIRME. `reminders.subject_key` porte `orders.id` et la cuisine le lit

Section visee : A.1 ("`reminders` ... deja fermes par un droit"), regle de A.2.

Le rappel "commande pas commencee" a pour destinataires la cuisine (`src/services/reminders/rules.ts:162-172`, `KITCHEN_POSTES`) et pour cle de sujet `o.id` (`:172`). Le rappel "prete non servie" ecrit `<orders.id>@<ready_at>` (`:136`). Le destinataire lit ses lignes par la politique `reminders_select_own` (`schema.sql:13637`). Un cuisinier lit donc `GET /rest/v1/reminders?select=subject_key` puis appelle `get_orders_for_tracking`. Comme ces rappels concernent des commandes du jour, la borne de 24 heures de C.8 ne protege pas : il obtient les montants reels.

Le test generique prevu ("aucune valeur egale a un `orders.id`") attraperait le premier cas, pas le second, ou l'identifiant est une sous-chaine.

Correctif : cle de sujet construite sur `kitchen_id` (`rules.ts:136, 172`, relecture `reminder.service.ts:191, 203`), reprise des lignes ouvertes, et test generique par CONTENANCE (la valeur texte contient un `orders.id`), pas par egalite.

### N2. HAUT, PLAUSIBLE. Un poste de caisse ne peut plus annuler une note creee avant le debut de la journee

Section visee : C.2 (politique de `orders`, branche caisse).

La conception s'appuie elle-meme sur la regle "un UPDATE doit voir l'ancienne ET la nouvelle ligne" (c'est la raison de la clause `paid_at`). Appliquee a l'annulation : la nouvelle ligne a `status = 'cancelled'`, `paid_at` nul, `created_at` ancien. Aucune des trois clauses ne la rend visible. L'annulation, que `orders.pay` autorise jusqu'au lot 3 (`src/lib/admin-roles.ts:41`, ecriture par le client membre, `order-lifecycle.ts:329`), echoue donc avec une erreur de RLS pour : une commande QR abandonnee la veille (le menage du matin), et toute commande creee avant minuit dans un bar (annulation a 00 h 10 d'une commande de 23 h 50). Le test `lot2_ecritures_inchangees` couvre l'encaissement, pas l'annulation.

Correctif : ajouter une clause qui garde visible la ligne touchee aujourd'hui, par exemple `updated_at >= debut de journee` (le declencheur `update_orders_updated_at` la pose a chaque ecriture), et un test "le caissier annule une note impayee de la veille". A prouver sur le banc.

### N3. MOYEN, CONFIRME. "Les paiements de la journee" ne sont pas ce que la politique rend

Section visee : C.2 (politique de `payments`), decision 5.

La politique de `payments` n'a pas de clause de date : elle herite de la visibilite de la commande. Un paiement saisi AUJOURD'HUI sur une commande ancienne et soldee est invisible pour la caisse (exemple : remboursement du jour, par le gerant, d'une commande payee avant hier : la commande passe a `refunded`, elle sort de la fenetre, la ligne de remboursement aussi). Le calcul de caisse du lot 3 serait faux. Correctif : ajouter `payments.created_at >= debut de journee` dans la branche caisse, et le cas dans le test par poste.

### N4. MOYEN, PLAUSIBLE. Le filtre de journee n'est pas indexable

Section visee : C.1 (`journees_caisse`), C.7.

`created_at >= ((SELECT journees_caisse()) ->> tenant_id::text)::timestamptz` depend de la ligne : aucun index sur `created_at` ne sert. Pour un poste de caisse, toute lecture de `orders` sans filtre de date propre parcourt l'historique du restaurant, et chaque ligne de `payments` et `order_items` sonde `orders` par `EXISTS`. C.7 mesure "la liste de la caisse" mais pas `payments` ni les abonnements temps reel (une evaluation par changement et par abonne). Ajouter ces mesures, ou choisir une borne constante par requete (voir section 4, option fenetre glissante).

### N5. MOYEN, CONFIRME. La parite du fuseau ne peut pas se limiter a une table de pays

Section visee : C.1 (`private.fuseau_pays`), F.2.

`tenants.country` est un texte libre (defaut `'Cameroun'`, `schema.sql:8259`). Le TypeScript le normalise avant de chercher : retrait des accents, apostrophes typographiques, tirets, majuscules, puis noms vers codes (`src/lib/timezones.ts`, `normalizeCountry`, `NAME_TO_CODE`). Le SQL ecrit `CASE p_country ...`. Sans la meme normalisation, "Côte d'Ivoire" ou " Sénégal " tombent sur le fuseau par defaut, soit une heure d'ecart pour le Cameroun ou le Tchad. Un test "pays par pays" sur la table ne le voit pas.

Correctif, au choix : (a) colonne `tenants.fuseau` ecrite par l'application a chaque changement de pays et lue par le SQL (plus de table recopiee, plus de parite a tenir) ; (b) normalisation recopiee en SQL et test de parite sur des variantes brutes, plus les valeurs reelles de `tenants.country` relevees en E.0.

### N6. MOYEN, CONFIRME. C.9 oublie une troisieme lecture dans `destock_order`

`destock_order` lit `reference_id = p_order_id` a trois endroits : `schema.sql:1784`, `:1821` et `:1845` (boucle de synchronisation de la disponibilite des plats). C.9 ne cite que les deux premiers. Si le troisieme reste sur `orders.id`, la boucle ne trouve plus rien, sans erreur. Ajouter la ligne a C.9 et une assertion au test `lot2_stock_reference_cuisine` (la disponibilite d'un plat suit bien la sortie de stock).

### N7. MOYEN, CONFIRME. C.8 dans L2-A casse l'ancien code du convive

`order-confirmed/page.tsx:167-179` fait `toMajor(row.total)` et `toMajor(oi.price_at_order)` sur un type `number`. Avec des NULL (commande de plus de 24 heures), l'ancien code affiche zero ou une valeur invalide entre L2-A et le deploiement. La conception laisse ce point conditionnel ("sinon C.8 passe dans L2-B"). C'est un retrait : le placer d'office APRES le code, comme `100400` au lot 1.

Limite produit a dire au proprietaire : la borne porte sur la date de creation. Un client d'hotel (commandes en chambre reglees au depart) ou une ardoise ne voit plus ses montants apres 24 heures.

### N8. MOYEN, PLAUSIBLE. Le critere E.4 compte des gestes, pas des ecrans ouverts

Section visee : D.1 ligne 6, E.4.

- La ligne de journal `cuisine_identifiant_ancien` n'est ecrite que lorsqu'un ancien ecran envoie un GESTE. Un ancien ecran qui affiche seulement (ecran de passe, service calme) ne laisse aucune trace : zero ligne ne prouve pas zero ecran.
- Le rechargement automatique n'existe que dans le NOUVEAU code. Un onglet ancien ne l'a pas : il reste ancien jusqu'a ce que quelqu'un recharge.
- Ou vit ce journal, et combien de temps est-il conserve ? Non dit.

Correctif : compter les LECTURES de l'ancien ecran dans les journaux de l'API de la base (signature `GET /rest/v1/orders?select=*,order_items(*),server:admin_users...` et canal `kds_orders_*`, que le nouvel ecran n'emet jamais), avec le meme temoin. Envisager que le service worker, deja en `skipWaiting` et `clientsClaim` (`src/app/sw.ts:88-89`), demande le rechargement aux onglets ouverts a son activation.

### N9. MOYEN, CONFIRME. Pas de recensement des tests existants que le lot 2 casse, ni de repetition "ancien code contre base migree"

Le lot 1 l'exigeait (F.1 "Recensement des tests existants a adapter", E.2 etape 2). La version 2 ne le reprend pas. Exemple certain : `postes_ecritures_reelles.test.sql` verifie "`orders` UPDATE statut ... chef oui par `kitchen.track`" par ecriture directe, ce que L2-B interdit. Sont aussi a relire : `argent_orders_pay`, `garde_argent`, `payments_bornes_tous_roles`, `lecture_croisee_restaurants`, `intrusion_isolation_lot1`, `rapports_par_espace`, `rapports_avances`, `registre_stock_lecture_inventaire`, et les parcours `03`, `04`, `08`. Reprendre la procedure du lot 1 : migrations sur le banc, liste des fichiers rouges, une cause par fichier, tout rouge inexplique arrete le travail ; puis l'ancien code lance contre la base apres L2-A.

### Constats faibles

- N10 (CONFIRME). `trg_diffuser_ligne_cuisine` sur DELETE : `delete_admin_user_atomic` supprime toutes les lignes d'un restaurant (`20261128120000:245`), soit un `realtime.send` par ligne. Retirer DELETE du declencheur des lignes, ou ne rien envoyer quand le restaurant est en cours de suppression.
- N11 (CONFIRME). `set_order_item_tenant_id` ne lit la commande que si `tenant_id` est nul (`schema.sql:6348`). "Une colonne de plus dans le meme SELECT" laisserait `order_kitchen_id` nul pour une ligne inseree avec son `tenant_id`, et l'insertion echouerait (NOT NULL). Rendre la lecture inconditionnelle.
- N12 (PLAUSIBLE). La reprise recopie un `reports.money: false` meme quand ce refus ne retire rien (un chef, qui ne l'a pas par defaut). Ce chef perdrait les rapports de la carte que le cahier des charges lui donne. Ne recopier `false` que la ou la matrice donnait `reports.money` aux postes de la personne. E.0 point 4 doit lister ces lignes par poste.
- N13. Le push "nouvelle commande" envoie le cuisinier vers `/orders`, page qu'il perd (decision 3) : adresse selon le droit. Conventions du lot 1 a reprendre dans les extraits : fichiers idempotents (`IF EXISTS`, `OR REPLACE`), delimiteurs `$function$` (le test de parite lit la derniere migration). B.3 : points numerotes 6 avant 5.
- N14. C.10 point 2 et 3 (cache selon les droits) est le morceau le plus complexe de la PR de code pour un risque faible. Le `buster` de version suffit a l'objectif ; le reste peut attendre s'il retarde le lot.

## 3. Lot 1 : rien ne contredit le lot 2, trois points a reprendre

Lu en entier : A.5, A.6, B.3 a B.6, C, D.1 a D.4, E.0, E.2, F.

- Matrice B.3 identique a `private.matrice_postes` (`schema.sql:223`) et a la matrice B.2 du lot 2. Le chef a bien `reports.menu`, les postes de caisse `reports.own`.
- Resolution C : un reglage `true` donne `full`, tout autre donne rien ; `has_tenant_money_permission` exige les quatre droits en `full`. Les hypotheses du lot 2 (le caissier ne rembourse ni n'offre) tiennent.
- Le balayage de fin de MIG2 et le test `catalogue_droits_codes_connus` couvrent deja les litteraux passes a `tenants_avec_droit` : les codes du lot 2 sont tous au catalogue.
- D.2 : `service-manager.service.ts` (qui peut etre affecte a une table) et l'auto-affectation de la caisse ne lisent que `admin_users` et `table_assignments` : non touches.
- `garder_statut_cuisine` (`100400`) est en droits de l'appelant et se declenche sur `UPDATE OF status` : une ecriture par la vue la declenche. Coherent avec C.3.
- A reprendre du lot 1 : le recensement des tests (N9), la repetition avec l'ancien code (N9), et la regle "un retrait passe apres le code" appliquee a C.8 (N7).

## 4. La journee de service a minuit, pour un etablissement ouvert apres minuit

Panne concrete, bar ouvert de 18 h a 4 h, poste de caisse sans `reports.money` :

- A 00 h 00, la liste des commandes et la caisse perdent toutes les commandes SOLDEES avant minuit. Le detail, le recu et la reimpression d'une commande payee a 23 h 50 rendent "introuvable".
- Une commande ouverte a 23 h 40 reste visible tant qu'elle est impayee, mais ne peut plus etre annulee (N2).
- Les paiements d'avant minuit de ses collegues disparaissent : le total "du jour" repart de zero au milieu du service. Le comptage de caisse du lot 3 couperait un service en deux.
- Le tableau de bord a deja ce defaut (meme regle) ; le lot 2 le fait passer d'un affichage a un refus de la base.

Options, sans trancher :

| Option                                                     | Pour                                                                                                 | Contre                                                                                                                                            |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Heure de bascule fixe (par exemple 06 h 00 locale)         | une constante, aucun reglage, couvre bars et lounges                                                 | faux pour un etablissement ouvert 24 heures ou qui ouvre a 5 h ; le tableau de bord doit suivre la meme regle, sinon l'ecran et la base divergent |
| Reglage par restaurant (heure de debut de journee)         | exact pour chacun ; `tenants.opening_hours` existe deja et pourrait le proposer                      | un ecran, un droit (qui le change ?), une garde, une parite de plus ; un chantier a part                                                          |
| Session de caisse (ouverture et cloture, lot 3)            | colle au metier, regle aussi le comptage a l'aveugle                                                 | depend d'objets du lot 3 qui n'existent pas ; une cloture oubliee ouvre la fenetre sans fin, il faut un plafond                                   |
| Fenetre glissante (les N dernieres heures, par exemple 18) | aucune frontiere, aucun fuseau, aucune table de pays (N5 disparait), filtre indexable (N4 disparait) | ce n'est plus "la journee" du tableau de bord ; le caissier du matin voit la fin de la veille                                                     |

## 5. A integrer avant d'ecrire les migrations

1. N1 : rappels sur `kitchen_id`, test par contenance.
2. N2 : annulation d'une note ancienne par la caisse, clause et test.
3. N3, N4, N5 : paiements du jour, mesures, fuseau.
4. N6, N7 : troisieme reference du stock ; C.8 apres le code.
5. N8, N9 : critere de L2-B sur les lectures ; recensement des tests et repetition avec l'ancien code.
6. Minuit : poser la question au proprietaire avec les quatre options.

---

# Contre-audit v3

Verdict : **ACCEPT WITH FIXES**. La version 3 corrige N1 a N14 et les deux partiels. Il reste UN constat bloquant, cree par la correction de N2 (V1 : la clause `updated_at` rouvre chaque jour a la caisse les commandes d'il y a 90 jours), et un constat a integrer avant d'ecrire L2-A (V2 : la colonne `tenants.timezone` et la creation d'un restaurant). Les autres sont des precisions.

Methode : lecture seule de `origin/main` (`7d4aacd9`, inchange), rien d'execute. Lu : tout ce qui differe entre la version 2 et la version 3 (journal, C.1, C.2, C.3, C.4, C.5, C.6, C.7, C.8, C.9, C.10, C.11, D.1, E.0, E.1, E.4, F.0, F.1, F.2, F.3, G), et la politique de `orders` dans sa forme finale. Les parties inchangees depuis la version 2 n'ont pas ete relues. "CONFIRME" veut dire confirme par lecture du code et du schema.

## 1. Etat des constats de la version 2

| Constat                                      | Etat                                                  | Verification                                                                                                                                                                                                                                 |
| -------------------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1 (partiel en v2)                           | CORRIGE                                               | six canaux fermes, test generique par contenance avec temoin. Je n'ai pas trouve de septieme canal                                                                                                                                           |
| H2 et N8                                     | CORRIGE pour le critere, PARTIEL pour le rechargement | le critere porte sur les lectures de l'ancien ecran dans les journaux de l'API, avec temoin : c'est la bonne mesure (l'ancien ecran relit toutes les 15 s, `useKitchenData.ts:274`). Le rechargement par le service worker a une limite (V4) |
| N1 rappels                                   | CORRIGE                                               | C.11, sites exacts (`rules.ts:136, 172`, `reminder.service.ts:191, 203`), double reprise                                                                                                                                                     |
| N2 annulation par la caisse                  | CORRIGE, mais la correction cree V1                   |                                                                                                                                                                                                                                              |
| N3 paiements du jour                         | CORRIGE                                               | clause `payments.created_at`, index `idx_payments_tenant_created` existant (`schema.sql:9942`)                                                                                                                                               |
| N4 filtre non indexable                      | PARTIEL                                               | la borne constante regle `created_at` et `updated_at` ; la troisieme branche ne peut pas utiliser d'index (V3)                                                                                                                               |
| N5 fuseau                                    | CORRIGE dans le principe                              | plus de table de pays en SQL. Voir V2                                                                                                                                                                                                        |
| N6, N7, N9, N10, N11, N12, N13, N14, note M2 | CORRIGES                                              | `:1845` ajoutee ; borne de 24 heures dans L2-B ; F.0 et repetition de l'ancien code ; DELETE retire ; lecture inconditionnelle ; reprise selon la matrice ; adresse du push ; `buster` seul ; `DROP` puis `CREATE` avec droits reposes       |

## 2. Constats nouveaux

### V1. HAUT, CONFIRME. La clause `updated_at` rend visibles a la caisse des commandes anciennes touchees par l'entretien

Section visee : C.2 (branche caisse, "ligne TOUCHEE aujourd'hui").

`updated_at` est pose par `update_orders_updated_at` a CHAQUE ecriture, quel que soit le role (`schema.sql:10985`, corps sans condition). Or des ecritures d'entretien touchent des commandes anciennes avec la cle de service :

- l'anonymisation nocturne vide les colonnes personnelles de toutes les commandes qui passent le delai de conservation (`src/services/retention.service.ts:89-100`, `.lt('created_at', limite)`) ;
- toute reprise de donnees future sur `orders` ferait de meme pour tout l'historique.

Scenario : chaque nuit, les commandes d'il y a 90 jours sont anonymisees, donc "touchees aujourd'hui". Le lendemain, tout poste de caisse les lit en entier, montants compris, et les recoit aussi par le temps reel. Jour apres jour, il reconstitue le chiffre d'affaires avec 90 jours de retard. La decision 5 ("l'historique complet demande `reports.money`") n'est plus tenue. Une migration qui ferait un `UPDATE` sur toute la table ouvrirait tout l'historique pendant une journee.

Correctif, au choix :

- ne pas utiliser `updated_at`. Garder `paid_at >= borne` (version 2) et ajouter `(status = 'cancelled' AND cancelled_le >= borne)` avec une colonne dediee posee seulement par les gestes de caisse (ou une colonne unique `touchee_caisse_at` posee par un declencheur quand `status`, `payment_status` ou `paid_at` change sous `authenticated`) ;
- ou faire que `update_orders_updated_at` ne bouge pas `updated_at` quand seules des colonnes personnelles ou techniques changent. Plus fragile : toute nouvelle tache d'entretien doit y penser.

Dans les deux cas, test avec temoin : "apres l'anonymisation nocturne d'une commande soldee ancienne, le caissier ne la lit pas". Le remboursement du jour (N3) reste couvert par la clause de `payments`.

### V2. MOYEN, CONFIRME. `tenants.timezone` : creation d'un restaurant, droits de colonnes, derive

Section visee : C.1, D.1 ligne 25, E.1 (`NOT NULL` dans L2-B).

- Les deux fonctions de creation sont du SQL sans pays ni fuseau en parametre (`provision_group_restaurant`, `schema.sql:4838` ; `provision_signup_tenant`, `:4887`). Elles ne peuvent pas "ecrire le fuseau depuis `resolveTenantTimezone`". Le pays prend le defaut de la colonne (`'Cameroun'`, `:8259`). Apres le `NOT NULL` de L2-B, une creation qui n'ecrit pas le fuseau echoue : l'inscription serait en panne. `provision_signup_tenant` est appelee par `src/services/signup.service.ts:69`, fichier PROTEGE : le modifier demande l'accord explicite du proprietaire, a ecrire dans le document.
- `tenants` a des droits par colonne pour `authenticated` (`schema.sql:16315` pour `country`). Les deux colonnes nouvelles n'en auront aucun : dire qui les ecrit (client de service, ou droit de colonne plus la politique `settings.edit`, `:12912`) et qui les lit.
- `authenticated` peut modifier `country` en direct (`UPDATE("country")`), sans passer par le code qui recalcule le fuseau : le fuseau peut deriver.
- Trois ecrivains du pays, pas un : `onboarding.save-step.ts:43`, `onboarding.complete.ts:169`, `tenant.service.ts:78`.

Correctif propose : `timezone text NOT NULL DEFAULT 'Africa/Douala'` des L2-A (c'est le fuseau du pays par defaut, un seul couple a tenir en parite par un test), les trois ecrivains recalculent, garde `assert_valid_timezone` par declencheur, et un controle de coherence (script en lecture : pour chaque restaurant, fuseau stocke = fuseau calcule) lance en E.0 et avant L2-B. Plus de panne d'inscription possible, plus de fichier protege a toucher.

Consequence a noter : l'etat "restaurant sans fuseau" teste en F.1 ne peut plus exister apres le `NOT NULL`. Et dans cet etat, un encaissement echouerait (la nouvelle ligne ne serait visible par aucune clause) : "echec ferme" voudrait dire caisse bloquee. Raison de plus pour le defaut.

### V3. MOYEN, PLAUSIBLE. La branche "non soldee" n'est pas indexable, le plan annonce en C.7 ne peut pas sortir

`coalesce(payment_status, 'pending') NOT IN ('paid', 'refunded', 'comp') AND status <> 'cancelled'` : une expression `coalesce` et deux negations. `idx_orders_payment_status` (`schema.sql:9816`) ne peut pas la servir, et un `BitmapOr` exige que CHAQUE branche soit indexable. Le plan retombera sur toutes les commandes du restaurant. Correctif : ecrire la branche en positif (`payment_status IS NULL OR payment_status IN ('pending', 'partial')`, apres releve des valeurs reelles en E.0), ou creer un index partiel dont le predicat est exactement cette branche. La mesure exigee en C.7 tranchera ; la cible "aucun parcours sequentiel" ne suffit pas, il faut aussi le nombre de lignes lues.

### V4. MOYEN, PLAUSIBLE. Le service worker n'atteint pas un onglet qui ne verifie jamais sa mise a jour

`RegisterSW.tsx` enregistre le service worker une fois et n'appelle jamais `registration.update()`. Le navigateur ne cherche une nouvelle version qu'a une navigation, ou a un evenement push ou de synchronisation si la derniere verification a plus de 24 heures. Un onglet cuisine laisse ouvert sans navigation, sur un appareil sans push, peut donc ne jamais installer le nouveau service worker, et ne jamais etre recharge. Le point 8 de la section 0 doit se prouver dans CETTE condition (onglet inactif plus de 24 heures, avec et sans push), pas seulement "le rechargement fonctionne". Sans consequence sur la surete : le critere E.4 (journaux de l'API) reste la porte, et il est bon. Mais il peut rester ouvert longtemps ; prevoir le geste humain (message au proprietaire, deja en E.4 point 4).

### Precisions (faibles)

- V5. Tableau de bord d'un poste de caisse : il interroge depuis minuit (`getTenantDayStart`), la base rend depuis l'heure de bascule. Avec une bascule a 6 h, a 7 h du matin le tableau de bord d'un caissier affiche un total ampute des heures 0 h a 6 h, sans le dire. Les ecrans des postes de caisse (D.1 lignes 10 et 11) doivent utiliser la meme borne que la base DANS ce lot, pas "plus tard".
- V6. `service_day_start_hour ... DEFAULT 6` est ecrit avant la decision G.1. Si le proprietaire choisit minuit, le defaut est 0 ; s'il choisit la fenetre glissante, ni cette colonne ni `timezone` ne servent a ce lot et ne doivent pas etre creees. Attendre la reponse avant d'ecrire L2-A.
- V7. Critere E.4 : confirmer que les journaux de l'API gardent bien les parametres de requete (`select=...`) et ne sont pas echantillonnes, sur le banc, avec le temoin prevu.

## 3. G.1 : chaque option est-elle realisable avec cette conception ?

| Option                                  | Realisable     | Remarque                                                                                   |
| --------------------------------------- | -------------- | ------------------------------------------------------------------------------------------ |
| A. Heure par restaurant, 6 h par defaut | oui            | la colonne existe ; il faut le champ de reglage, le droit de colonne (V2) et V5            |
| B. 6 h pour tous                        | oui            | meme SQL, sans ecran ; V5                                                                  |
| C. Minuit                               | oui            | defaut a 0 ; identique au tableau de bord, V5 sans objet                                   |
| D. Fenetre glissante                    | oui            | corps de `journees_caisse` remplace, plus de fuseau ni de colonne (V2 et V6 disparaissent) |
| Session de caisse (lot 3)               | oui, plus tard | seul le corps de `journees_caisse` change, les politiques restent                          |

Dans les quatre cas, V1 reste a corriger : il ne depend pas de l'heure de bascule.

## 4. A integrer avant d'ecrire les migrations

1. V1 : remplacer la clause `updated_at` par une marque posee seulement par les gestes de caisse, avec le test d'anonymisation.
2. V2 : fuseau avec defaut, ecrivains, droits de colonnes, controle de coherence ; aucun fichier protege touche.
3. V3 : branche "non soldee" indexable.
4. V4, V5, V6, V7 : preuve du rechargement en condition reelle ; meme borne dans les ecrans de caisse ; attendre G.1 ; journaux.

---

# Contre-audit v4

Verdict : **ACCEPT WITH FIXES**. V1 a V7 sont corriges. La marque `caisse_at` tient contre l'entretien, la cle de service, les fonctions `SECURITY DEFINER`, les migrations et l'ecriture directe. Il reste un seul constat de fond, W1 : la marque est posee par TOUT changement de statut, ce qui laisse un poste de cuisine ou un serveur rendre lisibles a la caisse d'anciennes commandes soldees. Le correctif tient en une condition du declencheur. Aucun autre point ne bloque l'ecriture des migrations, une fois G.1 tranchee.

Methode : lecture seule de `origin/main` (`7d4aacd9`, inchange), rien d'execute. Lu : tout ce qui differe entre la version 3 et la version 4. Releve des ecrivains de `orders` refait par recherche dans `schema.sql` (toute instruction `UPDATE` ou `DELETE` sur `orders` dans un corps de fonction) et dans `src/` (tout `.from('orders')` suivi d'une ecriture). Limite : ma recherche dans `schema.sql` porte sur les lignes qui commencent par `UPDATE` ou `DELETE FROM` ; une ecriture construite en SQL dynamique m'echapperait.

## 1. Etat des constats de la version 3

| Constat                         | Etat    | Verification                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| V1 `updated_at`                 | CORRIGE | `updated_at` retire. Marque `caisse_at` et `paid_at`. Voir l'analyse du declencheur ci-dessous et W1                                                                                                                                                                                                                                                                                                                                         |
| V2 `tenants.timezone`           | CORRIGE | `NOT NULL DEFAULT 'Africa/Douala'` : c'est bien le fuseau que `resolveTenantTimezone` rend pour le defaut `'Cameroun'` (`timezones.ts`, `CAMEROUN` vers `CM` vers `Africa/Douala`). Les trois ecrivains du pays sont les bons (`onboarding.save-step.ts:43`, `onboarding.complete.ts:169`, `tenant.service.ts:78`). Les fonctions de creation et le fichier protege ne sont pas touches. Droits de colonnes ecrits, derive dite et controlee |
| V3 predicat et index            | CORRIGE | valeurs reelles verifiees dans la contrainte `orders_payment_status_check` (`schema.sql:7737`) : `pending`, `paid`, `partial`, `refunded`, `comp`, et la colonne accepte NULL (`:7710`). "Non soldee" = NULL, `pending`, `partial` : exact. Voir W3 pour le test                                                                                                                                                                             |
| V4 service worker               | CORRIGE | limite ecrite, preuve exigee dans la condition reelle, le critere des journaux reste la porte                                                                                                                                                                                                                                                                                                                                                |
| V5 tableau de bord de la caisse | CORRIGE | `get_service_day_start`, une seule source                                                                                                                                                                                                                                                                                                                                                                                                    |
| V6 defaut avant decision        | CORRIGE | tableau par option, L2-A ecrite apres la reponse                                                                                                                                                                                                                                                                                                                                                                                             |
| V7 journaux                     | CORRIGE | verification sur le banc avec temoin                                                                                                                                                                                                                                                                                                                                                                                                         |

## 2. Le declencheur `marquer_geste_caisse` : qui peut poser la marque

| Chemin                                                                                                               | Pose la marque ?                                                                 | Raison                                                                                                                                     |
| -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Anonymisation nocturne (`retention.service.ts:95-100`, cle de service)                                               | non                                                                              | `current_user` vaut `service_role`                                                                                                         |
| Caisse par la route `/api/orders/pos` (`apply-pos-payment.ts:42`, cle de service)                                    | non, mais `paid_at` du jour                                                      | voulu                                                                                                                                      |
| `expire_stale_payment_sessions` (`schema.sql:2587`), `reassign_order_table` (`:4984`), `reset_tenant_data` (`:6083`) | non                                                                              | `SECURITY DEFINER` : `current_user` vaut le proprietaire de la fonction                                                                    |
| `rendre_coupon_commande` (`:5870`, droits de l'appelant, appelee avec la cle de service)                             | non                                                                              | ni statut ni paiement ne changent                                                                                                          |
| Migration ou reprise                                                                                                 | non                                                                              | `postgres`                                                                                                                                 |
| Ecriture directe d'un membre par l'API (`PATCH` avec `caisse_at`)                                                    | non                                                                              | la valeur est remplacee par l'ancienne ; et sans `orders.pay`, la garde d'argent refuse deja toute colonne hors statut (`schema.sql:5369`) |
| Par les vues de cuisine                                                                                              | la colonne n'y est pas, mais un changement de `status` par la vue POSE la marque | voir W1                                                                                                                                    |
| `anon`                                                                                                               | non                                                                              | aucune politique d'ecriture, et le declencheur ne traite que `authenticated`                                                               |

Ordre des declencheurs verifie : `trg_orders_marque_caisse` passe apres `trg_argent_exige_orders_pay` et `trg_montants_commande_non_reecrits` (ordre alphabetique), qui comparent donc des lignes ou la marque n'a pas encore bouge. Aucune garde existante n'est perturbee.

## 3. Constats nouveaux

### W1. MOYEN, CONFIRME par lecture. Un changement de statut suffit a rouvrir une ancienne commande soldee a la caisse

Section visee : C.12 (condition du declencheur), C.3 (fenetre des vues).

La marque est posee quand `status`, `payment_status` OU `paid_at` change sous `authenticated`. Deux chemins permettent de changer le statut d'une commande ancienne ET soldee :

- les vues de cuisine contiennent toute commande au statut actif, sans limite d'age (`status IN ('pending', 'confirmed', 'preparing', 'ready')`). Une commande payee dont le statut n'a jamais ete avance y reste. Ce cas existe : le code prevoit deja les "tables payees dont la commande n'a jamais ete marquee servie" (`order-lifecycle.ts:28`, `STALE_PAID_ORDER_MS`). Un barman ou un equipier (poste de caisse AVEC `kitchen.track`) passe ces commandes a `delivered` par la vue, la marque se pose, et il les lit ensuite dans `orders` avec leurs montants. Un cuisinier qui fait le menage des vieux tickets les ouvre, sans le vouloir, a tous les postes de caisse ;
- un serveur voit ses propres commandes de toute date : s'il change le statut d'une ancienne commande soldee, elle devient lisible a la caisse pour la journee.

Ce n'est pas tout l'historique (seulement les commandes restees a un statut actif, ou celles d'un serveur complice), mais c'est une lecture d'argent ancien que la decision 5 reserve a `reports.money`.

Correctif : la marque n'est utile que pour l'annulation (N2). Servir une commande non soldee la laisse visible par la branche "non soldee", et une commande encaissee l'est par `paid_at`. Reduire la condition a : `payment_status` ou `paid_at` change, OU `status` devient `cancelled`. Une commande soldee ne s'annule pas sans remboursement (`schema.sql:5352`), donc ce chemin ne rouvre rien. Ajouter au test V1 : "un cuisinier passe `delivered` une commande soldee de 30 jours par la vue : `caisse_at` reste nul, le caissier ne la lit pas".

### W2. FAIBLE, CONFIRME. Le releve C.12 contient des lignes inexactes

Sans consequence sur la surete (aucun de ces ecrivains ne pose la marque a tort), mais le releve doit etre juste puisqu'un test le verrouille :

- `record_refund` et `close_table_session_if_settled` n'ecrivent PAS `orders`. Le changement de `payment_status` apres un remboursement est fait par `src/services/payment.queries.ts:153`, avec le client du membre : la marque est donc posee, et la commande remboursee aujourd'hui est visible de la caisse. C'est ce que le test N3 attend, mais ce n'est pas ce que le tableau dit.
- "Paiement en ligne confirme (Wave, Orange Money), routes de paiement" : aucune route de ce genre n'existe dans `src/app/api` a ce commit (seuls restent des colonnes et `expire_stale_payment_sessions`). Ecrire plutot la regle pour le futur encaissement Ligdicash : confirmation par la cle de service, `paid_at` du jour.
- "Suppression d'un membre, `schema.sql:1603`" : la remise a nul de `server_id` vient des cles etrangeres `ON DELETE SET NULL` (`:11511`, `:11543`), pas d'une ecriture de la fonction.
- Manquent : `rendre_coupon_commande` (`:5870`), `revertPaidFlip` (`order-lifecycle.ts:82`, cle de service, remet `payment_status` a `pending`), l'offert (`payment.service.ts:261`, client du membre), la suppression de commandes (`actions/orders.ts:230`).

### W3. FAIBLE, PLAUSIBLE. Le test d'identite du predicat par comparaison de texte est fragile

`payment_status` est un `character varying(20)` : PostgreSQL reecrit le predicat avec des conversions (`(payment_status)::text = ANY (...)`), et pas forcement de la meme facon dans `pg_policies` et dans `pg_indexes`. Comparer les deux textes "mot pour mot" peut echouer sans raison, ou passer par hasard. Preferer une preuve par le plan : sous le jeton d'un caissier, `EXPLAIN` de la liste des commandes montre `idx_orders_non_soldees`. Par ailleurs la premiere branche (`created_at`) ne peut pas etre servie par `(tenant_id, status, created_at)` sans egalite sur `status` ; l'index utilisable est `idx_orders_created_at` (`schema.sql:9781`). La mesure de C.7 le dira, mais le plan "attendu" est a corriger.

### W4. FAIBLE. Deux attentes de test a preciser

- "Un membre ne peut pas poser `caisse_at` a la main (valeur ignoree)" : vrai pour qui a `orders.pay`. Pour un serveur ou un poste de cuisine, la garde d'argent leve 42501. Le test doit couvrir les deux.
- Le test N3 dit "le remboursement est visible, avec sa commande" : avec W1 corrige, la commande reste visible parce que `payment_status` change sous le jeton du gerant (W2). A ecrire tel quel.

## 4. G.1, toujours en attente

Le tableau "ce que la reponse change" est exact : seuls le corps de `journees_caisse` et la presence de deux colonnes varient. W1 ne depend pas de la reponse.

## 5. A integrer

1. W1 : condition du declencheur reduite, test ajoute.
2. W2 : releve C.12 corrige, refait par programme a l'implementation comme prevu.
3. W3, W4 : preuve par le plan, attentes de test precisees.

---

# Contre-audit v5

Verdict : **ACCEPT**. W1 a W4 sont corriges. Je n'ai plus de constat qui demande une nouvelle version du document. Deux precisions faibles sont a reporter directement dans les tests a l'implementation. La question G.1 (heure de debut de la journee de service) reste au proprietaire : L2-A ne s'ecrit qu'apres sa reponse.

Methode : lecture seule de `origin/main` (`7d4aacd9`, inchange), rien d'execute. Lu : tout ce qui differe entre la version 4 et la version 5. Chaque numero de ligne du releve C.12 a ete reverifie dans le code. Ce verdict porte sur la conception ; les points de la section 0 du document (vue modifiable, `current_user` dans les declencheurs, droits de colonnes par PostgREST, Realtime prive, regle de l'UPDATE qui doit voir la nouvelle ligne) restent a PROUVER sur le banc avant d'ecrire les migrations, comme le document le prevoit.

## 1. Etat de W1 a W4

| Constat                                       | Etat    | Verification                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W1 marque posee par tout changement de statut | CORRIGE | condition reduite au paiement (`payment_status`, `paid_at`) et au passage a `cancelled`. Chemins restants examines : la vue de cuisine n'accorde que `status` et `served_at`, donc aucun changement de paiement par la vue ; annuler une commande `paid` est refuse (`schema.sql:5352`) ; annuler une commande `comp` ou `refunded` exige l'autorite d'argent complete (`:5391-5400`), que ni barman, ni equipier, ni serveur n'ont ; changer une colonne de paiement exige `orders.pay` (`:5369`) et une ligne deja visible. Aucun poste sans `reports.money` ne peut poser la marque sur une ancienne commande soldee qu'il ne voit pas deja |
| W2 releve des ecrivains                       | CORRIGE | numeros verifies : `retention.service.ts:95-100`, `apply-pos-payment.ts:42`, `schema.sql:1870`, `payment.queries.ts:153`, `payment.service.ts:261`, `order-lifecycle.ts:329`, `:229-231`, `:82`, `assignment.service.ts:124-125`, `actions/orders.ts:230`, `schema.sql:5870, 2587, 4984, 6083, 1399`, cles etrangeres `:11511, 11543`. Le SQL dynamique est ajoute a la consigne de releve par programme                                                                                                                                                                                                                                       |
| W3 preuve par le plan                         | CORRIGE | `EXPLAIN` nomme l'index, avec temoin ; index de la branche `created_at` corrige (`idx_orders_created_at`, `:9781`), repli `(tenant_id, created_at)` prevu                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| W4 attentes de test                           | CORRIGE | deux cas pour l'ecriture directe de `caisse_at` ; raison de la visibilite du remboursement ecrite                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

## 2. Precisions faibles, sans nouvelle version

- P1. Remboursement PARTIEL : `payment_status` peut ne pas changer (la commande reste `paid`). La marque n'est alors pas posee : le caissier voit la ligne de remboursement du jour, pas la commande ancienne. Le test N3 doit dire "remboursement TOTAL" pour le cas ou la commande redevient visible, et ajouter le cas partiel avec l'attente inverse. L'ecran de la caisse doit afficher un paiement dont la commande n'est pas lisible sans erreur.
- P2. Releve C.12 : `anonymize_closed_tenants` (`schema.sql:551`) et la sortie de stock (`:1769`) sont cites parmi les ecrivains de `orders` ; a confirmer par le releve par programme (ma recherche par lignes `UPDATE` ne les rend pas). Sans effet : ce sont des fonctions `SECURITY DEFINER` ou appelees avec la cle de service, elles ne posent pas la marque.
- P3. Cas residuel accepte : une personne a qui le proprietaire a donne les quatre droits d'argent ET le suivi cuisine, sans `reports.money`, pourrait annuler par la vue une ancienne commande offerte ou remboursee restee a un statut actif, et la lire ensuite. C'est une combinaison que le proprietaire doit poser lui-meme, sur une personne a qui il confie deja l'autorite sur l'argent.

## 3. Rappel de ce qui reste ouvert, hors conception

1. G.1 : reponse du proprietaire, puis ecriture de L2-A.
2. Les preuves sur le banc de la section 0 du document, avant toute migration.
3. Le recensement F.0 des tests existants et la repetition de l'ancien code contre la base apres L2-A.
4. Le critere E.4 (journaux de l'API) avant L2-B, et l'accord ecrit du proprietaire.
