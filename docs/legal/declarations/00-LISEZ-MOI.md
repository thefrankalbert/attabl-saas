# 00 - LISEZ-MOI : déclarations de protection des données d'ATTABL

Préparé le 15 novembre 2026, mis à jour le 4 décembre 2026 (Tchad, procédure de violation, régions des prestataires, changement de cadre au Burkina Faso). Ces documents sont des projets de travail, pas un avis juridique. Rien ici n'a été déposé, signé ni payé.

## 1. En une page

| Où                                                                                                    | Quoi                                                                                                                                  | Obligatoire ?                                                                                                           | Statut de la procédure                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Burkina Faso, CIL**                                                                                 | Déclaration normale des traitements (articles 26-27) **et** demande d'autorisation de transfert vers l'étranger (articles 31, 42, 56) | **Oui**, avant la mise en œuvre, car la loi s'applique aux opérations menées depuis le territoire burkinabè (article 3) | Procédure lue dans la loi et sur cil.bf. Formulaire, adresse, redevance : **non confirmés** (voir 03, section 0)                                               |
| **Cameroun, APDP**                                                                                    | Déclaration ou autorisation des traitements (article 19) **et** autorisation de transfert (article 32)                                | **Oui en principe** (société constituée au Cameroun, loi applicable depuis le 23 juin 2026)                             | **Pas de guichet confirmé** : l'Autorité n'apparaît pas opérationnelle, décret d'application non adopté d'après les sources du 15/11/2026 (voir 02, section 0) |
| **Tchad, ANSICE**                                                                                     | Déclaration ou autorisation avant traitement et, si la loi l'exige, transfert vers l'étranger (loi 007/PR/2015)                       | À confirmer : texte officiel non consulté                                                                               | **Pas de coordonnées ni de guichet trouvés** : voir 05. À défaut de clients au Tchad, retirer N'Djamena de la page support                                     |
| Chaque prestataire (Supabase, Vercel, Resend, Sentry, Upstash, Stripe, Cloudflare, GitHub, Anthropic) | Accepter ou signer le DPA, en garder une copie datée                                                                                  | Oui, c'est la base des demandes de transfert                                                                            | Voir 04                                                                                                                                                        |

## 2. Ordre conseillé

