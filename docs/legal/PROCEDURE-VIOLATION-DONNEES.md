# Procédure en cas de violation de données personnelles

Établie le 4 décembre 2026. Complète `docs/EXPLOITATION-INCIDENTS-ET-REPRISE.md` (qui dit comment arrêter la panne ; ce document dit quoi faire pour les données personnelles). **Ce n'est pas un avis juridique** : les délais et les destinataires ci-dessous viennent de sources publiques secondaires et sont à faire confirmer par un juriste local de chaque pays.

Une violation de données, c'est une destruction, une perte, une altération, une divulgation ou un accès non autorisé à des données personnelles, par accident ou par malveillance (exemples : clé `service_role` publiée, base ou sauvegarde exposée, compte administrateur piraté, e-mail envoyé au mauvais destinataire, bucket de photos ouvert à tort).

## 1. Qui décide

| Rôle                           | Qui                                                                                            | Ce qu'il fait                                                     |
| ------------------------------ | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Décideur                       | Le propriétaire (représentant légal d'ATTABL)                                                  | Qualifie l'incident, décide des notifications, signe les messages |
| Astreinte technique            | Le propriétaire, puis la personne de secours dès qu'elle existe (voir EXPLOITATION, section 1) | Contient, preuve, correction                                      |
| Point de contact des personnes | privacy@attabl.com                                                                             | Reçoit les questions, répond avec les modèles ci-dessous          |

## 2. Les étapes et les délais

Les délais courent depuis le moment où ATTABL **prend connaissance** de la violation (heure notée dans le registre, étape 1).

| Étape                                 | Quand                                                                                                                                                                        | Quoi                                                                                                                                                                                                                                                                                            |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Consigner                          | Tout de suite (H0)                                                                                                                                                           | Ouvrir `docs/incidents/AAAA-MM-JJ.md` avec le modèle de la section 6 : heure, ce qui a été vu, par qui                                                                                                                                                                                          |
| 2. Contenir                           | Dès que possible                                                                                                                                                             | Couper l'accès, faire tourner les clés (EXPLOITATION, sections 2 et 3), suspendre le restaurant concerné si besoin. Garder les preuves (journaux, captures) avant de nettoyer                                                                                                                   |
| 3. Qualifier                          | Dans les 24 heures                                                                                                                                                           | Quelles données (identité, contact, adresse de livraison, e-mail, IP, photos), combien de personnes, quels restaurants, quels pays, risque pour les personnes (usurpation, harcèlement, fraude). Pas de donnée de carte chez ATTABL (Stripe), pas de mot de passe en clair (haché par Supabase) |
| 4. Prévenir les restaurants concernés | Sans délai, visé : dans les 24 heures de la qualification                                                                                                                    | Pour les données dont le restaurant est responsable de traitement (convives, équipe), ATTABL est sous-traitant et doit l'informer sans délai (clause des CGU, article 10). Modèle B                                                                                                             |
| 5. Notifier les autorités             | **Au plus tard 72 heures** après la prise de connaissance, plus tôt si possible : c'est le délai que nous retenons par prudence (voir section 3 pour ce que dit chaque pays) | Modèle A. Un seul dossier, adapté à chaque pays touché. Si tout n'est pas connu, notifier ce qu'on sait et compléter ensuite                                                                                                                                                                    |
| 6. Informer les personnes             | Sans retard injustifié quand le risque pour elles est élevé (identité, adresse, téléphone exposés)                                                                           | Modèle C, par e-mail au nom du restaurant responsable ou d'ATTABL selon le rôle. Pour les convives, via le restaurant                                                                                                                                                                           |
| 7. Clore                              | Dans les 30 jours                                                                                                                                                            | Cause racine, correctif, test, date de clôture dans le registre. Mettre à jour le registre des traitements si un traitement change                                                                                                                                                              |

## 3. Ce que disent les textes (sources secondaires, à confirmer)

| Pays         | Texte                                                                                          | Notification de violation                                                                                                                                                                                                                                                                                                                   | Autorité                                                                                                                                                                         | Contact                                                                                                                  |
| ------------ | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Cameroun     | Loi n° 2024/017 du 23 décembre 2024                                                            | Article 22 (d'après les synthèses) : informer l'Autorité et les personnes concernées "immédiatement". Un délai de 72 heures figurait dans le projet de loi, pas dans le texte final selon DLA Piper                                                                                                                                         | Autorité de protection des données personnelles (APDP), créée par l'article 53. Décret d'organisation non trouvé, aucune nomination trouvée                                      | **Introuvable.** Passer par le ministère des Postes et Télécommunications (MINPOSTEL) tant qu'aucun guichet n'est publié |
| Burkina Faso | Loi n° 001-2021/AN du 30 mars 2021                                                             | **Aucune obligation expresse de notifier une violation** dans le texte (lu en entier le 4 décembre 2026 : aucune occurrence de "violation" au sens de fuite de données). Une nouvelle loi adoptée en août 2026 (numéro 037-2026/ALP selon une seule source, non recoupée) pourrait en ajouter une : **à vérifier dans le Journal officiel** | CIL ; la loi portant création de l'ARCOD (adoptée le 3 ou 4 août 2026) la fusionne avec le CSC. Date de mise en place effective non confirmée, la CIL gère les dossiers en cours | Site https://cil.bf, rubrique "Saisir la CIL" (formulaire à télécharger). Adresse, téléphone, e-mail : **introuvables**  |
| Tchad        | Loi n° 007/PR/2015 du 10 février 2015 ; décret d'application n° 075/PR/2019 du 21 janvier 2019 | Aucun protocole de notification obligatoire décrit (DLA Piper). Non lu dans le texte officiel                                                                                                                                                                                                                                               | Agence nationale de sécurité informatique et de certification électronique (ANSICE), loi n° 006/PR/2015                                                                          | Siège à N'Djamena. Adresse, téléphone, e-mail, site : **introuvables**                                                   |

**Règle retenue** : par prudence, ATTABL notifie dans les 72 heures l'autorité de chaque pays où des personnes sont touchées, même quand le texte ne l'impose pas expressément (Burkina, Tchad), pour montrer sa bonne foi. Le propriétaire doit compléter la colonne "Contact" (voir 00-LISEZ-MOI, section 4) dès qu'il a obtenu les coordonnées par téléphone ou en se rendant sur place, et les noter ici.

## 4. Quels pays notifier

Notifier l'autorité d'un pays si des personnes **de ce pays** (client restaurateur, personnel, convive d'un restaurant situé dans ce pays) sont touchées, ou si l'incident a lieu dans une activité exercée depuis ce pays. En cas de doute, notifier. ATTABL est constituée au Cameroun et exploite depuis Ouagadougou : le Cameroun et le Burkina Faso sont à notifier par défaut dès qu'une donnée d'un client d'ATTABL est touchée.

## 5. Modèles de messages

### Modèle A : notification à l'autorité

Objet : Notification d'une violation de données à caractère personnel : ATTABL, [date de l'incident]

> [LIEU], le [DATE]
>
> À l'attention de [Madame ou Monsieur le Président de l'APDP / de la CIL (ou de l'ARCOD) / de l'ANSICE]
>
> La société [RAISON SOCIALE], RCCM [N° RCCM], NIU [N° NIU], siège [ADRESSE], éditrice du service numérique ATTABL (menus numériques, commandes et caisse pour restaurants et hôtels), vous notifie une violation de données à caractère personnel, au titre de [article 22 de la loi n° 2024/017 / diligence volontaire, loi n° 001-2021/AN / diligence volontaire, loi n° 007/PR/2015].
>
> 1. **Nature de la violation** : [accès non autorisé / perte / divulgation / altération]. Date et heure de début : [..]. Date et heure de découverte : [..]. Circonstances : [..].
> 2. **Données concernées** : [catégories : identité, téléphone, adresse de livraison, e-mail, adresse IP, photos de plats]. Données sensibles : [aucune / préciser]. Aucune donnée de carte bancaire n'est détenue par ATTABL.
> 3. **Personnes concernées** : environ [nombre] personnes, [catégories : restaurateurs, personnel, convives], pays : [..].
> 4. **Conséquences probables** : [..].
> 5. **Mesures prises** : [confinement, rotation des clés, suspension, correction]. **Mesures prévues** : [..].
> 6. **Information des personnes** : [faite le .. / prévue le .. / non nécessaire parce que ..].
> 7. **Contact** : [NOM, FONCTION], privacy@attabl.com, [TÉLÉPHONE].
>
> Cette notification est initiale ; nous la compléterons dès que de nouveaux éléments seront connus, au plus tard le [date].
>
> [SIGNATURE, NOM, FONCTION]

### Modèle B : information du restaurant (responsable de traitement)

Objet : Incident de sécurité concernant les données de votre établissement [NOM]

> Bonjour [Prénom],
>
> Nous vous informons d'un incident de sécurité survenu le [date] qui concerne des données de votre établissement : [catégories de données, nombre de personnes]. Ce que nous savons : [faits]. Ce que nous avons fait : [mesures]. Ce qui change pour vous : [rien / changer votre mot de passe / prévenir vos clients].
>
> En tant que responsable du traitement de ces données, vous pouvez avoir à prévenir votre autorité de protection des données et vos clients. Nous vous fournissons sur demande tous les éléments utiles (journal, périmètre, dates) et un projet de message à vos clients.
>
> Contact : privacy@attabl.com, [TÉLÉPHONE]. Nous vous tiendrons informé des suites.
>
> [Nom, ATTABL]

### Modèle C : information des personnes concernées

Objet : Information importante sur la sécurité de vos données

> Bonjour,
>
> Le [date], [un accès non autorisé / une erreur] a exposé les données suivantes vous concernant : [liste précise]. Cela peut vous exposer à [risques : appels ou messages indésirables, usurpation d'identité].
>
> Ce que nous avons fait : [mesures]. Ce que nous vous conseillons : [par exemple, méfiez-vous des messages qui vous demandent un code ou un paiement ; changez votre mot de passe]. Vos données de paiement ne sont pas concernées [si vrai].
>
> Vous pouvez nous écrire à privacy@attabl.com pour toute question ou pour exercer vos droits (accès, correction, suppression). Vous pouvez aussi saisir l'autorité de protection des données de votre pays.
>
> Nous vous prions de nous excuser pour cet incident.
>
> [Nom, ATTABL]

## 6. Registre d'incident (modèle de `docs/incidents/AAAA-MM-JJ.md`)

| Champ                                                  | Valeur |
| ------------------------------------------------------ | ------ |
| Heure de prise de connaissance (H0)                    |        |
| Détecté par / comment                                  |        |
| Données et personnes touchées, pays                    |        |
| Cause                                                  |        |
| Mesures de confinement, heure                          |        |
| Restaurants prévenus, heure                            |        |
| Autorités notifiées (pays, heure, accusé de réception) |        |
| Personnes informées, heure                             |        |
| Correctif, date de clôture                             |        |

## 7. Exercice

Une fois par an, simuler un incident (par exemple "clé `service_role` publiée") : chronométrer les étapes 1 à 5, remplir les modèles, noter l'écart dans ce fichier. Aucun exercice n'a encore été fait.

| Date | Scénario | Temps étapes 1 à 5 | Écarts constatés | Corrections |
| ---- | -------- | ------------------ | ---------------- | ----------- |
|      |          |                    |                  |             |

Les contacts des autorités (colonne "Contact" de la section 3) restent à obtenir par le propriétaire : ils ne sont pas déclarés faits ici.

## 8. Sources (consultées le 4 décembre 2026)

- DLA Piper, Cameroun, notification de violation : https://www.dlapiperdataprotection.com/?c=CM&t=breach-notification
- DLA Piper, Tchad, notification de violation : https://www.dlapiperdataprotection.com/?c=TD&t=breach-notification
- Burkina Faso, loi n° 001-2021/AN (texte lu) : https://assembleenationale.bf/storage/Loi/kDsWHXOTUCQFVESChh8BlBdiZnCrdTsOpXe1rzmH.pdf
- Burkina Faso, création de l'ARCOD (fusion CIL et CSC) : https://burkina24.com/2026/08/04/burkina-faso-larcod-nouvelle-autorite-chargee-de-la-regulation-des-medias-et-de-la-protection-des-donnees/ ; https://www.wakatsera.com/burkina-le-csc-et-la-cil-deviennent-larcod/
- CIL, accueil : https://www.cil.bf
- Cameroun, autorité créée : https://www.digitalbusiness.africa/cameroun-lautorite-de-protection-des-donnees-a-caractere-personnel-creee/
- Tchad, loi et ANSICE : https://www.dlapiperdataprotection.com/?c=TD&t=law ; https://www.labase-lextenso.fr/l-essentiel-droits-africains-des-affaires/2020-n3/tchad-effectivite-du-regime-de-protection-des-donnees-personnelles-DAA112x7

Aucune de ces sources n'est le texte officiel d'une loi camerounaise ou tchadienne : tout est à vérifier contre le Journal officiel.
