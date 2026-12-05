# Base de test pour les previews Vercel

## Pourquoi ce document existe

Chaque pull request génère une « preview » Vercel : une copie du site pour la tester avant de fusionner. Aujourd'hui, certaines variables de la preview (l'adresse Supabase, la clé Stripe, le secret des QR) peuvent encore pointer vers la **production**. Une preview qui parle à la vraie base peut lire ou écrire de vraies données.

La décision : les previews utilisent leur **propre projet Supabase de test**, avec des données factices, leur propre Stripe en mode test, leur propre Redis Upstash. Rien de ce qui est testé sur une preview ne touche la production.

Ce document donne les étapes dans l'ordre, puis le tableau des 30 variables, puis les commandes à lancer. **Vous seul** créez le projet et saisissez les clés : aucune clé ne doit être copiée dans une conversation, un e-mail ou un fichier du dépôt.

## Ce qui est déjà prêt dans le dépôt

| Fichier                                                                  | Rôle                                                                                       |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| `.env.staging.example`                                                   | Modèle du fichier local `.env.staging` (noms seulement, valeurs vides).                    |
| `scripts/staging/charger-base-staging.sh`                                | Charge le schéma et les migrations sur la base de test vide, crée les espaces de fichiers. |
| `scripts/staging/seed-staging.sh`                                        | Crée deux restaurants factices et leurs deux propriétaires.                                |
| `scripts/__tests__/charger-base-staging.test.sh`, `seed-staging.test.sh` | Prouvent que les deux scripts refusent la production.                                      |

`.env.staging` est ignoré par git (vérifié avec `git check-ignore -v .env.staging`). Il ne sera jamais commité.

## Les garde-fous, à connaître

- Les deux scripts **refusent de tourner** si l'adresse contient la référence du projet de production (`nqufpobuozrzwpeijkxt`), ou si elle est identique à une adresse de `.env.local`. Le refus a lieu **avant toute connexion**.
- Le script de chargement refuse une base **non vide** (sauf `--reprendre`). Avec `--reprendre`, comme pour le seed, un **contrôle après connexion** refuse toute base qui contient un restaurant dont le slug ne commence pas par `staging-` : la production en a, la base de test non. Conséquence : un restaurant créé à la main sur une preview doit avoir un slug `staging-...` ou être supprimé avant de relancer le seed ou `--reprendre`.
- Le garde repère aussi les écritures détournées de l'adresse (majuscules, `%XX`, adresse sans nom de serveur, `service=`, `host=`) et ignore les variables d'environnement `PGHOST`, `PGSERVICE` et leurs semblables. Le mot de passe de la base ne figure jamais dans une ligne de commande.
- Aucun des deux n'affiche jamais l'adresse de connexion, le mot de passe de la base ni la clé de service. Seul le nom du serveur s'affiche, et il est masqué si le doute existe.
- Chaque script a un mode `--montrer` qui n'écrit rien.

## Les étapes, dans l'ordre

### 1. Créer le projet Supabase de test

Dans le tableau de bord Supabase, **dans la même organisation que la production** : New project, nom `attabl-staging`, même région que la production. Choisir un mot de passe de base long, et le garder pour l'étape 3 (un gestionnaire de mots de passe convient).

### 2. Récupérer les clés du projet de test

Dans le projet de test (et surtout pas dans celui de production) :

- Project Settings > API : l'adresse du projet (`https://<ref>.supabase.co`), la clé `anon` (ou « publishable »), la clé `service_role`.
- Bouton Connect > Session pooler : la chaîne de connexion, port 5432.

### 3. Remplir `.env.staging`

```bash
cp .env.staging.example .env.staging
```

Ouvrir `.env.staging` dans l'éditeur et remplir les quatre valeurs : `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` et `STAGING_DATABASE_URL`. Ne pas ajouter de ligne `DATABASE_URL` : les scripts n'en ont pas besoin. (Si elle existe quand même, `pnpm db:migrate:staging` applique le même garde-fou et refuse la production.)

### 4. Autoriser les adresses de preview dans Supabase Auth

Dans le projet de test : Authentication > URL Configuration. Ajouter dans « Redirect URLs » : `https://*.vercel.app/**`. Sans cela, la connexion, la réinitialisation du mot de passe et la connexion Google renvoient une erreur sur les previews.

### 5. Charger le schéma et les migrations