1. **Récupérer les identifiants** de la société (section 4) et compléter tous les champs entre crochets des cinq documents.
2. **Compléter 04** : accepter les DPA, relever la région réelle de Resend et du Sentry du site web (les autres régions sont renseignées d'après le dépôt).
3. **Politique de confidentialité** : faite le 4 décembre 2026 (base légale par finalité, retrait du consentement, trois pays, app Atfood exacte), ainsi que la clause de sous-traitance des CGU (article 10 de /legal). Reste à republier l'identité de l'entreprise quand elle existe (`src/lib/legal/company.ts`).
4. **Décider les durées de conservation** laissées ouvertes dans 01 (comptes clôturés, journaux d'audit, invitations, contacts) et les coder, ou les déclarer telles quelles.
5. **Faire relire** 02 et 03 par un juriste local (un avocat camerounais pour 02, un burkinabè pour 03). Compter une heure ou deux chacun.
6. **Déposer à la CIL en premier** (le Burkina est le marché de lancement, la procédure y est claire, l'amende peut atteindre 1 % du chiffre d'affaires). Téléphoner ou passer d'abord à la CIL pour obtenir : adresse, formulaire à jour, redevance éventuelle, délai, et si le dépôt peut se faire par e-mail.
7. **Cameroun** : envoyer le dossier 02 par lettre recommandée avec accusé de réception à l'Autorité et au MINPOSTEL, et garder les accusés. Redéposer par le canal officiel dès qu'il existe. Surveiller l'actualité (décret d'organisation, nomination du président, site de l'Autorité).
8. **Classer** les récépissés, accusés et réponses dans un dossier de conformité daté.

## 3. Délais

- **Burkina, attention** : une nouvelle loi et une nouvelle autorité (ARCOD, qui remplace la CIL) ont été adoptées en août 2026 : vérifier le texte en vigueur et le bon destinataire avant de déposer (voir 03, en tête).
- **Burkina** : la déclaration doit précéder la mise en œuvre. Le récépissé est délivré sans délai sauf décision particulière de la CIL (article 33). Le délai de réponse pour l'autorisation de transfert : **inconnu** (décret non retrouvé). Ne pas démarrer l'exploitation burkinabè avant la réponse, ou seulement avec quelques clients pilotes informés (voir 03, point de vigilance).
- **Cameroun** : le délai de mise en conformité de 18 mois a expiré le 23 juin 2026. Aucun délai de dépôt ni de réponse n'a été confirmé.
- **Violations** : procédure écrite dans `docs/legal/PROCEDURE-VIOLATION-DONNEES.md` (72 heures au plus par prudence ; Cameroun, article 22 : "immédiatement" selon DLA Piper).

## 4. Ce que le propriétaire doit fournir (champs à compléter)

À fournir par le propriétaire, **non inventés ici** :

| Champ                                                                                                                              | Où il apparaît              |
| ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| [RAISON SOCIALE]                                                                                                                   | 01, 02, 03                  |
| [FORME JURIDIQUE]                                                                                                                  | 01, 02                      |
| [N° RCCM]                                                                                                                          | 01, 02, 03                  |
| [N° NIU] (NIF)                                                                                                                     | 01, 02, 03                  |
| [ADRESSE COMPLÈTE DU SIÈGE, Cameroun]                                                                                              | 01, 02, 03                  |
| [NOM, FONCTION du dirigeant], pièce d'identité                                                                                     | 01, 02, 03                  |
| [TÉLÉPHONE] de la société                                                                                                          | 02                          |
| [ADRESSE À OUAGADOUGOU] et [NOM DU REPRÉSENTANT AU BURKINA]                                                                        | 01, 02, 03                  |
| [DATE] de lancement commercial                                                                                                     | 02                          |
| Adresse de contact dédiée (privacy@attabl.com, publiée dans la politique : vérifier qu'elle reçoit bien le courrier)               | 01                          |
| Délégué à la protection des données (nom ou "non désigné")                                                                         | 01, 02, 03                  |
| [ADRESSE DE L'AUTORITÉ] (APDP), [ADRESSE DE LA CIL ou de l'ARCOD], [ADRESSE DE L'ANSICE] : toutes introuvables en ligne            | 02, 03, 05                  |
| Durée de conservation des pièces comptables (avec l'expert-comptable) ; les autres durées sont décidées et codées (`retention.ts`) | 01, 02, 03                  |
| Régions réelles : Resend, Sentry du site web (les autres sont lues dans le dépôt)                                                  | 04 (et reportées en 02, 03) |
| Confirmation du chiffrement au repos et des sauvegardes (formule Supabase, durée)                                                  | 01                          |
| Lieu, date et signature de chaque lettre et déclaration                                                                            | 02, 03                      |

## 5. Ce qu'un assistant ne peut PAS faire

- **Signer** les lettres et les déclarations sur l'honneur (signature et cachet du représentant légal).
- **Déposer** : le dépôt se fait avec l'identité du dirigeant ou de son représentant légal, en main propre, par courrier recommandé ou par voie électronique si la CIL en ouvre une.
- **Payer** une redevance éventuelle, auprès d'un organisme public.
- **Accepter ou signer les DPA** chez les prestataires (action contractuelle au nom de la société, avec ses accès).
- **Obtenir les informations introuvables** : adresses, formulaire, barème, délais, et contacter les autorités.
- **Valider juridiquement** : territorialité, qualification responsable ou sous-traitant, régime exact sous le décret camerounais.

## 6. Liste de contrôle

- [ ] Tous les crochets complétés dans 01, 02, 03, 04
- [ ] DPA acceptés et copies PDF datées archivées (Supabase, Vercel, Resend, Sentry, Upstash, Stripe, Cloudflare, GitHub, Anthropic)
- [ ] Régions Resend et Sentry (site web) relevées
- [x] Politique de confidentialité corrigée (4 décembre 2026, à republier par la fusion de la PR)
- [x] Durées de conservation décidées et codées (reste : pièces comptables)
- [ ] Dossier Tchad (05) : coordonnées de l'ANSICE obtenues, ou décision de ne pas servir le Tchad
- [ ] Relecture par un juriste camerounais (02) et burkinabè (03)
- [ ] Contact pris avec la CIL : adresse, formulaire, redevance, délai
- [ ] Dossier CIL déposé, récépissé obtenu
- [ ] Dossier Cameroun envoyé en recommandé (APDP et MINPOSTEL), accusés archivés
- [x] Conditions d'utilisation : clause de sous-traitance (article 10). Reste : information du convive sur l'hébergement à l'étranger, par le restaurant
- [x] Procédure de violation de données écrite (`docs/legal/PROCEDURE-VIOLATION-DONNEES.md`) ; reste à noter les contacts des autorités et à faire un exercice
- [ ] Veille sur l'ouverture effective de l'APDP

## 7. Résumé des sources

- Burkina, loi 001-2021/AN (texte intégral lu) : https://assembleenationale.bf/storage/Loi/kDsWHXOTUCQFVESChh8BlBdiZnCrdTsOpXe1rzmH.pdf
- CIL, déclaration préalable : https://cil.bf/?page_id=982
- Cameroun : DLA Piper (19/03/2026) https://www.dlapiperdataprotection.com/?c=CM&t=law ; Techhive Advisory (04/02/2025) https://techhiveadvisory.africa/insights/operationalising-cameroons-data-protection-law-a-review-of-key-provisions-and-impacts ; Droit Médias Finance https://droitmediasfinance.com/index.php/actualites/droit-tech-fintech/1297-cameroun-la-loi-sur-la-protection-des-donnees-a-caractere-personnel-entre-en-vigueur-ce-23-juin-2026 ; CIO Mag https://cio-mag.com/protection-des-donnees-au-cameroun-la-course-contre-la-montre-avant-juin-2026/

## 8. Fichiers

- `00-LISEZ-MOI.md` (ce fichier), `01-registre-des-traitements.md`, `02-declaration-cameroun.md`, `03-declaration-burkina-cil.md`, `04-sous-traitants.md`, `05-declaration-tchad.md`.
- Versions Word (.docx) : régénérées avec `pandoc 0X-nom.md -o 0X-nom.docx` (voir la liste ci-dessus).
