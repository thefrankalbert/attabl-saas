# Lot 2 des roles : deroule de mise en production

Date : 2026-11-29. Etat : rien n'est applique en production. Ce document est la consigne d'application du lot 2 (rapports separes, fermeture des lectures d'argent). Il complete la section E de `conception-lot2.md` et la remplace la ou les deux different.

## 1. L'ordre BLOQUANT, a lire avant tout

**La migration L2-A (`20261128130000_lot2_a_lectures_argent_additif.sql`) s'applique en production AVANT la fusion du code. Jamais dans l'autre ordre.**

Sur ce depot, fusionner sur `main` met en production en trois minutes environ. Le code du lot 2 ne fonctionne pas sans L2-A :

| Ce qui casse si le code est servi avant L2-A   | Pourquoi                                                                                                                                         |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Tout enregistrement des reglages du restaurant | `tenant.service.ts` ecrit `tenants.timezone` et `service_day_start_hour`, colonnes creees par L2-A                                               |
| La fin d'inscription d'un nouveau restaurant   | `onboarding.save-step.ts` et `onboarding.complete.ts` ecrivent `tenants.timezone`                                                                |
| L'ecran cuisine (ecran vide)                   | il lit les vues `kitchen_orders` et `kitchen_order_items`, creees par L2-A                                                                       |
| Le push "nouvelle commande" (aucun envoi)      | son etiquette porte `orders.kitchen_id`, colonne creee par L2-A. Une ligne `Order push skipped: no kitchen id` est ecrite a chaque commande      |
| La journee de service des ecrans               | `get_restaurant_day_start` est creee par L2-A. Sans elle, les ecrans retombent sur minuit du restaurant (degrade, pas casse)                     |
| La reprise des cles de rappel                  | `reprendre_cles_rappels` est creee par L2-A. Sans elle, une erreur est journalisee a chaque passage de la tache (les rappels partent quand meme) |

Un effet visible de L2-A sur l'ancien code, voulu : les barres par jour des rapports (chiffre par jour, carte des heures, comparaison de periodes) passent a la journee de service des L2-A, avant les totaux, qui suivent a la mise en ligne du code.

Dans l'autre sens, l'ordre est sans danger : l'ancien code tourne sur la base apres L2-A. C'est prouve par la repetition du banc (`preuves-lot2-corrections.md`, section 2 : 16 tests de parcours sur 16, gestes de cuisine, suivi du convive, rappels sans alerte perdue ni en double).

A ecrire en tete de la PR, mot pour mot : "NE PAS FUSIONNER avant que la migration 20261128130000 (L2-A) soit appliquee et verifiee en production."

## 2. Les etapes, dans cet ordre

| Etape | Nature                   | Contenu                                                                                                                                                                          | Quand                                                                                                                   |
| ----- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| 0     | controles, lecture seule | section E.0 de la conception (publication du temps reel et identite de replique de `orders`, reprises a venir, fuseaux, cles des options)                                        | avant tout                                                                                                              |
| 1     | L2-A                     | `20261128130000_lot2_a_lectures_argent_additif.sql`                                                                                                                              | HORS SERVICE (elle reecrit `orders` sous verrou exclusif), sauvegarde prise                                             |
| 2     | verification de L2-A     | requetes de la section 3                                                                                                                                                         | juste apres                                                                                                             |
| 2 bis | fuseaux, premiere passe  | `scripts/verifier-fuseaux-restaurants.ts --write`, lance depuis la branche du lot 2 (le script n'est pas encore sur `main`)                                                      | juste apres l'etape 2, AVANT le code                                                                                    |
| 3     | code                     | fusion de la PR du lot 2                                                                                                                                                         | apres l'etape 2. Servi : `/api/version` egal au commit, workflow `promote-prod` vert (attendre environ trois minutes)   |
| 4     | fuseaux, controle        | `scripts/verifier-fuseaux-restaurants.ts` en lecture seule : `fuseaux: OK` attendu ; `--write` s'il reste un ecart                                                               | juste apres l'etape 3                                                                                                   |
| 5     | observation              | critere E.4 de la conception : 72 heures au moins, zero lecture d'ancien ecran cuisine dans les journaux de l'API                                                                | aucune ecriture                                                                                                         |
| 6     | L2-B                     | appliquer `supabase/migrations/20261203120000_lot2_b_fermeture_lectures_argent.sql` (deja datee et rejouee par la suite pgTAP ; sa PR ne se fusionne qu'apres cette application) | hors service, plus de 6 heures apres la fermeture du dernier restaurant, critere E.4 tenu, accord ecrit du proprietaire |
| 7     | instantane               | `supabase/schema.sql`, types, annexe `realtime.messages`                                                                                                                         | apres L2-B                                                                                                              |

Etape 6 faite le : 2026-12-03 vers 21 h 30 UTC (sauvegarde ~/attabl-backup-20261203-210004-*, verifications de la section 5 conformes).

Il n'y a PAS d'etape de nettoyage du code apres L2-B : la traduction d'un `orders.id` recu par les actions de cuisine est permanente (voir `ecarts-lot2-corrections.md`, M1).

Commande des etapes 1 et 6 : `scripts/appliquer-migrations-ciblees.sh --confirmer <fichier>`. Jamais `supabase db push`, jamais `pnpm db:migrate:prod`. La sauvegarde se prend avant, en lancant à la main le workflow GitHub `sauvegarde` (`.github/workflows/sauvegarde.yml`) et en attendant qu'il soit vert. L'ancienne consigne (`scripts/db-migrate.sh --target production --confirm`) ne sauvegarde plus rien : ce script refuse désormais la production.

## 3. Verifier L2-A (etape 2)

Le suivi `supabase_migrations.schema_migrations` seul n'est pas fiable sur ce projet : verifier par l'existence des objets.

```sql
-- colonnes
SELECT count(*) FROM information_schema.columns
 WHERE table_schema = 'public'
   AND (table_name, column_name) IN (('tenants', 'timezone'), ('tenants', 'service_day_start_hour'),
                                     ('orders', 'kitchen_id'), ('orders', 'caisse_at'),
                                     ('order_items', 'order_kitchen_id'));                    -- 5
-- vues de cuisine, dont l'adresse de livraison du ticket
SELECT count(*) FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'kitchen_orders' AND column_name = 'delivery_address'; -- 1
-- fonctions
SELECT to_regprocedure('public.get_restaurant_day_start(uuid)') IS NOT NULL,
       to_regprocedure('public.get_service_day_start(uuid)') IS NOT NULL,
       to_regprocedure('public.get_my_sales(uuid, timestamptz, timestamptz)') IS NOT NULL,
       to_regprocedure('public.reprendre_cles_rappels(timestamptz)') IS NOT NULL,
       to_regprocedure('private.jour_de_service(text, integer, timestamptz)') IS NOT NULL;   -- t t t t t
-- declencheurs
SELECT count(*) FROM pg_trigger
 WHERE tgname IN ('trg_orders_marque_caisse', 'trg_tenants_fuseau_valide',
                  'trg_tenants_journee_de_service', 'trg_diffuser_commande_cuisine',
                  'trg_diffuser_ligne_cuisine');                                             -- 5
-- L2-A ne reprend AUCUNE cle de rappel : l'ancien code doit encore retrouver les siennes
SELECT count(*) FROM public.reminders r JOIN public.orders o
    ON o.tenant_id = r.tenant_id AND left(r.subject_key, 36) = o.kitchen_id::text
 WHERE r.rule IN ('order_ready_not_served', 'order_not_started');                            -- 0
-- les mouvements de stock de commande portent tous kitchen_id
SELECT count(*) FROM public.stock_movements sm JOIN public.orders o ON o.id = sm.reference_id
 WHERE sm.movement_type IN ('order_destock', 'order_restock');                               -- 0
```

## 3 bis. Pourquoi les fuseaux des l'etape 2 bis

L2-A cree `tenants.timezone` avec un seul defaut, `Africa/Douala`, pour tous les restaurants. Tant que la reprise n'est pas faite, un restaurant d'un autre pays porte un fuseau faux en base, alors que les ecrans calculent le fuseau a partir du pays. Trois effets pendant cet intervalle, tous evites si le script passe juste apres L2-A :

- les series par jour des rapports (chiffre par jour, carte des heures, comparaison) lisent `tenants.timezone` des L2-A : leurs barres seraient decalees pour ces restaurants ;
- la journee de service rendue par la base (`get_restaurant_day_start`, borne de caisse) serait decalee d'autant des la mise en ligne du code ;
- un membre qui a "Reglages du restaurant" sans "Rapports d'argent" serait refuse a CHAQUE enregistrement des reglages qui envoie le pays, meme sans rien changer, avec un message qui parle de la journee de service : le fuseau deduit du pays differe de celui de la base, la garde y voit un changement.

Le script ecrit avec la cle de service : la garde `trg_tenants_journee_de_service` ne le concerne pas. Variable `CONFIRM_TIMEZONE_BACKFILL=yes`. Il est rejoue en lecture seule a l'etape 4, apres le code, qui ecrit ensuite le fuseau avec le pays.

## 4. Verifier le code (etape 3) et les fuseaux (etape 4)

- `curl https://attabl.com/api/version?cb=$(date +%s)` rend le commit fusionne. Ne pas verifier dans la minute qui suit la fusion (le build tourne).
- Un passage de la tache des rappels : `/api/cron/reminders` repond 200, et aucune ligne `Reminders: key migration failed` dans les journaux. Apres ce passage, la requete "cles de rappel" de la section 3 ne rend plus 0 s'il y avait des rappels ouverts : les cles ecrites par l'ancien code ont ete reprises.
- Un enregistrement des reglages par le proprietaire : il passe.
- `scripts/verifier-fuseaux-restaurants.ts` : `fuseaux: OK`, sinon le relancer avec `--write` (variable `CONFIRM_TIMEZONE_BACKFILL=yes`). Zero ecart exige avant L2-B.

## 5. Appliquer L2-B (etape 6)

Conditions : section E.4 de la conception, toutes requises. L2-B refuse de s'appliquer si L2-A manque.

Apres L2-B, verifier :

```sql
-- une seule politique de lecture par table d'argent
SELECT tablename, count(*) FROM pg_policies
 WHERE schemaname = 'public' AND cmd IN ('SELECT', 'ALL')
   AND tablename IN ('orders', 'order_items', 'payments', 'order_notes', 'coupon_redemptions', 'house_accounts')
 GROUP BY 1;                                                                                 -- 1 partout
-- garde du serveur d'une commande
SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_orders_serveur_garde';                   -- 1
-- plus aucune cle de rappel sur orders.id
SELECT count(*) FROM public.reminders r JOIN public.orders o
    ON o.tenant_id = r.tenant_id AND left(r.subject_key, 36) = o.id::text
 WHERE r.rule IN ('order_ready_not_served', 'order_not_started');                            -- 0
```

Surveillance d'un service apres L2-B : un ecran cuisine reste vide alors que des commandes arrivent = recharger la page ; si cela ne suffit pas, retour arriere de L2-B sans attendre.

## 6. Retour arriere

- L2-B : `supabase/retour-arriere/20261203120000_retour_lot2_b.sql`. Non reversibles : le nettoyage des notifications (montant retire du corps) et le retrait des rappels en double.
- Code : il fonctionne avec ou sans L2-B. Revenir a l'ancien code APRES L2-B coupe l'ecran cuisine des postes de cuisine : retour de L2-B d'abord.
- L2-A : `supabase/retour-arriere/20261128130000_retour_lot2_a.sql`, seulement apres le retour du code (le nouveau code lit les vues et `kitchen_id`).

## 7. A dire au proprietaire avant de commencer

Effets voulus, a ne pas decouvrir en service :

1. La notification "nouvelle commande" ne porte plus le montant, y compris pour lui.
2. Le serveur n'a plus la liste des commandes en direct sur son accueil.
3. Un caissier ne peut plus ouvrir ni rembourser une commande soldee de la veille : il faut le gerant. Il ne lit plus non plus les commandes QR soldees d'avant sa journee.
4. Le convive ne peut plus telecharger son recu en ligne 24 heures apres la commande (apres L2-B).
5. "Aujourd'hui" veut dire la journee de service du restaurant sur tous les ecrans (06:00 par defaut, reglable). Changer cette heure, ou le pays du restaurant, demande "Reglages du restaurant" ET "Rapports d'argent".
6. Sans "Ses propres ventes", un membre ne lit plus l'historique de ses commandes ni de ses encaissements : seulement son travail en cours.
7. Le serveur d'une commande ne se change plus depuis l'application. Seule la prise en charge ecrit `server_id` (une commande libre et ouverte, pour soi). Aucun ecran ne permet de reaffecter une commande ni d'en retirer un serveur : ce n'etait pas possible avant non plus, mais desormais un serveur ne peut plus le faire non plus par l'API. Un serveur qui prend une commande par erreur ne peut donc etre defait par personne depuis l'application. En base, seul un membre qui a "Rapports d'argent" (ou le support) peut reaffecter.
8. Le chef voit la valeur des pertes (un cout matiere, qu'il lit deja dans l'inventaire). Il ne voit toujours aucun montant de vente. Limite connue : avec le pourcentage de cout matiere et le cout de sa recette, il peut recalculer le chiffre net d'un plat sur une journee entiere.
9. Rapports de la carte, limite a ACCEPTER par ecrit : la journee en cours compte comme une journee entiere. En rappelant son rapport a intervalles, le chef voit les quantites monter commande apres commande, et peut donc encore isoler le chiffre d'une commande de la journee en cours. Fermer cela demande d'exclure la journee en cours de ses rapports.
10. Prise en charge, ACCEPTE par le proprietaire le 2026-11-29 ("Oui, j'accepte") : un serveur peut se mettre serveur de TOUTES les commandes libres et encore ouvertes en une seule requete directe a l'API. Toute commande QR passe par cet etat avant d'etre encaissee. Avec "Ses propres ventes", il en garde ensuite la lecture (lignes et paiements) et gonfle ses ventes et la performance par serveur. Il ne remonte pas dans le passe et ne prend pas la commande d'un collegue. Decision : accepte tel quel, geste normal de service, abus visible dans les rapports par serveur. Aucun changement de code.
