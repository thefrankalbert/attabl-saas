# Urgence : le compte super administrateur est peut-être compromis

Ce guide est écrit pour le propriétaire d'ATTABL, sans connaissances techniques
particulières. Il dit quoi faire, dans quel ordre, avec les requêtes exactes à
copier. Lisez-le une fois à froid, avant d'en avoir besoin.

## Quand l'utiliser

- Vous avez perdu votre téléphone, ou on vous l'a volé.
- Vous voyez dans la console plateforme une action que vous n'avez pas faite
  (restaurant suspendu, compte bloqué, domaine changé).
- Vous avez reçu un e-mail de nouvelle connexion que vous ne reconnaissez pas.
- Vous avez tapé votre mot de passe sur un site douteux.

Dans le doute, coupez d'abord (section 2). Remettre en service prend dix minutes.
Laisser un accès ouvert une nuit peut coûter bien plus.

## 1. La règle d'or : jamais par l'interface d'ATTABL

Pour couper l'accès, changer le mot de passe ou retirer des sessions, **n'utilisez
jamais l'application ATTABL elle-même**. Passez par le tableau de bord Supabase ou
par la clé de service.

Pourquoi :

- L'interface ATTABL suppose que la personne connectée est vous. Si quelqu'un
  d'autre a une session ouverte, c'est lui qui verrait vos écrans.
- Changer le mot de passe ou l'adresse e-mail depuis l'application exige le code
  de l'application d'authentification (le serveur Supabase refuse sinon, avec
  l'erreur `insufficient_aal`). Si vous n'avez plus votre téléphone, l'interface
  vous bloque donc vous aussi.
- La clé de service et le tableau de bord ne dépendent d'aucune session : ils
  coupent tout de suite, quoi qu'il arrive.

Où taper les requêtes SQL : tableau de bord Supabase, projet
`nqufpobuozrzwpeijkxt`, menu **SQL Editor**. Il agit avec les droits du
propriétaire de la base, c'est ce qu'il faut ici.

## 2. Couper l'accès (5 minutes)

Remplacez `ADRESSE_DU_COMPTE` par l'adresse e-mail du compte à couper.

**Étape 1. Retrouver l'identifiant du compte**

```sql
select id, email from auth.users where email = 'ADRESSE_DU_COMPTE';
```

Notez la valeur de `id` (une suite de lettres et de chiffres). Dans les requêtes
suivantes, elle remplace `ID_DU_COMPTE`.

**Étape 2. Retirer les droits de plateforme**

```sql
update public.admin_users
   set is_active = false,
       banned_at = now(),
       ban_reason = 'urgence'
 where user_id = 'ID_DU_COMPTE'
   and deleted_at is null;
```

Cette requête fait la même chose que le bouton "Bloquer" de la console : la
ligne reste en base, mais plus aucun droit n'en découle. Pour une suppression
douce à la place (le compte disparaît des listes), ajoutez
`deleted_at = now()` dans le `set`.

**Étape 3. Fermer toutes les sessions ouvertes**

```sql
select public.revoke_user_sessions('ID_DU_COMPTE');
```

Le chiffre rendu est le nombre de sessions fermées. Vérifiez tout de suite qu'il
n'en reste aucune :

```sql
select count(*) from auth.sessions where user_id = 'ID_DU_COMPTE';
```

Si le résultat n'est pas `0`, **refaites la fermeture des sessions** (la requête
`revoke_user_sessions` ci-dessus) jusqu'à obtenir `0`. Attention, ce que cette
étape ne fait pas :