Toujours commencer par voir ce qui sera fait (n'écrit rien) :

```bash
bash scripts/staging/charger-base-staging.sh --montrer
bash scripts/staging/charger-base-staging.sh --confirmer
```

Résultat attendu, dernière ligne : `staging: CHARGE - schema + N migration(s) ...`. Le script charge `supabase/schema.sql`, applique chaque migration plus récente que le marqueur `SCHEMA_SNAPSHOT_MIGRATION` (chacune dans sa transaction), les enregistre dans l'historique, puis crée les cinq espaces de fichiers (`logos`, `menu-items`, `qr-designs`, `images`, `tenant-sounds`).

Si une ligne `staging: REFUSE` apparaît, lire la raison : elle dit quoi corriger.
Si une migration échoue (`staging: ECHEC`), la corriger puis relancer avec `--reprendre`, qui saute le schéma et les migrations déjà enregistrées.
Si le chargement du schéma échoue en cours de route, la base est partiellement chargée. La vider : dans Supabase, SQL Editor du **projet de test**, lancer `drop schema public cascade; drop schema private cascade; create schema public;`, puis relancer l'étape. (Attention : uniquement dans le projet de test.)

### 6. Créer les données factices

```bash
bash scripts/staging/seed-staging.sh --montrer
bash scripts/staging/seed-staging.sh --confirmer
```

Deux restaurants : `staging-bistro` (« Chez Awa (test) », 3 catégories, 9 plats, 8 tables) et `staging-grill` (« Le Grill du Fleuve (test) », 2 plats, 4 tables). Deux, pour pouvoir vérifier qu'un propriétaire ne voit jamais les données de l'autre.

Les deux propriétaires sont `proprietaire.bistro@example.com` et `proprietaire.grill@example.com`. **Leur mot de passe n'est écrit nulle part dans le dépôt.** Le script en génère un au hasard pour chaque compte créé et l'affiche **une seule fois** dans le terminal : le noter tout de suite. Si un compte existe déjà, son mot de passe n'est pas modifié ; utiliser « Mot de passe oublié » sur la page de connexion de la preview (qui ne partira par e-mail que si Resend est configuré, voir le tableau) ou, dans Supabase, Authentication > Users > Send password recovery.

Le script est rejouable : relancé, il ne crée rien en double.

### 7. Poser les variables Vercel pour Preview

Voir le tableau puis la liste de commandes plus bas. Commencer par le contrôle de l'existant :

```bash
vercel env ls preview
```

Cette commande n'affiche que les **noms** et l'ancienneté, jamais les valeurs. Elle ne permet donc pas de voir si une variable pointe vers la production. Règle simple : **toute variable Preview qui existe déjà et qui touche à Supabase, Stripe, Upstash, au domaine ou aux secrets est remplacée**, jamais conservée. Constat au 2026-12-05 : seize variables existent déjà en Preview (dont `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_APP_DOMAIN`, `QR_TABLE_SIGNING_SECRET`), vieilles de 2 à 303 jours : à traiter comme pointant vers la production tant qu'elles n'ont pas été remplacées.

Deux façons de remplacer :

```bash
# a) retirer puis ajouter
vercel env rm NEXT_PUBLIC_SUPABASE_URL preview --yes
vercel env add NEXT_PUBLIC_SUPABASE_URL preview

# b) ou écraser en une commande
vercel env add NEXT_PUBLIC_SUPABASE_URL preview --force
```

À la question « Add to which Git branch ? », appuyer sur Entrée (toutes les branches de preview). Le CLI demande la valeur : la coller dans le terminal, elle ne s'affiche pas dans l'historique.

### 8. Redéployer une preview

Les variables `NEXT_PUBLIC_*` sont figées **à la construction** : changer leur valeur n'a d'effet qu'après un nouveau déploiement. Pousser un commit sur une branche, ou dans Vercel : Deployments > une preview > Redeploy (en décochant « Use existing Build Cache »).

### 9. Vérifier

- Ouvrir la preview. Sur une preview, les restaurants ne sont pas sur un sous-domaine : ouvrir `https://<adresse-preview>.vercel.app/sites/staging-bistro/` (la carte) et `https://<adresse-preview>.vercel.app/sites/staging-bistro/admin` (le tableau de bord), puis se connecter avec le propriétaire de l'étape 6.
- Dans Supabase, projet de **test** : Authentication > Users doit montrer la connexion que vous venez de faire. Dans le projet de **production**, rien ne doit avoir changé.
- Importer une photo de plat : elle doit apparaître (preuve que les espaces de fichiers existent).
- Se connecter avec `proprietaire.grill@example.com` : il ne doit voir ni le bistro, ni ses plats.

## Les 30 variables Preview

Les 30 noms sont ceux de Production (relevés avec `vercel env ls production`, noms seulement). Les valeurs de Preview sont **toutes différentes** de celles de Production. « Secret » = ne jamais la montrer, ni la mettre dans le dépôt.

La colonne « Si elle manque » est lue dans le code. Important : une preview est construite en mode production (`NODE_ENV=production`), donc **les trois clés Supabase et les trois clés Stripe sont indispensables** : sans elles, le site refuse de démarrer (`src/lib/env.ts`).

| #   | Variable                                    | Secret                        | D'où vient la valeur pour Preview                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Si elle manque                                                                     |
| --- | ------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| 1   | `NEXT_PUBLIC_SUPABASE_URL`                  | non                           | Projet Supabase **de test** : Settings > API, adresse du projet.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Le site ne démarre pas.                                                            |
| 2   | `NEXT_PUBLIC_SUPABASE_ANON_KEY`             | non (publique)                | Projet de test : clé `anon` (ou « publishable »).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Le site ne démarre pas.                                                            |
| 3   | `SUPABASE_SERVICE_ROLE_KEY`                 | **oui**                       | Projet de test : clé `service_role`. Jamais celle de la production.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Le site ne démarre pas.                                                            |
| 4   | `NEXT_PUBLIC_APP_URL`                       | non                           | Adresse **fixe** de la preview (une seule valeur pour toutes les branches de preview : les redirections et le webhook Stripe pointeront donc vers cette adresse unique), par exemple l'adresse de branche `https://attabl-saas-git-<branche>-<equipe>.vercel.app` (Vercel > Deployments > Domains). Jamais `https://attabl.com`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Les redirections (Stripe, e-mails) retombent sur `localhost:3000` : elles cassent. |
| 5   | `NEXT_PUBLIC_APP_DOMAIN`                    | non                           | Le nom d'hôte seul de la valeur précédente, sans `https://`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Les liens de restaurant retombent sur `attabl.com` : ils sortent de la preview.    |
| 6   | `STRIPE_SECRET_KEY`                         | **oui**                       | Stripe en **mode test** : `sk_test_...` (Developers > API keys, bascule « Test mode » active).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Le site ne démarre pas.                                                            |
| 7   | `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`        | non                           | Stripe test : `pk_test_...`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Le site ne démarre pas.                                                            |
| 8   | `STRIPE_WEBHOOK_SECRET`                     | **oui**                       | Stripe test : créer un **endpoint de webhook distinct** pour les previews (Developers > Webhooks > Add endpoint), adresse `https://<adresse-fixe-de-la-preview>/api/webhooks/stripe`, avec les événements de l'application : `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.trial_will_end`, `invoice.paid`, `invoice.payment_failed`, `invoice.payment_action_required`, `invoice.finalized`, `invoice.finalization_failed`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`. Copier le secret `whsec_...` de CET endpoint. Si la protection de déploiement de Vercel est active sur les previews, elle bloque Stripe : prévoir un contournement ou accepter que l'état des abonnements ne se mette pas à jour sur les previews. | Le site ne démarre pas.                                                            |
| 9   | `NEXT_PUBLIC_STRIPE_PRICE_STARTER_MONTHLY`  | non                           | Identifiant `price_...` du forfait Starter mensuel, dans Stripe **test**. La production étant déjà en mode test, ce sont les mêmes identifiants : les relire dans Stripe test (Product catalog), pas dans la production quand elle passera en réel.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Le paiement de ce forfait échoue.                                                  |
| 10  | `NEXT_PUBLIC_STRIPE_PRICE_STARTER_YEARLY`   | non                           | Idem, Starter annuel.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Idem.                                                                              |
| 11  | `NEXT_PUBLIC_STRIPE_PRICE_PRO_MONTHLY`      | non                           | Idem, Pro mensuel.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Idem.                                                                              |
| 12  | `NEXT_PUBLIC_STRIPE_PRICE_PRO_YEARLY`       | non                           | Idem, Pro annuel.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Idem.                                                                              |
| 13  | `NEXT_PUBLIC_STRIPE_PRICE_BUSINESS_MONTHLY` | non                           | Idem, Business mensuel.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Idem.                                                                              |
| 14  | `NEXT_PUBLIC_STRIPE_PRICE_BUSINESS_YEARLY`  | non                           | Idem, Business annuel.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Idem.                                                                              |
| 15  | `UPSTASH_REDIS_REST_URL`                    | non                           | Une base Upstash **séparée** (gratuite) créée pour les previews : Upstash > Create database, onglet REST API.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Le plafonnement des requêtes est désactivé (le code l'avertit au démarrage).       |
| 16  | `UPSTASH_REDIS_REST_TOKEN`                  | **oui**                       | Même base Upstash : le jeton REST.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Idem.                                                                              |
| 17  | `RESEND_API_KEY`                            | **oui**                       | **Recommandé : ne pas la poser en Preview.** Sans clé, aucun e-mail ne part (`src/services/email.service.ts` : « sans clé, rien ne part »), donc aucun risque d'écrire à de vraies personnes depuis un test.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Aucun e-mail envoyé, y compris la réinitialisation de mot de passe.                |
| 18  | `RESEND_FROM_EMAIL`                         | non                           | Inutile sans la clé précédente. Si vous posez une clé : une adresse d'un domaine vérifié chez Resend.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Valeur par défaut `noreply@attabl.com`, sans effet sans clé.                       |
| 19  | `RESEND_WEBHOOK_SECRET`                     | **oui**                       | Facultatif en Preview. Seulement si vous branchez un webhook Resend sur la preview.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | La route répond 503 (sans conséquence : aucun suivi de délivrabilité).             |
| 20  | `EMAIL_UNSUBSCRIBE_SECRET`                  | **oui**                       | Généré : `openssl rand -hex 32` (au moins 32 caractères). Différent de la production.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Aucune relance commerciale ne part (déjà le cas sans clé Resend).                  |
| 21  | `NEXT_PUBLIC_VAPID_PUBLIC_KEY`              | non                           | Paire de clés générée pour Preview : `npx web-push generate-vapid-keys` (la ligne « Public Key »). À lancer par vous.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Les notifications push sont désactivées.                                           |
| 22  | `VAPID_PRIVATE_KEY`                         | **oui**                       | Même commande, ligne « Private Key ». Les deux clés doivent venir de la **même** paire, sans caractère `=`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Les notifications push sont désactivées.                                           |
| 23  | `CRON_SECRET`                               | **oui**                       | Généré : `openssl rand -hex 32`. Vercel n'exécute les tâches planifiées que sur la production : sur une preview, ce secret ne sert qu'à protéger les routes `/api/cron/*` appelées à la main.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Les routes cron refusent les appels.                                               |
| 24  | `QR_TABLE_SIGNING_SECRET`                   | **oui**                       | Généré : `openssl rand -hex 32` (au moins 32 caractères). **Distinct de la production**, pour qu'un QR imprimé en production ne soit pas valide sur une preview.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Pas de commande sur place par QR.                                                  |
| 25  | `TURNSTILE_SECRET_KEY`                      | **oui**                       | Les clés Turnstile sont liées à un domaine : celles de la production ne marchent pas sur `*.vercel.app`. Utiliser les clés de test publiées par Cloudflare (réponse toujours « réussi ») : `1x0000000000000000000000000000000AA`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Le contrôle anti-robot est désactivé (le code le journalise).                      |
| 26  | `NEXT_PUBLIC_TURNSTILE_SITE_KEY`            | non                           | Clé de test Cloudflare associée : `1x00000000000000000000AA`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Idem.                                                                              |
| 27  | `SENTRY_DSN`                                | non (mais ne pas la diffuser) | Facultatif. Un projet Sentry séparé pour les previews, sinon laisser absent : les erreurs de test ne polluent pas la production.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Aucune erreur serveur remontée.                                                    |
| 28  | `NEXT_PUBLIC_SENTRY_DSN`                    | non                           | Idem, côté navigateur.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Aucune erreur navigateur remontée.                                                 |
| 29  | `SENTRY_AUTH_TOKEN`                         | **oui**                       | **Ne pas la poser en Preview.** Elle sert à envoyer les cartes de débogage à chaque construction.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Les cartes de débogage ne sont pas envoyées (`next.config.mjs`). Sans conséquence. |
| 30  | `ANTHROPIC_API_KEY`                         | **oui**                       | Facultatif. Une clé dédiée aux tests, avec un plafond de dépense bas, sinon laisser absent.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | L'import de carte en PDF affiche « pas disponible pour le moment ».                |

Variables à **ne jamais** poser en Preview : `ALLOW_DEV_AUTH_BYPASS` et `ALLOW_DEV_PAYMENT_SIM` (contournements réservés au développement local).

Variable de Preview qui n'est pas dans la liste des 30 : `SENTRY_DEBUG` existe déjà en Preview (relevé le 2026-12-05). Sans effet important, à laisser ou à retirer.

## Les commandes `vercel env add`

À lancer depuis le dossier du projet, déjà relié à Vercel. Une commande par variable ; le CLI demande la valeur. Les secrets reçoivent `--sensitive` : Vercel ne les réaffichera plus jamais, même à vous.

Si la variable existe déjà en Preview, ajouter `--force` pour l'écraser, ou la retirer d'abord (`vercel env rm <NOM> preview --yes`). Avant de commencer : `vercel env ls preview` (noms seulement).

Bloc 1, indispensables (le site ne démarre pas ou les redirections cassent sans eux) :

```bash
vercel env add NEXT_PUBLIC_SUPABASE_URL preview
vercel env add NEXT_PUBLIC_SUPABASE_ANON_KEY preview
vercel env add SUPABASE_SERVICE_ROLE_KEY preview --sensitive
vercel env add NEXT_PUBLIC_APP_URL preview
vercel env add NEXT_PUBLIC_APP_DOMAIN preview
vercel env add STRIPE_SECRET_KEY preview --sensitive
vercel env add NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY preview
vercel env add STRIPE_WEBHOOK_SECRET preview --sensitive
vercel env add NEXT_PUBLIC_STRIPE_PRICE_STARTER_MONTHLY preview
vercel env add NEXT_PUBLIC_STRIPE_PRICE_STARTER_YEARLY preview
vercel env add NEXT_PUBLIC_STRIPE_PRICE_PRO_MONTHLY preview
vercel env add NEXT_PUBLIC_STRIPE_PRICE_PRO_YEARLY preview
vercel env add NEXT_PUBLIC_STRIPE_PRICE_BUSINESS_MONTHLY preview
vercel env add NEXT_PUBLIC_STRIPE_PRICE_BUSINESS_YEARLY preview
vercel env add QR_TABLE_SIGNING_SECRET preview --sensitive
```

Bloc 2, recommandés (valeurs générées ou comptes gratuits) :

```bash
vercel env add UPSTASH_REDIS_REST_URL preview
vercel env add UPSTASH_REDIS_REST_TOKEN preview --sensitive
vercel env add EMAIL_UNSUBSCRIBE_SECRET preview --sensitive
vercel env add CRON_SECRET preview --sensitive
vercel env add NEXT_PUBLIC_VAPID_PUBLIC_KEY preview
vercel env add VAPID_PRIVATE_KEY preview --sensitive
vercel env add TURNSTILE_SECRET_KEY preview --sensitive
vercel env add NEXT_PUBLIC_TURNSTILE_SITE_KEY preview
```

Bloc 3, facultatifs (laisser absents est un choix valable, voir le tableau) :

```bash
vercel env add RESEND_API_KEY preview --sensitive
vercel env add RESEND_FROM_EMAIL preview
vercel env add RESEND_WEBHOOK_SECRET preview --sensitive
vercel env add SENTRY_DSN preview
vercel env add NEXT_PUBLIC_SENTRY_DSN preview
vercel env add SENTRY_AUTH_TOKEN preview --sensitive
vercel env add ANTHROPIC_API_KEY preview --sensitive
```

Pour générer les trois secrets aléatoires sans les afficher dans l'historique du terminal, les copier directement dans le presse-papiers puis les coller à la question du CLI :

```bash
openssl rand -hex 32 | pbcopy
```

Une génération par secret (`EMAIL_UNSUBSCRIBE_SECRET`, `CRON_SECRET`, `QR_TABLE_SIGNING_SECRET`), jamais la même valeur deux fois. Pour la paire VAPID : `npx web-push generate-vapid-keys`.

Le passage de la production en mode réel de Stripe ne change **rien** ici : Preview garde ses clés de test (voir `docs/stripe-passage-en-reel.md`). Quand la production passera en réel, ne jamais recopier ses clés dans Preview.

## En cas de problème

| Symptôme                                         | Cause probable                                                                                                                             |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `staging: REFUSE - ... PRODUCTION`               | Une des adresses de `.env.staging` vient du projet de production. Reprendre les valeurs dans le projet de test.                            |
| `staging: REFUSE - la base n'est pas vide`       | Le chargement a déjà eu lieu. Pour le reprendre après un échec : `--reprendre`. Pour repartir de zéro : vider le projet de test (étape 5). |
| `staging: REFUSE - auth.users absent`            | L'adresse ne désigne pas un projet Supabase.                                                                                               |
| `staging: ECHEC - connexion impossible`          | Mot de passe de base faux, ou adresse « direct » au lieu de « Session pooler ».                                                            |
| La preview démarre puis affiche une page blanche | Une des variables du bloc 1 manque, ou une variable `NEXT_PUBLIC_*` a été changée sans redéployer.                                         |
| La connexion échoue sur la preview               | L'étape 4 (adresses de redirection) n'est pas faite.                                                                                       |
