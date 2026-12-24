# ATTABL : ce que fait le produit, pour qui, et ce qu'il ne fait pas

Version du 19 décembre 2026, tirée du code. À valider par le propriétaire. Ce document fait référence pour tout texte public (vitrine, e-mails, onboarding) : on ne promet rien qui n'y figure pas comme livré.

## a. Hors périmètre

ATTABL ne fait pas, et aucun texte ne doit le laisser croire :

- **Les maquis.** La clientèle visée est ailleurs (voir b).
- **L'encaissement des clients du restaurant.** Le client ne paie pas en ligne. La caisse enregistre le moyen de paiement déclaré (espèces, carte, mobile money), ATTABL ne débite et ne reçoit rien.
- **La commande en chambre et la livraison par le client.** Sur son téléphone, le client commande sur place ou à emporter. Chambre et livraison sont saisies à la caisse.
- **L'impression Bluetooth ou réseau.** Les tickets et reçus s'impriment en 80 mm depuis la fenêtre d'impression du navigateur. Aucun matériel n'est piloté directement.
- **Le paiement de l'abonnement par carte en production.** Il est fermé tant que l'encaissement réel par carte n'est pas ouvert.
- **Le paiement de l'abonnement par Orange Money, pour l'instant.** Prévu, pas encore en service.
- **Une offre gratuite.** Il y a un essai de 14 jours, puis un abonnement.
- **La réservation de tables, la fidélité, la comparaison entre restaurants.** Aucun écran.

## b. Pourquoi ATTABL existe, et pour qui

En Afrique francophone, beaucoup d'établissements travaillent sur papier, WhatsApp et tableur : commandes perdues entre salle et cuisine, caisse et stock difficiles à suivre. ATTABL réunit menu par QR code, commande, cuisine, caisse, stock et rapports.

Pour qui : les **restaurants**, les **hôtels et leurs restaurants**, les **fast-foods**. Pas les maquis.

Chaque établissement a sa propre adresse (sous-domaine) et ses données sont séparées de celles des autres. L'interface existe en français et en anglais.

## c. Ce qu'il fait

Pendant l'essai, tout ce que contient l'offre Business est ouvert. Détail des limites : `docs/offres-verrous-par-plan.md`.

| Domaine          | Contenu                                                                        | Offre requise          |
| ---------------- | ------------------------------------------------------------------------------ | ---------------------- |
| Menu et commande | Menu par QR code, commande sur place et à emporter, suivi de commande, coupons | toutes                 |
| Caisse           | Saisie, encaissement déclaré, fond de caisse et clôture, ardoises, reçus       | toutes                 |
| Tableau de bord  | Chiffre d'affaires et commandes                                                | toutes                 |
| Salle et cuisine | Tables et zones, affectation des serveurs, écran cuisine                       | Pro et plus            |
| Gestion          | Stock, fiches techniques, fournisseurs, rapports de vente                      | Pro et plus            |
| Options          | Pourboires, plusieurs devises, personnalisation du QR                          | Pro et plus            |
| Canaux           | Commandes en chambre et livraison, saisies à la caisse                         | Business et plus       |
| Analyse          | Rapports avancés, rapports par espace, suggestions automatiques                | Business et plus       |
| Volumes          | Espaces d'un même restaurant, administrateurs, personnel                       | plafonds selon l'offre |

## d. Besoins

État **livré** : présent dans le code (pas forcément rejoué en production). **Prévu** : absent, incomplet ou pas en service.

### Démarrer

- **US-1** En tant que gérant, je veux créer mon établissement pas à pas afin de commencer sans aide. _Critère_ : à la fin, mon adresse affiche mon menu. **Livré**.
- **US-2** En tant que gérant, je veux saisir ou importer mon menu (Excel, PDF) afin de ne pas tout retaper. _Critère_ : les plats importés apparaissent avec leurs prix. **Livré**.
- **US-3** En tant que gérant, je veux imprimer mes QR codes afin de les poser sur les tables. _Critère_ : le code scanné ouvre mon menu. **Livré** ; personnalisation : Pro.
- **US-4** En tant que gérant, je veux inviter mon équipe avec un poste chacun afin de limiter chacun à son travail. _Critère_ : un serveur n'ouvre pas les écrans du gérant. **Livré**, nombre selon l'offre.

### Commander et servir

