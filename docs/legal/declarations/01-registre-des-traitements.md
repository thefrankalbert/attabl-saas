# 01 - Registre des activités de traitement d'ATTABL

Document de travail, établi le 15 novembre 2026 et mis à jour le 4 décembre 2026 (durées décidées, régions, application Atfood, Tchad) à partir du code du dépôt `attabl-saas` (schéma `supabase/schema.sql`, services, configuration Sentry, limitation de débit, politique de confidentialité).
Le registre est exigé par la loi camerounaise (l'article 39(1) de la loi 2024/017 prévoit la tenue d'un registre, selon la synthèse de DLA Piper, voir 02) et sert de base à la déclaration burkinabè (article 26 de la loi 001-2021/AN et contenu listé sur cil.bf). Il est aussi la pièce à montrer en cas de contrôle.

## A. Identité du responsable de traitement

| Champ                                        | Valeur                                                                                                                                       |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Raison sociale                               | [RAISON SOCIALE]                                                                                                                             |
| Forme juridique                              | [FORME JURIDIQUE]                                                                                                                            |
| RCCM (Cameroun)                              | [N° RCCM]                                                                                                                                    |
| NIU / NIF                                    | [N° NIU]                                                                                                                                     |
| Siège social                                 | [ADRESSE COMPLÈTE DU SIÈGE, Cameroun]                                                                                                        |
| Représentant légal                           | [NOM ET FONCTION DU DIRIGEANT]                                                                                                               |
| Établissement / représentant au Burkina Faso | [ADRESSE À OUAGADOUGOU] ; [NOM DU REPRÉSENTANT AU BURKINA]                                                                                   |
| Pays couverts                                | Cameroun (siège), Burkina Faso (exploitation), Tchad (la page de support cite N'Djamena) : voir 05                                           |
| Contact protection des données               | privacy@attabl.com (adresse dédiée, publiée dans la politique de confidentialité) ; contact@attabl.com (adresse générale)                    |
| Délégué à la protection des données          | [À DÉSIGNER OU "non désigné"] (facultatif au Burkina, article 29 ; obligation camerounaise non confirmée pour une structure de cette taille) |
| Date de dernière mise à jour du registre     | 15/11/2026                                                                                                                                   |

**Double rôle.** Pour les données de ses clients restaurateurs (compte, facturation), ATTABL est **responsable de traitement**. Pour les données des convives et du personnel de chaque restaurant (commandes, équipe), le restaurant est responsable de traitement et ATTABL agit comme **sous-traitant** pour son compte. Cette distinction doit figurer dans les conditions d'utilisation (contrat de sous-traitance avec chaque restaurant). Elle est à faire valider par un juriste. Les fiches ci-dessous sont rédigées côté ATTABL, et chaque fiche indique le rôle.

## B. Fiches de traitement

### T1 - Comptes et authentification des utilisateurs de la plateforme

| Rubrique                          | Contenu                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rôle d'ATTABL                     | Responsable de traitement                                                                                                                                                                                                                                                                                                                                                                               |
| Finalités                         | Créer et sécuriser le compte, authentifier, attribuer les droits (propriétaire, gérant, caissier, serveur, chef, super administrateur)                                                                                                                                                                                                                                                                  |
| Base légale                       | Exécution du contrat (conditions d'utilisation) ; intérêt légitime pour la sécurité                                                                                                                                                                                                                                                                                                                     |
| Personnes concernées              | Restaurateurs, hôteliers et leur personnel disposant d'un accès                                                                                                                                                                                                                                                                                                                                         |
| Données                           | Table `admin_users` : e-mail, nom complet, téléphone, rôle, droits personnalisés, dates et nombre de connexions, statut actif, suspension (date, auteur, motif), suppression logique. Supabase Auth : e-mail, mot de passe (haché par Supabase, jamais lu par ATTABL), identifiant OAuth Google ou Azure si utilisé                                                                                     |
| Données sensibles                 | Aucune collectée                                                                                                                                                                                                                                                                                                                                                                                        |
| Destinataires                     | Supabase (hébergement, authentification). Équipe ATTABL habilitée (super administrateurs)                                                                                                                                                                                                                                                                                                               |
| Transfert hors Cameroun / Burkina | Irlande (UE) via Supabase. Voir 04                                                                                                                                                                                                                                                                                                                                                                      |
| Durée de conservation             | Pendant la durée du compte. Restaurant supprimé : 30 jours, puis anonymisation automatique de l'e-mail, du nom et du téléphone de l'équipe et suppression des comptes de connexion (`closedTenantAnonymizeDays`, `src/lib/legal/retention.ts`)                                                                                                                                                          |
| Mesures de sécurité               | Sécurité au niveau des lignes (RLS) activée sur les 51 tables du schéma ; vérification d'authentification côté serveur (`getUser`) ; garde de permission unique pour les pages d'administration ; limitation de débit sur la connexion (par adresse et par couple compte + adresse) ; anti-robot Cloudflare Turnstile ; champ piège (honeypot) ; contrôle CSRF ; clé `service_role` réservée au serveur |

### T2 - Gestion des établissements et des abonnements

| Rubrique             | Contenu                                                                                                                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Rôle d'ATTABL        | Responsable de traitement                                                                                                                                                                  |
| Finalités            | Créer l'établissement (restaurant ou hôtel), son sous-domaine, ses paramètres, ses plans et limites, gel en cas d'impayé                                                                   |
| Base légale          | Exécution du contrat                                                                                                                                                                       |
| Personnes concernées | Restaurateurs et hôteliers (le plus souvent des entrepreneurs individuels : leurs coordonnées professionnelles sont des données personnelles)                                              |
| Données              | Tables `tenants`, `venues`, `settings`, `onboarding_progress` : nom de l'établissement, adresse, téléphone, devise, taux de taxe, dates d'essai et d'abonnement, identifiant client Stripe |
| Destinataires        | Supabase, Stripe                                                                                                                                                                           |
| Transfert            | Irlande ; USA / Irlande (Stripe). Voir 04                                                                                                                                                  |
| Durée                | Durée de l'abonnement. Restaurant supprimé : 30 jours puis anonymisation du téléphone et de l'adresse (`retention.ts`)                                                                     |
| Sécurité             | RLS ; octrois de colonnes explicites sur `tenants` ; filtre `tenant_id` systématique ; journal d'audit de plateforme                                                                       |

### T3 - Commandes et données des convives (clients des restaurants)

| Rubrique             | Contenu                                                                                                                                                                                                                                                                                         |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rôle d'ATTABL        | Sous-traitant du restaurant (responsable de traitement : le restaurant)                                                                                                                                                                                                                         |
| Finalités            | Prendre et préparer une commande, livrer, encaisser, éditer des rapports de vente                                                                                                                                                                                                               |
| Base légale          | Exécution du contrat entre le convive et le restaurant ; obligation comptable pour les montants                                                                                                                                                                                                 |
| Personnes concernées | Convives, clients en livraison, clients d'hôtel (numéro de chambre)                                                                                                                                                                                                                             |
| Données              | Table `orders` : nom du convive, téléphone, adresse de livraison, notes, numéro de chambre ou de table, montants, mode de paiement ; `order_items` (notes client) ; `payments` (montant, mode, statut) ; `house_accounts` (nom du compte client à crédit)                                       |
| Données sensibles    | Aucune prévue. Risque résiduel : le convive peut écrire une information sensible (allergie, religion) dans le champ "notes" ; à signaler dans l'information donnée au convive                                                                                                                   |
| Destinataires        | Le restaurant concerné et son personnel habilité ; Supabase ; Vercel ; Resend si confirmation par e-mail                                                                                                                                                                                        |
| Transfert            | Irlande (UE)                                                                                                                                                                                                                                                                                    |
| Durée                | **90 jours** : le nom, le téléphone et l'adresse de livraison sont effacés automatiquement 90 jours après la commande. La commande, les montants, la TVA et les dates sont conservés pour la comptabilité (service `src/services/retention.service.ts`, cron quotidien `freeze-expired-trials`) |
| Sécurité             | RLS ; calcul des prix côté serveur ; identifiant d'idempotence ; accès filtré par `tenant_id` ; suppression automatique des identifiants personnels                                                                                                                                             |

### T4 - Facturation et paiement des abonnements

| Rubrique      | Contenu                                                                                                                                                                                                           |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rôle d'ATTABL | Responsable de traitement ; Stripe est responsable autonome pour les données de paiement                                                                                                                          |
| Finalités     | Encaisser l'abonnement, gérer les coupons, rapprocher les paiements                                                                                                                                               |
| Base légale   | Exécution du contrat ; obligation légale comptable et fiscale                                                                                                                                                     |
| Données       | Identifiant client Stripe, événements Stripe (`stripe_events`), coupons et utilisations (`coupons`, `coupon_redemptions`). Les numéros de carte ne passent jamais par les serveurs d'ATTABL                       |
| Destinataires | Stripe                                                                                                                                                                                                            |
| Transfert     | USA / Irlande (Stripe)                                                                                                                                                                                            |
| Durée         | Jamais effacés avant la fin de la durée légale de conservation des pièces comptables (annoncé ainsi dans la politique publique). Durée exacte : [À CONFIRMER avec l'expert-comptable, droit camerounais et OHADA] |
| Sécurité      | Signature des webhooks Stripe vérifiée, idempotence, rapprochement quotidien (cron `reconcile-payments`)                                                                                                          |

### T5 - Équipe et invitations

| Rubrique      | Contenu                                                                                                                     |
| ------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Rôle d'ATTABL | Sous-traitant du restaurant (pour son personnel)                                                                            |
| Finalités     | Inviter un membre du personnel, lui attribuer un rôle et des droits                                                         |
| Base légale   | Exécution du contrat ; intérêt légitime du restaurant                                                                       |
| Données       | Table `invitations` : e-mail invité, rôle, droits, jeton, dates d'expiration et d'acceptation, auteur de l'invitation       |
| Destinataires | Resend (envoi de l'e-mail) ; Supabase                                                                                       |
| Transfert     | USA (Resend) ; Irlande                                                                                                      |
| Durée         | Invitations expirées ou annulées : supprimées 30 jours après leur expiration (`invitationsAfterExpiryDays`, `retention.ts`) |
| Sécurité      | Jeton à usage unique, expiration, limitation de débit sur les invitations, droits vérifiés côté serveur                     |

### T6 - Sécurité, sessions et journaux d'audit

| Rubrique      | Contenu                                                                                                                                                                                                                                                                                                              |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rôle d'ATTABL | Responsable de traitement (sécurité de la plateforme)                                                                                                                                                                                                                                                                |
| Finalités     | Détecter les abus et la fraude, tracer les actions sensibles, limiter la force brute, répondre aux incidents                                                                                                                                                                                                         |
| Base légale   | Intérêt légitime (sécurité) ; obligation de sécurité des traitements                                                                                                                                                                                                                                                 |
| Données       | `user_sessions` : adresse IP, agent utilisateur, appareil, date de connexion et de déconnexion ; `audit_log` : e-mail et rôle de l'acteur, action, anciennes et nouvelles valeurs ; `platform_audit_log` : actions des super administrateurs ; Upstash Redis : clés de limitation (adresse IP ; compte + adresse IP) |
| Destinataires | Supabase, Upstash, Cloudflare (Turnstile)                                                                                                                                                                                                                                                                            |
| Transfert     | Irlande ; Upstash : Allemagne (Francfort) ; Cloudflare : réseau mondial. Voir 04                                                                                                                                                                                                                                     |
| Durée         | Sessions : **90 jours** puis suppression automatique (même service de rétention, parce qu'elles portent une IP). Journaux d'audit : 12 mois (`auditLogDays`, 365 jours), puis suppression ; les entrées financières sont pseudonymisées et conservées. Clés de limitation : durée de vie courte (fenêtre glissante)  |
| Sécurité      | RLS ; accès aux journaux réservé aux rôles autorisés ; limiteurs en mode "refus" quand Redis est absent en production                                                                                                                                                                                                |

### T7 - Notifications push du personnel

| Rubrique      | Contenu                                                                                                                 |
| ------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Rôle d'ATTABL | Sous-traitant du restaurant                                                                                             |
| Finalités     | Prévenir le personnel d'une nouvelle commande                                                                           |
| Base légale   | Consentement de l'utilisateur (autorisation du navigateur)                                                              |
| Données       | Table `push_subscriptions` : point d'accès push, clés publiques de chiffrement, utilisateur                             |
| Destinataires | Services push des navigateurs (Google, Apple, Mozilla, Microsoft)                                                       |
| Transfert     | USA / mondial (inhérent au standard Web Push)                                                                           |
| Durée         | Jusqu'au désabonnement ; abonnement d'un appareil inactif supprimé après 180 jours (`pushInactiveDays`, `retention.ts`) |
| Sécurité      | Politique RLS ; envoi côté serveur uniquement                                                                           |

### T8 - E-mails transactionnels

| Rubrique      | Contenu                                                                                                                          |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Rôle d'ATTABL | Responsable (comptes) ou sous-traitant (convives et équipe)                                                                      |
| Finalités     | Bienvenue, invitation, mot de passe oublié, confirmation de commande, réponse au formulaire de contact                           |
| Base légale   | Exécution du contrat ; consentement pour toute communication non transactionnelle (aucune prévue)                                |
| Données       | Adresse du destinataire, nom, contenu du message                                                                                 |
| Destinataires | Resend                                                                                                                           |
| Transfert     | USA d'après la politique publique ; région réelle : [À CONFIRMER dans le tableau de bord Resend]                                 |
| Durée         | Chez ATTABL : pas de stockage du message. Chez Resend : selon sa politique de conservation [À CONFIRMER dans le tableau de bord] |
| Sécurité      | Clé d'API côté serveur seulement ; envoi refusé sans clé                                                                         |

### T9 - Supervision technique (Sentry), site web et application Atfood

| Rubrique      | Contenu                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rôle d'ATTABL | Responsable de traitement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Finalités     | Détecter et corriger les erreurs, mesurer la performance                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Base légale   | Intérêt légitime                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Données       | Traces d'erreur, URL visitées, navigateur, identifiants techniques. Côté serveur, le corps des requêtes, les cookies et la chaîne de requête sont remplacés avant envoi. Aucune relecture de session (aucun réglage de replay dans le code). Traces de performance : 10 % en production. Application Atfood (versions publiées seulement, projet Sentry séparé `atfood-ios`) : rapport de plantage, traces de performance (10 %), identifiant d'installation persistant, sans e-mail ni IP (`sendDefaultPii = false`) ni capture d'écran. Ce ne sont pas des données anonymes |
| Destinataires | Sentry                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Transfert     | Application : Allemagne (UE, `ingest.de.sentry.io`). Site web : [À CONFIRMER, DSN en variable d'environnement]                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Durée         | Selon le plan Sentry [À CONFIRMER dans la console des projets du site et atfood-ios]                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Sécurité      | Filtrage `beforeSend`, tunnel `/monitoring`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

### T10 - Contact et support

| Rubrique      | Contenu                                                                                                                                    |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Rôle d'ATTABL | Responsable de traitement                                                                                                                  |
| Finalités     | Répondre aux demandes                                                                                                                      |
| Base légale   | Intérêt légitime pour répondre ; exécution du contrat pour un client                                                                       |
| Données       | Messages du formulaire de contact, reçus par e-mail et non enregistrés en base ; support (`tenant_supports`). Plus de lettre d'information |
| Destinataires | Resend (envoi et réception du courrier), Supabase                                                                                          |
| Transfert     | USA (Resend) ; Irlande                                                                                                                     |
| Durée         | Messages de contact : supprimés de la messagerie après 12 mois (`contactMailDays`, tri manuel et non purge automatique)                    |
| Sécurité      | Limitation de débit du formulaire de contact, champ piège                                                                                  |

### T11 - Photos de plats (application Atfood)

| Rubrique      | Contenu                                                                                                                                                                                                                                                                                         |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rôle d'ATTABL | Sous-traitant du restaurant (photos) ; responsable de traitement pour le compte de l'utilisateur de l'app                                                                                                                                                                                       |
| Finalités     | Photographier les plats et les afficher sur le menu public ; afficher le nom du compte dans l'app                                                                                                                                                                                               |
| Base légale   | Exécution du contrat                                                                                                                                                                                                                                                                            |
| Données       | Images de plats (pas de personne visée) ; `dish_photo_drafts`, stockage Supabase. Risque : une personne apparaissant par hasard sur la photo. Compte de l'app : e-mail, identifiant, nom complet (`admin_users.full_name`, lu et affiché par l'app), restaurant rattaché. Supervision : voir T9 |
| Destinataires | Supabase ; le public (menu)                                                                                                                                                                                                                                                                     |
| Transfert     | Irlande                                                                                                                                                                                                                                                                                         |
| Durée         | Tant que le plat existe au menu                                                                                                                                                                                                                                                                 |
| Sécurité      | Stockage cloisonné par établissement                                                                                                                                                                                                                                                            |

## C. Droits des personnes

Procédure interne : `docs/DONNEES-PERSONNELLES-REPONDRE-A-UNE-DEMANDE.md`. Accès, rectification, suppression, portabilité, opposition via privacy@attabl.com. Délai de réponse annoncé dans la politique publique : 30 jours [À VALIDER, le délai légal n'a pas été confirmé dans les textes consultés]. Retrait du consentement : décrit dans la politique (section 6).

## D. Mesures de sécurité générales (constatées dans le dépôt)

- Chiffrement en transit : HTTPS imposé, directive `upgrade-insecure-requests` et politique de sécurité des contenus (CSP) restrictive.
- Isolation des clients : filtre `tenant_id` sur toute requête, RLS sur 51 tables, droits de colonnes sur `tenants`.
- Clé `service_role` jamais exposée au navigateur ; client administrateur réservé aux inscriptions, webhooks et opérations de plateforme.
- Limitation de débit sur les points d'entrée publics (Upstash).
- Journaux d'audit des actions sensibles et de la plateforme.
- Effacement automatique des données personnelles des convives et des sessions après 90 jours, des invitations expirées après 30 jours, des abonnements push inactifs après 180 jours, des journaux d'audit après 12 mois.
- Sauvegardes : sauvegarde externe chiffrée AES-256 chaque nuit, conservée 35 jours, restaurée chaque nuit dans une base jetable pour contrôle (`.github/workflows/sauvegarde.yml`) ; sauvegarde du plan Supabase Pro, quotidienne, 7 jours d'après le plan (**à revérifier** dans la console). Chiffrement au repos : assuré par l'hébergeur d'après sa documentation [À CONFIRMER, non vérifié ici].
- Détection des secrets avant commit (hooks), tests de sécurité des politiques de base de données (pgTAP).

## E. Écarts relevés le 15 novembre 2026 et leur état au 4 décembre 2026

1. Cookies analytiques annoncés à la section 2 et "aucun cookie publicitaire" à la section 6 : **corrigé** (une seule formulation, section 7 de la politique).
2. Lois camerounaise et burkinabè absentes : **corrigé** ; le Tchad est ajouté le 4 décembre 2026 (section 5 de la politique).
3. Resend, Sentry, Upstash, Cloudflare et transfert USA absents : **corrigé** (section 4 de la politique).
4. Purges : **corrigé**, durées décidées et codées dans `src/lib/legal/retention.ts`, annoncées dans la section 8 de la politique. Reste à décider : durée de conservation des pièces comptables (avec l'expert-comptable).
5. Base légale par finalité et retrait du consentement : **ajoutés** le 4 décembre 2026 (sections 3 et 6 de la politique).

## F. Champs d'identité introuvables (à fournir par le propriétaire)

Raison sociale, forme juridique, RCCM, NIU, adresse du siège, représentant légal, adresse et représentant à Ouagadougou, téléphone. Le dépôt n'en contient aucun (la page /legal dit que la société est en cours d'immatriculation). Quand ils existent, les saisir dans `src/lib/legal/company.ts` : la politique de confidentialité les affichera d'elle-même ; la page /legal (section 8) est à mettre à jour à la main.
