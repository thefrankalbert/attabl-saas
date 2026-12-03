# Passer Stripe en mode réel

Depuis le 3 décembre 2026, les abonnements ATTABL se paient **uniquement par carte, via Stripe**. Aujourd'hui, Stripe tourne en **mode test** sur la production : aucun vrai argent n'est encaissé.

Ce document liste, dans l'ordre, ce que **vous seul** pouvez faire pour encaisser de vrais paiements. Aucune clé ne doit être copiée dans une conversation, un e-mail ou un fichier du dépôt : elles se collent uniquement dans le tableau de bord Vercel.

## 1. Activer le compte Stripe

1. Connectez-vous sur https://dashboard.stripe.com.
2. Cliquez sur **Activer les paiements** (ou « Activate payments »).
3. Renseignez l'entreprise (entité juridique, adresse, représentant), le compte bancaire de versement et les pièces demandées.
4. Attendez la validation de Stripe. Tant qu'elle n'est pas faite, le mode réel reste bloqué.

## 2. Récupérer les deux clés réelles

5. Dans le tableau de bord Stripe, désactivez l'interrupteur **Mode test** (en haut à droite).
6. Allez dans **Développeurs > Clés API**.
7. Repérez la **clé publiable** (`pk_live_...`) et la **clé secrète** (`sk_live_...`). Ne les copiez pas encore ailleurs que dans Vercel (étape 14).

## 3. Créer les 6 prix réels

Les prix de test n'existent pas en mode réel : il faut les recréer. Toujours en mode réel, allez dans **Catalogue de produits** et créez 3 produits (Starter, Pro, Business), chacun avec 2 prix récurrents en **XAF**. Les montants sont ceux du code (`src/lib/billing/pricing.ts`) :

8. **Starter** : 39 000 XAF par mois, et 396 000 XAF par an.
9. **Pro** : 79 000 XAF par mois, et 804 000 XAF par an.
10. **Business** : 149 000 XAF par mois, et 1 524 000 XAF par an.
11. Notez l'identifiant de chaque prix (`price_...`). Chacun va dans une variable Vercel précise :

| Prix             | Variable Vercel                             |
| ---------------- | ------------------------------------------- |
| Starter mensuel  | `NEXT_PUBLIC_STRIPE_PRICE_STARTER_MONTHLY`  |
| Starter annuel   | `NEXT_PUBLIC_STRIPE_PRICE_STARTER_YEARLY`   |
| Pro mensuel      | `NEXT_PUBLIC_STRIPE_PRICE_PRO_MONTHLY`      |
| Pro annuel       | `NEXT_PUBLIC_STRIPE_PRICE_PRO_YEARLY`       |
| Business mensuel | `NEXT_PUBLIC_STRIPE_PRICE_BUSINESS_MONTHLY` |
| Business annuel  | `NEXT_PUBLIC_STRIPE_PRICE_BUSINESS_YEARLY`  |

## 4. Créer le webhook réel

12. Toujours en mode réel : **Développeurs > Webhooks > Ajouter un point de terminaison**.
    - URL : `https://attabl.com/api/webhooks/stripe`
    - Événements à cocher, les **12** que le code lit (`src/services/stripe-webhook.service.ts`) :
      1. `checkout.session.completed`
      2. `customer.subscription.updated`
      3. `customer.subscription.deleted`
      4. `customer.subscription.trial_will_end`
      5. `invoice.paid`
      6. `invoice.payment_failed`
      7. `invoice.payment_action_required`
      8. `invoice.finalization_failed`
      9. `charge.refunded`
      10. `charge.dispute.created`
      11. `charge.dispute.closed`
      12. `radar.early_fraud_warning.created`
13. Ouvrez le webhook créé et révélez son **secret de signature** (`whsec_...`).

## 5. Coller les valeurs dans Vercel (Production)

14. Sur https://vercel.com, projet **attabl-saas** > **Settings > Environment Variables**, environnement **Production** uniquement. Remplacez les valeurs de test par les valeurs réelles :
    - `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` : la clé `pk_live_...`
    - `STRIPE_SECRET_KEY` : la clé `sk_live_...`
    - `STRIPE_WEBHOOK_SECRET` : le secret `whsec_...` du webhook réel
    - les 6 variables `NEXT_PUBLIC_STRIPE_PRICE_*` du tableau ci-dessus
15. Ne touchez pas aux environnements **Preview** et **Development** : ils restent en mode test.

## 6. Portail client

16. En mode réel, allez dans **Paramètres > Billing > Portail client** et cliquez sur **Enregistrer** (la configuration du mode test n'est pas reprise). Sans cela, le bouton « Gérer la facturation » de la page abonnement ne s'ouvre pas.

## 7. Redéployer

17. Les variables `NEXT_PUBLIC_*` sont figées au moment du build : il faut **redéployer** la production. Dans Vercel, **Deployments**, sur le dernier déploiement de production : **Redeploy**, sans cocher « Use existing Build Cache ».
18. Vérifiez que le site sert bien le nouveau build : `https://attabl.com/api/version` doit renvoyer le dernier commit de `main`.

## 8. Tester avec un vrai paiement, puis rembourser

19. Avec un restaurant de test, ouvrez **Abonnement**, choisissez **Starter mensuel** et payez avec **votre propre carte** (39 000 XAF).
20. Vérifiez : retour sur ATTABL, statut **Actif** dans la page abonnement, et dans Stripe, **Développeurs > Webhooks** : l'événement `checkout.session.completed` est marqué réussi (code 200).
21. Dans Stripe, **Paiements**, ouvrez ce paiement et cliquez sur **Rembourser** (montant total).
22. Vérifiez que l'événement `charge.refunded` est réussi (code 200) et que le restaurant de test repasse en **Gelé** dans ATTABL (un remboursement total coupe l'accès, c'est voulu).
23. Annulez ensuite l'abonnement de test dans Stripe (**Clients > l'abonnement > Annuler**).
24. Les restaurants de test gardent en base leurs identifiants Stripe du **mode test** (`stripe_subscription_id`, `stripe_customer_id`). Ces identifiants n'existent pas en mode réel : ils ne recevront plus aucun événement. Le code le gère (réponse Stripe `resource_missing`), rien à corriger, mais ne vous étonnez pas de les voir encore dans la base.

Si une étape échoue (webhook en erreur, page de paiement qui ne s'ouvre pas), ne réessayez pas au hasard : notez le message et l'heure, et demandez une vérification.
