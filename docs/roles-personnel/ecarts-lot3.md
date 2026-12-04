# Lot 3 des rôles : écarts entre la conception et la réalisation

Conception : `audit-attabl-2026-12/conception-lot3.md` (version 1 du 2026-12-03, écrite au commit `cea7886b`).
Réalisation : branche `feat/roles-lot3-code-responsable`, partie de `origin/main` au commit `a19a1b31` (après les PR #528, #531 et #533).
Décisions du propriétaire appliquées : F.1 à F.10 selon les recommandations de la section F, F.11 respecté tel quel.

Chaque écart dit ce qui a changé, pourquoi, et ce que cela change pour le propriétaire.

---

## 1. Le code réel avait bougé depuis la conception

### 1.1 Encaissement : `record_tender` porte la règle du serveur (B.5)

- **Conception** : la règle « le serveur n'encaisse que le compte marchand » était posée dans les gardes de table (`garder_ecriture_registre_paiements`, politique `payments_tenant_insert`, liste blanche de colonnes dans `refuser_argent_sans_orders_pay`).
- **Réalité depuis la PR #531** : tout encaissement passe par `record_tender`, fonction SECURITY DEFINER. Les gardes de table voient `current_user = postgres` et laissent passer.
- **Réalisation** : `record_tender` contrôle lui-même `private.peut_encaisser(restaurant, moyen)` (entier : tout ; borné : Wave, Orange Money, MTN, Free ; aucun : rien) et lève `42501` avec l'indice `moyen_non_autorise`. Pour le rôle service (route de caisse), si l'auteur nommé n'a qu'un niveau borné, les espèces et la carte sont refusées aussi. `encaisser_commande` (INVOKER) utilise le même contrôle. Aucun second chemin d'encaissement n'est créé.
- **Insertion directe dans `payments`** : garde inchangée (`orders.pay` entier, remboursement réservé à l'autorité argent). La conception voulait l'ouvrir au serveur borné ; c'est inutile puisque `record_tender` est le seul chemin, et plus sûr ainsi. Prouvé par `roles_lot3_serveur_mobile_money.test.sql`.
- **Liste blanche de colonnes pour le serveur borné** : non construite, pour la même raison (le statut de paiement est écrit par `record_tender`, pas par un UPDATE du serveur).

### 1.2 Remboursement : `record_refund` recalculait déjà le statut (B.4)

La PR #531 a ajouté le recalcul du statut et la marque `caisse_at` dans la transaction de `record_refund`. Le lot 3 n'ajoute que l'autorisation.

- **Conception** : nouvelle surcharge avec `p_autorisation`, l'ancienne signature restant jusqu'à L3-B.
- **Réalisation** : l'ancienne signature est **remplacée** (DROP puis CREATE dans la même transaction), avec `p_autorisation uuid DEFAULT NULL` en septième argument. Raison : deux surcharges compatibles rendent l'appel PostgREST ambigu (`PGRST203`) pour l'ancien code. L'ancien code appelle avec six arguments nommés et retombe sur le défaut : il continue de marcher.

### 1.3 Offrir : `cancel_comp` existe (PR #531)

L'annulation d'un offert reste réservée au propriétaire et au gérant avec l'autorité argent (`cancel_comp`, inchangé). Seul « offrir » passe à `orders.discount` (F.5).

### 1.4 Moyens mobile money déjà actifs (PR #528)

F.4 option B est déjà en place côté réglages : rien à activer. Le lot 3 ajoute la liste « compte marchand » à deux endroits (`private.moyens_compte_marchand()` et `MERCHANT_METHOD_IDS`), comparés par un test Vitest qui lit la migration.

### 1.5 Coupons : `claim_coupon_usage` n'est exécutable que par le rôle service

La conception changeait leur garde interne (`orders.pay` vers `orders.discount`). Ces deux fonctions n'ont le privilège EXECUTE que pour `service_role` : un employé ne peut pas les appeler, leur garde interne ne sert donc à rien pour lui. Elles ne sont **pas modifiées**. La règle vit dans la route `/api/orders/pos` (Remise entière, ou bornée avec une autorisation consommée par le client de l'employé), comme la conception le disait déjà (F.11 point 4). Un test pgTAP prouve qu'un employé ne peut pas exécuter `claim_coupon_usage`.

---

## 2. Choix de réalisation

### 2.1 Ce qui est dans L3-A et ce qui est différé

- **L3-A** (`20261204190000_roles_lot3_a_code_responsable_additif.sql`, additive) contient aussi quatre **élargissements** que la conception mettait en L3-B : rembourser avec `orders.refund` seul (au lieu des quatre droits), supprimer une commande impayée avec `orders.cancel` entier, offrir avec `orders.discount` entier, et **annuler une commande avec `orders.cancel` entier** sans `orders.pay` (garde `refuser_argent_sans_orders_pay` ; l'ancien droit `orders.pay` reste accepté jusqu'à L3-B). Ce sont des ouvertures, pas des retraits : elles ne cassent rien pour l'ancien code. Le contrôle E.0 compte **0 personne** concernée en production aujourd'hui pour chacun des quatre (voir section 4 ; l'annulation a été recomptée le 2026-12-04 après l'audit, en lecture seule).
- **Numéro** : la migration était d'abord numérotée `20261204150000`, inférieur à `20261204160000` (retrait Flutterwave, déjà appliquée en production). `scripts/run-pgtap.sh` ne rejoue que les migrations postérieures à l'instantané : la migration était sautée et pgTAP échouait en CI. Renumérotée `20261204180000`, puis `20261204190000` quand la PR #538, qui passe en premier, a pris `20261204180000` à `20261204181400` : au-dessus de tout ce qui existe ou est en cours.
- **L3-B** (`supabase/migrations-differees/A_DATER_roles_lot3_b_fin_interim.sql`, retrait d'accès, sans horodatage) ne contient plus qu'une règle : annuler une commande n'est plus ouvert par `orders.pay` seul. Le test `roles_lot3_b_fin_interim.test.sql` l'applique dans sa propre transaction pour prouver son effet.
- **Côté application**, la règle est appliquée dès le déploiement du code : un caissier dont « Annuler » est borné doit saisir le code d'un responsable, même avant L3-B. L3-B ferme seulement le chemin direct par l'API.

### 2.2 Code faux : la fonction répond au lieu de lever une erreur

`demander_autorisation` rend `{"ok": false, "raison": "code_faux" | "employe_bloque" | "code_bloque" | "code_absent"}` au lieu de lever une erreur. Une erreur annulerait la transaction, donc aussi le compteur d'erreurs et la ligne `manager_code_failed` du journal : le blocage ne marcherait jamais. Les refus de droit (acte non autorisé, responsable invalide, commande d'un autre restaurant) lèvent toujours `42501`, `22023` ou `P0002`.

### 2.3 Blocage par employé : un compteur plutôt qu'une table d'essais

La conception prévoyait une table d'essais horodatés purgée à chaque appel. Réalisé avec `private.essais_code_employes` (une ligne par employé : erreurs, début de la fenêtre de 15 minutes, blocage jusqu'à). Même règle (5 erreurs en 15 minutes bloquent 15 minutes), sans purge à programmer. Le blocage par responsable (10 erreurs cumulées, 15 minutes, `manager_code_locked` au journal) est celui de la conception.