- **US-5** En tant que client, je veux commander depuis mon téléphone, sans compte, afin de ne pas attendre. _Critère_ : ma commande sur place ou à emporter arrive dans la liste du restaurant. **Livré**.
- **US-6** En tant que client, je veux suivre ma commande afin de savoir où elle en est. _Critère_ : son statut suit celui de la cuisine. **Livré**.
- **US-7** En tant que serveur, je veux voir les tables qui me sont affectées afin de savoir qui je sers. _Critère_ : la table affectée apparaît à mon nom. **Livré** (Pro).
- **US-8** En tant que serveur, je veux envoyer la commande à l'écran cuisine afin de ne plus porter de papier. _Critère_ : elle apparaît en cuisine, puis passe à « prête ». **Livré** (Pro).
- **US-9** En tant que serveur, je veux continuer quand le réseau coupe afin de ne perdre aucune commande. _Critère_ : saisie hors ligne, elle part une seule fois au retour du réseau. **Livré**.

### Caisse

- **US-10** En tant que caissier, je veux saisir toute commande, y compris en chambre ou en livraison, afin de servir salle, comptoir, hôtel et extérieur. _Critère_ : chambre ou adresse est exigée avant l'envoi. **Livré** (chambre et livraison : Business).
- **US-11** En tant que caissier, je veux enregistrer un paiement, même en plusieurs moyens, afin de tenir un compte juste. _Critère_ : la commande passe à « payée » quand le total est couvert. **Livré**.
- **US-12** En tant que caissier, je veux imprimer le reçu et le ticket cuisine afin de les remettre. _Critère_ : la fenêtre d'impression du navigateur s'ouvre au format 80 mm. **Livré**.
- **US-13** En tant que caissier, je veux ouvrir ma caisse et déclarer l'argent compté afin de justifier mon fond. _Critère_ : je ne vois ni l'attendu ni l'écart ; le gérant les lit et clôture. **Livré**.
- **US-14** En tant que caissier, je veux mettre une commande sur une ardoise afin de laisser un habitué régler plus tard. _Critère_ : l'ardoise montre le solde dû, puis le règlement. **Livré**.
- **US-15** En tant que gérant, je veux exiger le code d'un responsable pour les annulations et offerts sensibles afin d'éviter les abus. _Critère_ : un membre sans ce droit est refusé sans le code. **Livré**.

### Piloter

- **US-16** En tant que gérant, je veux voir mes ventes et mes meilleurs plats afin de décider. _Critère_ : je choisis une période et les chiffres suivent. **Livré** (tableau de bord : toutes ; rapports : Pro ; marges, heures fortes, espaces : Business).
- **US-17** En tant que gérant, je veux suivre stock, fiches techniques et fournisseurs afin d'éviter les ruptures. _Critère_ : vendre un plat avec fiche technique diminue le stock. **Livré** (Pro).
- **US-18** En tant que gérant, je veux proposer coupons et pourboires afin de fidéliser et motiver. _Critère_ : un coupon valide réduit le total ; le pourboire s'affiche à part. **Livré** (pourboires : Pro).

### S'abonner

- **US-19** En tant que gérant en formule Business ou sur devis, je veux payer par virement, en plusieurs fois, afin de suivre mon circuit comptable. _Critère_ : après chaque paiement, le super administrateur active à la main une période (1, 3, 6 ou 12 mois) visible dans l'historique. **Livré** : virement proposé en Business ou sur devis ; le super administrateur peut aussi activer Starter et Pro à la main. **Prévu** : activation en Enterprise et suivi d'un reste à payer.
- **US-20** En tant que gérant d'un petit restaurant, je veux payer par Orange Money avec la saisie du code afin de me passer de carte. _Critère_ : mon paiement reconnu active l'abonnement. **Prévu** : une déclaration par numéro de transaction, rapprochée du SMS, est codée mais pas en service.
- **US-21** En tant que gérant, je veux payer mon abonnement par carte afin de m'abonner seul. _Critère_ : en production, le paiement active l'abonnement. **Prévu** : fermé en production.

### Application ATFoods

- **US-22** En tant que gérant, je veux me connecter à l'application iPhone avec Google afin d'entrer sans mot de passe. _Critère_ : « Continuer avec Google » ouvre mon établissement. **Livré** (dépôt de l'application, non vérifié ici).

Écart à trancher : la décision notée est « ATFoods se connecte par Google uniquement ». Le code de l'application (dépôt séparé) propose aussi l'e-mail avec mot de passe, et la connexion Apple derrière un réglage.

## Journal des décisions

Toute décision du propriétaire qui change ce document y est ajoutée avec sa date.

- 19/12/2026 : première version, à valider.
