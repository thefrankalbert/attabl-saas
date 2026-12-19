#!/usr/bin/env bash
# Fonctions pures (sans base) de la sauvegarde, testees par
# scripts/__tests__/sauvegarde-comptages.test.sh,
# scripts/__tests__/cause-erreur-pg.test.sh et
# scripts/__tests__/signaler-reessai.test.sh.

# Lit sur stdin la sortie de `pg_restore --data-only -f -` et ecrit
# "schema.table N" pour chaque bloc COPY. En format COPY texte, un saut de
# ligne dans une valeur est echappe (\n): une ligne = une rangee, donc le
# compte vient de la sauvegarde elle-meme, dans son propre instantane, sans
# course avec la base vivante.
comptages_depuis_copy() {
  awk '
    /^COPY [^ ]+ / { table = $2; gsub(/"/, "", table); n = 0; dedans = 1; next }
    dedans && $0 == "\\." { print table, n; dedans = 0; next }
    dedans { n++ }
  ' | sort
}

# comparer_comptages ATTENDU OBTENU: les deux fichiers "schema.table N".
# Sortie 0 seulement si chaque table attendue existe dans OBTENU avec
# exactement le meme nombre. Un fichier attendu vide est un echec: une
# sauvegarde sans aucune donnee ne prouve rien.
comparer_comptages() {
  local attendu=$1 obtenu=$2 ecarts=0 table n m
  if [ ! -s "$attendu" ]; then
    echo "ECART: aucune table attendue (sauvegarde vide ?)"
    return 1
  fi
  while read -r table n; do
    m=$(awk -v t="$table" '$1 == t { print $2 }' "$obtenu")
    if [ "$m" != "$n" ]; then
      echo "ECART: $table attendu=$n obtenu=${m:-absente}"
      ecarts=$((ecarts + 1))
    fi
  done < "$attendu"
  [ "$ecarts" -eq 0 ]
}

# cause_erreur_pg FICHIER: lit l'erreur brute de psql/pg_dump et ecrit une
# cause en texte FIXE. Le depot est PUBLIC: l'erreur brute ne doit jamais
# finir dans une issue ni dans le journal d'un run, car elle peut contenir des
# morceaux du mot de passe (mesure le 19/12: un mot de passe avec %, / ou @
# ressort en clair ou en partie).
cause_erreur_pg() {
  local f=$1
  if grep -qiE 'password authentication failed|no password supplied|tenant or user not found|tenant/user .* not found|(database|role) "[^"]*" does not exist' "$f"; then
    echo "acces refuse a la base (mot de passe, utilisateur, base ou projet) : verifier le secret BACKUP_DB_URL."
  elif grep -qiE 'invalid (uri|integer|port)|missing "=" after|invalid connection option|percent-encoded' "$f"; then
    echo "adresse de connexion illisible : verifier le format du secret BACKUP_DB_URL."
  elif grep -qiE 'certificate|does not support ssl|sslmode|ssl negotiation' "$f"; then
    echo "connexion chiffree refusee (SSL ou certificat) : verifier les parametres de connexion du secret BACKUP_DB_URL."
  elif grep -qiE 'max client connections|too many (clients|connections)|remaining connection slots' "$f"; then
    echo "la base est saturee (trop de connexions ouvertes). Verifier le tableau de bord Supabase."
  elif grep -qiE 'could not translate host name|connection refused|timeout expired|could not connect|network is unreachable|no route to host|server closed the connection' "$f"; then
    echo "la base de production ne repond pas (serveur injoignable, ou secret BACKUP_DB_URL mal forme). Verifier le tableau de bord Supabase et https://status.supabase.com."
  elif grep -qE '(^|: )ERROR:' "$f"; then
    echo "la base repond mais la requete echoue (schema modifie par une migration ?)."
  else
    echo "erreur inconnue : relancer a la main et verifier la base et le secret BACKUP_DB_URL."
  fi
}

# gh_reessai ARGS...: lance `gh ARGS...`, 4 essais au plus (pauses de
# ALERTE_PAUSE_S x 1, 2, 3 secondes, 15 par defaut). GitHub repond parfois 503
# (mesure le 19/12/2026 sur veille-taches): sans reessai, la veille mourait
# avant d'alerter. Un 5xx recu APRES une ecriture reussie peut doubler un
# commentaire ou une issue: une alerte en double vaut mieux qu'une alerte perdue.
# Les refus definitifs (401, 403, 422) sont reessayes aussi: 90 s perdues, sans danger.
gh_reessai() {
  local essai pause="${ALERTE_PAUSE_S:-15}"
  for essai in 1 2 3 4; do
    if gh "$@"; then return 0; fi
    [ "$essai" -lt 4 ] && sleep $((pause * essai))
  done
  echo "alerte: GitHub injoignable apres 4 essais" >&2
  return 1
}