**Alerte (F.2)** : au blocage du code d'un responsable, `demander_autorisation` écrit aussi une notification personnelle (`public.notifications`, type `warning`, « Code de validation bloqué », avec le nom du responsable et de l'employé qui a fait la dernière tentative) pour le propriétaire et chaque gérant vivant du restaurant. Elle apparaît dans le centre de notifications de l'admin, comme les autres alertes écrites par la base. Pas de notification push : l'envoi push passe par le serveur applicatif (`push.service.ts`), qu'une fonction de la base ne peut pas appeler, et `demander_autorisation` ne dit volontairement pas à l'employé que le code vient d'être bloqué.

### 2.4 Comparaison en temps constant

Le code est haché par bcrypt (`extensions.crypt`, coût 10). La vérification compare les empreintes SHA-256 de `crypt(code, hash)` et du hash par une boucle XOR qui parcourt toujours les 32 octets (`private.egal_temps_constant`).

### 2.5 Noms des politiques DELETE

Les politiques `Money managers can delete own tenant orders` et `... order items` gardent leur nom historique (des tests et documents les citent) ; seul leur `USING` change, par `ALTER POLICY`.

### 2.6 Annuler et offrir : deux RPC INVOKER

`annuler_commande` et `offrir_commande` sont SECURITY INVOKER : tous les déclencheurs de `orders` s'appliquent. L'autorisation est consommée par `utiliser_autorisation` (DEFINER, vérifie que le demandeur est l'appelant) dans la même transaction, et le déclencheur `refuser_argent_sans_orders_pay` lit `private.autorisation_de_la_transaction` (liée à `txid_current()`). L'offert n'accepte que les colonnes de l'offert sur une commande `pending` : une autorisation de remise ne permet rien d'autre.

### 2.7 Caisse

- **Fond par défaut** : table `private.reglages_caisse` et fonction `regler_fond_caisse`, réservée à `cash.close` (le gérant, F.7), au lieu d'une colonne de `tenants` réglée par `settings.edit`. Raison : F.7 dit « seul le gérant change le fond », et une colonne de `tenants` aurait demandé un droit de lecture par colonne.
- **Fonctions ajoutées** : `apercu_caisse` (le gérant voit l'attendu, le compte et l'écart avant de clôturer, et les espèces arrivées après le comptage) et `sessions_caisse` (historique avec les noms). Toutes deux réservées à `cash.close`.
- **Le caissier** ne lit jamais `cash_sessions` (RLS) ; `ma_caisse` ne rend ni attendu ni écart. Un test Vitest vérifie aussi que le service n'en laisse passer aucun.
- **Limite connue de l'aveugle (décision par défaut, recommandation adoptée)** : le caissier (`orders.pay` entier) lit la table `payments` du restaurant, car il doit voir chaque paiement pour rendre la monnaie et encaisser le reste dû. Il peut donc additionner les espèces de la journée et recalculer l'attendu à la main. F.8 est tenu au sens « la base ne lui montre jamais l'attendu ni l'écart », pas au sens « il ne peut pas le déduire ». Fermer cette lecture casserait l'encaissement. Le propriétaire peut revenir sur ce choix. Décrit par `roles_lot3_corrections_audit.test.sql` (section B).
- **Comptage bloqué** à l'écran hors ligne et tant que la file hors ligne de l'appareil n'est pas vide.

### 2.8 Écrans

- La page s'appelle `/cash-register` (les routes de l'admin sont en anglais, comme `/my-sales`), libellé « Caisse ». Elle s'ouvre avec `cash.count`, `cash.close`, ou un acte à valider en entier.
- « Mon code de validation » est sur cette page (pas de page profil commune à tous les postes aujourd'hui).
- « Effacer le code de validation » : menu du membre dans Équipe, propriétaire seulement.
- Le dialogue du code (`ManagerCodeDialog`) est partagé par annuler, offrir, rembourser et le coupon de la caisse.
- Annulation groupée et suppression : réservées au niveau entier (une autorisation vaut pour UNE commande).
- Coupon à la caisse pour un poste borné : le code est demandé quand le coupon est appliqué. L'autorisation dure 2 minutes : si la vente part plus tard, la route répond qu'il faut redemander le code. Le bouton coupon est désactivé hors ligne pour un poste borné (F.3).
- **Écart : l'autorisation du coupon n'est pas consommée dans la transaction de création de la commande.** La route la consomme avec le client de l'employé (`utiliser_autorisation`), puis crée la commande avec la clé de service : deux transactions, la conception n'y pouvait rien sans réécrire la création de commande. Si la création échoue après la consommation, l'autorisation est perdue. Pour que la file hors ligne ne boucle pas, ce refus (et le coupon borné sans autorisation) répond **422** et non 403 : `classifyStatus` (`src/lib/offline/outbox-replay.ts`) classe un 403 en « réessayer » (session expirée pendant une coupure) mais un 422 en échec définitif. La vente est rendue au caissier avec le message « Validation du responsable expirée ou déjà utilisée. Cette vente n'est pas partie : refaites-la avec un nouveau code. » Code dans `src/app/api/orders/pos/pos-money-gates.ts`.
- Le serveur voit le paiement à la caisse et dans la fiche commande seulement si au moins un moyen mobile money est activé pour le restaurant ; il ne voit que ces moyens.
- Les droits `cash.close` et `cash.count` ne sont plus « à venir » : la liste `COMING_SOON_PERMISSIONS` et son libellé sont supprimés ; un test vérifie maintenant que **chaque** droit du catalogue est lu quelque part.
- Le journal d'audit affiche « Validé par <nom> » et les libellés des onze nouvelles actions.

### 2.9 Fermeture de table

`close_table_session_if_settled` accepte le niveau borné d'`orders.pay`. Sans cela, l'encaissement mobile money d'un serveur échouait : `record_tender` ferme la table dans la même transaction.

### 2.10 Journée de service (F.10)

Inchangée. Seul le commentaire de `private.journees_caisse` dit qu'elle ne suit pas la session de caisse.

---

### 2.11 Corrections après les trois audits de la PR #540

- **Journal non falsifiable** : un déclencheur `trg_audit_log_actions_lot3_reservees` (fonction `refuser_journal_lot3_hors_fonction`, SECURITY INVOKER) refuse en `42501` toute ligne de `audit_log` portant une des onze actions du lot 3 quand elle vient d'une session `authenticated` ou `anon`. Les fonctions SECURITY DEFINER du lot 3 écrivent en tant que propriétaire et passent. Elle refuse aussi, quelle que soit l'action, toute ligne dont les métadonnées portent `approbateur_nom` ou `approbateur_id` (sinon une ligne `update` ou `order_cancelled` suffisait à fabriquer un « Validé par »), et le journal n'affiche « Validé par » que pour `manager_override_used` et `manager_override_granted`. La garde ne dépend pas de la politique d'insertion directe : elle reste juste avec ou sans la PR #538 qui la retire.
- **Remboursement rejoué** : `record_refund` juge l'idempotence (`p_client_request_id`) avant de consommer l'autorisation. Pour le niveau borné, seul son propre remboursement de cette commande est rendu.
- **Encaissement par la clé de service** : `record_tender` refuse un auteur absent ou sans droit d'encaisser (en plus de l'auteur borné hors mobile money). La route de caisse nomme toujours l'auteur.
- **`record_refund` et `close_table_session_if_settled`** : `search_path` vide, noms qualifiés.
- **Commentaires de sécurité** (B138, B144, B68, liste blanche de colonnes, règles 1 et 2 de l'annulation, verrou de table) remis dans les corps réécrits.

## 3. Non fait, et pourquoi

- **Instantané `supabase/schema.sql` et types générés** : non régénérés dans cette PR. L'instantané représente la production ; la migration n'y est pas appliquée. Ils se régénèrent après application en production, dans une PR dédiée, comme la PR #533 l'a fait pour la PR #531. Le banc pgTAP applique la migration après l'instantané : elle est testée.
- **Remise manuelle** : non construite (F.6, option A).
- **Paiement confirmé par Ligdicash** : hors périmètre (F.4).

---

## 4. Contrôle E.0 en production (lecture seule, 2026-12-04)

Connexion en transaction `READ ONLY`, aucune écriture.

| Contrôle                                                                                                                                                 | Résultat                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| L2-A et L2-B appliquées (`private.journees_caisse`, `private.tenants_caisse`)                                                                            | oui                                          |
| PR #531 appliquée (`record_tender`, `recalculer_reglement`, `cancel_comp`, `record_refund` à 6 arguments)                                                | oui                                          |
| `pgcrypto` dans le schéma `extensions`                                                                                                                   | oui                                          |
| Paiements avec un moyen hors des six connus                                                                                                              | 0                                            |
| Commandes non soldées                                                                                                                                    | 103, dans 4 restaurants (98 dans l'un d'eux) |
| Objets du lot 3 déjà présents ; numéro `20261204190000` libre (le premier numéro, `20261204150000`, était inférieur à `20261204160000` appliquée depuis) | aucun                                        |
| Membres actifs                                                                                                                                           | 8                                            |
| F.11 point 2 : « Rembourser » en entier sans les quatre droits (élargissement)                                                                           | 0                                            |
| F.11 point 1 : annulent aujourd'hui par `orders.pay` sans « Annuler » entier (perdent cela en L3-B)                                                      | 0                                            |
| Serveurs (`orders.pay` borné) qui pourront encaisser le mobile money                                                                                     | 1                                            |
| Suppression ou offert élargis par L3-A                                                                                                                   | 0 et 0                                       |
| Annulation élargie par L3-A (`orders.cancel` entier sans `orders.pay` entier), recompté le 2026-12-04                                                    | 0 (8 membres actifs)                         |
| Membres qui auront besoin du code d'un responsable (un acte borné)                                                                                       | 1                                            |
| Membres qui peuvent définir un code (un acte en entier)                                                                                                  | 6                                            |
| Membres qui ont accès à la caisse (`cash.count` ou `cash.close`)                                                                                         | 6                                            |

Rappel : les restaurants de production sont des restaurants de test (mémoire du projet). Les chiffres valent pour aujourd'hui ; les recompter juste avant L3-B.

---

## 5. Vérification visuelle (banc local, build de production)

- Banc : Supabase local isolé (ports 583xx), `supabase/schema.sql` puis la migration L3-A, un restaurant de test « Le Jardin » (propriétaire, gérant, caissière, serveur), une caisse ouverte avec un encaissement en espèces, une caisse clôturée la veille. Build de production local (`pnpm build`, `next start` sur le port 3290, arrêté par son port après les captures).
- Captures : `docs/roles-personnel/captures-lot3/`, nommées `<écran>-<poste>-<largeur>-<thème>.png`. Trois écrans : la page Caisse vue par la caissière (comptage à l'aveugle), la page Caisse vue par le gérant (attendu, écart, clôture, fond, code), le dialogue du code ouvert par la caissière qui annule une commande. Largeurs 375, 768, 1024, 1280 et 1440 px, clair et sombre : 30 captures.
- Mesures prises sur chaque capture : aucun débordement horizontal du document ni de `main#main-content` (0 px sur les 30).
- Défauts vus et corrigés pendant la vérification : heure affichée au format anglais (« 01:35 PM ») au lieu de la langue de l'application ; les trois cases Attendu / Compté / Écart trop serrées à 1024 px (empilées de 1024 à 1279 px).
- Refaites le 2026-12-04 après les audits (textes changés : description « Ma caisse » du gérant, bouton « Fermer » du dialogue du code) : `caisse-gerant-*` et `code-caissier-*` à 375 et 1280 px, clair et sombre (8 captures), sur un banc neuf (Supabase local ports 596xx, build de production sur 3290, arrêtés après). 0 px de débordement horizontal mesuré sur chacune. Les autres largeurs gardent les captures d'avant, dont le texte ne change que par ces deux libellés.
- Limite : la caissière ne voit jamais l'attendu, ce que montrent les captures `caisse-caissier-*` (seuls le fond de départ et le champ de comptage).