- le mot de passe et le code d'authentification ne sont pas touchés : quelqu'un
  qui connaît le mot de passe **peut se reconnecter** (sans aucun droit de
  plateforme, grâce à l'étape 2, mais il peut le faire) ;
- le jeton d'accès déjà émis reste valable **jusqu'à 1 heure** pour les appels
  directs à la base. L'étape 2 retire ses droits dans l'application, mais
  l'heure de grâce ne se raccourcit pas : c'est une raison de plus de passer à
  l'étape 4 sans attendre.

**Étape 4. Changer le mot de passe et bloquer la connexion (OBLIGATOIRE)**

Ne vous arrêtez pas à l'étape 3. Faites tout de suite la section 3 : nouveau
mot de passe, et blocage de la connexion côté Supabase Auth (`ban_duration`)
le temps de comprendre ce qui s'est passé.

**Étape 5. Vérifier**

```sql
select is_active, banned_at, deleted_at, is_super_admin
  from public.admin_users where user_id = 'ID_DU_COMPTE';

select count(*) from auth.sessions where user_id = 'ID_DU_COMPTE';
```

Attendu : `is_active` à `false`, `banned_at` renseigné, et `0` session.

## 3. Changer le mot de passe, sans passer par l'application

Cette section est **obligatoire** dès que le mot de passe a pu fuiter, et dans le
doute (voir l'étape 4 de la section 2).

Ne cliquez pas sur "Mot de passe oublié" dans ATTABL : le lien ouvre une session
qui ne vaut qu'un mot de passe, et Supabase refuse alors de changer le mot de
passe d'un compte qui a un code d'authentification.

Deux façons correctes :

- **Tableau de bord Supabase** : Authentication, Users, ouvrez le compte, puis
  utilisez l'action de réinitialisation du mot de passe proposée à cet endroit.
- **Clé de service** (si le tableau de bord ne propose pas l'action) : depuis
  votre terminal, sans coller la clé dans une conversation ni un fichier.

```bash
read -s CLE_SERVICE        # collez la clé de service, elle ne s'affiche pas
curl -X PUT "https://nqufpobuozrzwpeijkxt.supabase.co/auth/v1/admin/users/ID_DU_COMPTE" \
  -H "apikey: $CLE_SERVICE" -H "Authorization: Bearer $CLE_SERVICE" \
  -H "Content-Type: application/json" \
  -d '{"password":"NOUVEAU_MOT_DE_PASSE_LONG_ET_UNIQUE"}'
unset CLE_SERVICE
```

Le même appel avec `{"ban_duration":"876000h"}` bloque aussi le compte côté
Supabase Auth (aucune connexion ni aucun rafraîchissement de session).
Pour le lever : `{"ban_duration":"none"}`.

Si vous pensez que la clé de service a pu fuiter, faites-la tourner (Project
Settings, API) et mettez la nouvelle valeur dans Vercel. C'est une autre urgence,
à traiter tout de suite après.

## 4. Facteur perdu (téléphone perdu ou changé)

Sans le code, vous ne pouvez plus ouvrir la console. Il faut retirer l'ancien
facteur, en créer un nouveau, puis **l'approuver à la main**. Cette dernière
étape est voulue : un facteur ajouté par quelqu'un d'autre ne donne aucun droit.

Piège à connaître : supprimer un facteur par une requête SQL ne referme **pas**
les sessions déjà ouvertes, et un compte sans facteur peut en enregistrer un
nouveau sans code. Quelqu'un qui aurait une session ouverte pourrait donc
enregistrer son propre facteur pendant que vous faites la procédure. C'est
pourquoi la fermeture des sessions vient **en premier**, et **encore à la fin**.

1. **Fermez toutes les sessions (obligatoire, même sans soupçon de vol)** :

   ```sql
   select public.revoke_user_sessions('ID_DU_COMPTE');
   ```

2. Retirez l'ancien facteur. Préférez le tableau de bord Supabase : Authentication,
   Users, votre compte, puis la suppression de ses facteurs d'authentification
   (action "Remove MFA factors" ou équivalent). En secours, en SQL :

   ```sql
   delete from auth.mfa_factors where user_id = 'ID_DU_COMPTE';
   delete from private.super_admin_facteurs_approuves where user_id = 'ID_DU_COMPTE';
   ```

3. Si vous aviez coupé l'accès (section 2), changé le mot de passe (section 3),
   remettez le compte en service (section 6).
4. Connectez-vous à ATTABL avec le mot de passe. La page "Protégez la console"
   vous propose d'activer la double authentification : scannez le QR code avec la
   nouvelle application et tapez le code.
5. À ce stade, la console vous refuse encore (page "accès non autorisé") : c'est
   normal, le nouveau facteur n'est pas approuvé. **Approuvez-le par son
   identifiant, jamais "tous les facteurs du compte"**, exactement comme en
   section 5 :

   ```sql
   select id, factor_type, friendly_name, status, created_at
     from auth.mfa_factors where user_id = 'ID_DU_COMPTE' order by created_at;
   ```

   Attendu : **une seule ligne**, créée il y a quelques minutes, de type `totp`.
   S'il y en a plusieurs ou une que vous ne reconnaissez pas, arrêtez-vous :
   quelqu'un d'autre a enregistré un facteur. Recommencez à l'étape 1, puis
   supprimez ses facteurs. Sinon, approuvez celle-là :

   ```sql
   insert into private.super_admin_facteurs_approuves (factor_id, user_id, approuve_le)
   values ('ID_DU_FACTEUR', 'ID_DU_COMPTE', now());
   ```

6. **Fermez à nouveau toutes les sessions** (étape 1 : même requête), puis
   reconnectez-vous : seule votre nouvelle session existe.

La table `private.super_admin_facteurs_approuves` est créée par la migration
`20261205210000`. Elle n'est lisible ni par l'application publique ni par les
utilisateurs : seul l'éditeur SQL du tableau de bord (rôle `postgres`) y accède.
La clé de service n'y a pas accès.

## 5. Ajouter volontairement un facteur (clé d'accès, passkey, second téléphone)

Tout nouveau facteur vérifié sur le compte de plateforme est **refusé tant qu'il
n'est pas approuvé en SQL**. C'est le prix de la protection : un attaquant qui
connaîtrait le mot de passe et réussirait à enregistrer son propre facteur
n'obtiendrait rien.

1. Ajoutez le facteur normalement (activation de la double authentification).
2. Trouvez son identifiant :

   ```sql
   select id, factor_type, friendly_name, status, created_at
     from auth.mfa_factors where user_id = 'ID_DU_COMPTE' order by created_at;
   ```

3. Approuvez-le en vérifiant que la ligne est bien celle que vous venez de créer
   (date, type) :

   ```sql
   insert into private.super_admin_facteurs_approuves (factor_id, user_id, approuve_le)
   values ('ID_DU_FACTEUR', 'ID_DU_COMPTE', now());
   ```

Pour retirer un facteur approuvé que vous ne voulez plus :

```sql
delete from private.super_admin_facteurs_approuves where factor_id = 'ID_DU_FACTEUR';
```

Note : l'interface ATTABL ne sait pas encore saisir un code de clé d'accès. La
preuve récente (section 7) se renouvelle avec le code de l'application
d'authentification : gardez-en toujours une.

## 6. Remise en service

Une fois la cause réglée (mot de passe changé, facteur remplacé, sessions
fermées) :

```sql
update public.admin_users
   set is_active = true,
       banned_at = null, banned_by = null, ban_reason = null,
       deleted_at = null, deleted_by = null
 where user_id = 'ID_DU_COMPTE'
   and (banned_at is not null or deleted_at is not null);
```

Cette requête remet en service aussi bien un compte bloqué qu'un compte supprimé en
douceur. Vérifiez qu'elle a touché la ligne (le client SQL affiche `UPDATE 1`, ou
plus si le compte a plusieurs lignes). Si vous aviez utilisé `ban_duration` côté Supabase Auth,
levez-le avec `{"ban_duration":"none"}` (section 3).

Puis reconnectez-vous normalement et vérifiez que la console s'ouvre.

## 7. Budget de codes saturé ("Trop d'essais")

Pour que personne ne puisse deviner un code, le nombre d'essais est limité. Côté
Supabase, c'est 15 essais par minute et par adresse IP. ATTABL peut y ajouter ses
propres limites selon la version déployée : leur détail est dans la description
de la PR des limites de connexion, pas ici.

Si vous voyez "Trop d'essais" alors que c'est bien vous :

1. Attendez la fin de la fenêtre indiquée. C'est la voie normale.
2. Ne multipliez pas les essais : chaque code faux repousse l'échéance.
3. Si l'urgence ne peut pas attendre, demandez à un développeur de remettre à zéro
   les compteurs dans la console Upstash (les clés portent le nom du limiteur,
   voir `src/lib/rate-limit.ts`).

### Combien de temps vaut votre dernier code

Le dernier code TOTP saisi doit avoir moins de **12 heures** pour : la console
plateforme, les retours bêta, le Command Center et l'entrée dans un restaurant en
mode plateforme (propriétaire virtuel).

Il doit avoir moins de **15 minutes** pour toutes les écritures de la console
plateforme : suspendre ou réactiver un restaurant, le supprimer ou le restaurer,
changer son domaine, bloquer ou débloquer un compte, le supprimer ou le restaurer,
et changer le numéro de support. En propriétaire virtuel, **seule la remise à zéro
des données d'un restaurant** exige ces 15 minutes : les autres gestes (équipe,
moyens de paiement, réglages) restent à 12 heures. Entrer dans un restaurant
(`actionImpersonateTenant`) reste aussi à 12 heures : l'adresse directe
`/sites/<slug>/admin` le permet de toute façon.

Quand le code est trop ancien, vous le voyez ainsi :

- sur la console, les retours bêta, le Command Center et la remise à zéro : une
  boîte de dialogue demande un nouveau code, puis le geste est rejoué ;
- en ouvrant une page : vous êtes renvoyé vers la page du code, puis ramené là
  où vous alliez ;
- sur les autres écrans d'un restaurant : un message "Pour votre sécurité,
  confirmez à nouveau votre code : rechargez la page". Au rechargement, la page
  vous renvoie vers la saisie du code.

## 8. Limite connue : le cookie de session n'est pas "httpOnly"

Le cookie de session Supabase (partagé entre `attabl.com` et tous les
sous-domaines des restaurants, `.attabl.com`) **n'est pas protégé contre la
lecture par un script de la page**. Ce n'est pas un oubli : la bibliothèque
`@supabase/ssr` doit le lire dans le navigateur, et le partage de session entre
sous-domaines l'impose. Si un pirate parvenait à exécuter du code dans une page
d'ATTABL (faille de type XSS), il pourrait donc lire ce cookie.

Ce que nous ne pouvons pas faire : le passer en `httpOnly` sans casser la
connexion de tous les restaurants.

Ce qui limite les dégâts :

- une politique de sécurité de contenu (CSP) avec nonce, qui bloque l'exécution de
  scripts non prévus ;
- le dernier code TOTP doit dater de moins de 12 heures sur tout le périmètre
  plateforme, y compris l'accès en propriétaire virtuel : un cookie volé devient
  inutilisable au plus tard 12 heures après votre dernier code ;
- 15 minutes seulement pour les écritures de la console (liste en section 7) et
  pour la remise à zéro d'un restaurant : un cookie volé n'y arrive pas sans un
  code frais, que le voleur n'a pas. **En propriétaire virtuel, les autres gestes
  restent possibles pendant les 12 heures** (équipe, paiement, réglages) : c'est
  la limite de cette protection, d'où l'intérêt de couper vite (section 2) ;
- un facteur ajouté par un voleur ne donne aucun droit (section 5) ;
- la durée maximale et l'inactivité de session se règlent au tableau de bord
  Supabase (Authentication, Sessions) : activez-les, c'est la dernière ceinture.

En cas de doute sur une session volée : section 2, étapes 3 et 4 (fermer toutes
les sessions, changer le mot de passe).

## 9. Comportements voulus à connaître

- **Facteur non approuvé = accès refusé partout.** Un compte de plateforme dont un
  facteur vérifié n'est pas dans la liste des facteurs approuvés est refusé (page
  "accès non autorisé"), même avec un code valide. Si ce compte est aussi
  propriétaire d'un restaurant, il perd aussi la page `/admin/tenants` : c'est
  voulu (la sécurité ferme en cas de doute). Approuvez le facteur (section 5) ou
  supprimez-le pour retrouver l'accès.
- **Une panne de la fonction de contrôle des facteurs ferme aussi l'accès.** Si
  l'application ne peut pas interroger la base, elle refuse plutôt que d'ouvrir.
