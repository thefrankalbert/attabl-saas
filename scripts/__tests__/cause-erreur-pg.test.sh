#!/usr/bin/env bash
#
# Preuve que les erreurs de psql et pg_dump n'atteignent jamais le journal
# PUBLIC d'un run (ni une issue) en clair: seule une cause classee en sort.
#
# LE DEFAUT VERROUILLE ICI, mesure le 19/12/2026: psql et pg_dump recopient
# dans leur message d'erreur des morceaux de l'URL de connexion, mot de passe
# compris quand il contient %, / ou @. Le depot est public: sauvegarder.sh
# laissait pg_dump ecrire son erreur dans le journal du run.
#
# Execution: bash scripts/__tests__/cause-erreur-pg.test.sh
set -uo pipefail
RACINE="$(cd "$(dirname "$0")/../.." && pwd)"
# shellcheck source=scripts/sauvegarde/lib.sh
. "$RACINE/scripts/sauvegarde/lib.sh"
BAC="$(mktemp -d)"
trap 'rm -rf "$BAC"' EXIT

echecs=0
verifier() { # nom; s'appelle juste apres la condition, dont il lit le code
  if [ "$?" -eq 0 ]; then echo "ok - $1"; else echo "ECHEC - $1"; echecs=$((echecs + 1)); fi
}

classe() { # erreur brute -> cause
  printf '%s\n' "$1" > "$BAC/err"
  cause_erreur_pg "$BAC/err"
}

[[ "$(classe 'psql: error: could not translate host name "db.x.supabase.co" to address')" == *"ne repond pas"* ]]
verifier "hote introuvable: base injoignable"
[[ "$(classe 'connection to server at "1.2.3.4", port 5432 failed: Connection refused')" == *"ne repond pas"* ]]
verifier "connexion refusee: base injoignable"
[[ "$(classe 'FATAL:  password authentication failed for user "postgres"')" == *"acces refuse"* ]]
verifier "mot de passe refuse: acces refuse"
[[ "$(classe 'FATAL:  Tenant or user not found')" == *"acces refuse"* ]]
verifier "pooler sans projet: acces refuse"
[[ "$(classe 'psql: error: invalid integer value "FauxMdp@hote" for connection option "port"')" == *"illisible"* ]]
verifier "URL mal formee: adresse illisible"
[[ "$(classe 'psql:<stdin>:12: ERROR:  relation "public.cron_heartbeats" does not exist')" == *"requete echoue"* ]]
verifier "erreur SQL: requete en echec"
[[ "$(classe 'psql: error: invalid percent-encoded token: "Fx%Se"')" == *"illisible"* ]]
verifier "mot de passe avec %: adresse illisible"
[[ "$(classe 'FATAL:  database "postgress" does not exist')" == *"acces refuse"* ]]
verifier "base inexistante: acces refuse"
[[ "$(classe 'FATAL:  (ENOTFOUND) tenant/user postgres.abc not found')" == *"acces refuse"* ]]
verifier "pooler Supavisor ENOTFOUND: acces refuse"
[[ "$(classe 'SSL error: certificate verify failed')" == *"SSL"* ]]
verifier "certificat refuse: connexion chiffree"
[[ "$(classe 'FATAL:  Max client connections reached')" == *"saturee"* ]]
verifier "pooler plein: base saturee"
[[ "$(classe 'SSL SYSCALL error: EOF detected. server closed the connection unexpectedly')" == *"ne repond pas"* ]]
verifier "connexion coupee (SSL SYSCALL): base injoignable"
[[ "$(classe 'quelque chose d inattendu')" == *"erreur inconnue"* ]]
verifier "erreur inconnue: texte fixe"

# Aucune cause ne recopie l'erreur brute (temoin: le texte factice ne ressort jamais).
for brut in 'password authentication failed FauxMdp%42' 'invalid port "FauxMdp/x"' 'FauxMdp inconnu'; do
  ! grep -q "FauxMdp" <<<"$(classe "$brut")"
  verifier "jamais l'erreur brute: $brut"
done

# sauvegarder.sh: pg_dump en echec (docker remplace par une doublure) ->
# journal sans mot de passe, cause classee, code 1.
mkdir -p "$BAC/bin" "$BAC/depot/scripts/sauvegarde"
cp "$RACINE/scripts/sauvegarde/sauvegarder.sh" "$RACINE/scripts/sauvegarde/lib.sh" "$BAC/depot/scripts/sauvegarde/"
printf '#!/usr/bin/env bash\necho "pg_dump: error: password authentication failed for user postgres FauxMdp%%42" >&2\nexit 1\n' > "$BAC/bin/docker"
chmod +x "$BAC/bin/docker"
SORTIE="$(cd "$BAC/depot" && PATH="$BAC/bin:$PATH" BACKUP_DB_URL=postgres://faux PG_IMAGE=faux \
  bash scripts/sauvegarde/sauvegarder.sh 2>&1)"
CODE=$?
[ "$CODE" -eq 1 ]
verifier "sauvegarder.sh: echec de pg_dump = code 1"
! grep -q "FauxMdp" <<<"$SORTIE"
verifier "sauvegarder.sh: le mot de passe n'atteint pas le journal"
grep -q "acces refuse" <<<"$SORTIE"
verifier "sauvegarder.sh: cause classee dans le journal"

if [ "$echecs" -gt 0 ]; then echo "cause-erreur-pg: $echecs echec(s)"; exit 1; fi
echo "cause-erreur-pg: OK"
