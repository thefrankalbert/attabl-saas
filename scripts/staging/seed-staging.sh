#!/usr/bin/env bash
#
# Remplit la base de TEST des previews avec des donnees FACTICES: deux
# restaurants de demonstration (carte, plats, tables) et leurs deux proprietaires.
# Aucune donnee de production. A lancer APRES scripts/staging/charger-base-staging.sh.
#
# MOTS DE PASSE. Rien n'est ecrit dans le depot. Pour chaque proprietaire que
# Supabase Auth ne connait pas encore, le script genere un mot de passe aleatoire,
# cree le compte via l'API d'administration, puis l'AFFICHE UNE SEULE FOIS dans le
# terminal. Il n'est ni enregistre ni journalise: le noter tout de suite. Si un
# compte existe deja, son mot de passe reste inchange (utiliser "Mot de passe
# oublie" sur la page de connexion de la preview, ou le tableau de bord Supabase >
# Authentication > Users > Send password recovery).
#
# Lit dans `.env.staging` (sans le sourcer): STAGING_DATABASE_URL,
# NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY du projet de TEST.
# Aucune de ces valeurs n'est jamais affichee. Meme garde-fou anti-production que
# le chargement (scripts/staging/lib-garde.sh), applique avant toute connexion.
#
# Usage:
#   bash scripts/staging/seed-staging.sh --montrer     (n'ecrit rien)
#   bash scripts/staging/seed-staging.sh --confirmer
#
# Sortie grep-friendly: ^staging: (CHARGE|ECHEC|REFUSE|MONTRE).*
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" 2>/dev/null && pwd)" || { echo "staging: REFUSE - dossier du script introuvable."; exit 2; }
cd "$SCRIPT_DIR/../.." || { echo "staging: REFUSE - racine du depot introuvable."; exit 2; }
# shellcheck source=scripts/staging/lib-garde.sh
[ -f "$SCRIPT_DIR/lib-garde.sh" ] || { echo "staging: REFUSE - lib-garde.sh introuvable a cote du script (lancer depuis un clone complet du depot)."; exit 2; }
source "$SCRIPT_DIR/lib-garde.sh"

USAGE="Usage: bash scripts/staging/seed-staging.sh --montrer|--confirmer"
case "${1:-}" in
  --montrer) MODE="montrer" ;;
  --confirmer) MODE="appliquer" ;;
  *) echo "$USAGE" >&2; exit 2 ;;
esac
[ $# -eq 1 ] || { echo "$USAGE" >&2; exit 2; }

refuse() { echo "staging: REFUSE - $1"; exit 2; }
echec() { echo "staging: ECHEC - $1"; exit 4; }

[ -f .env.staging ] || refuse ".env.staging introuvable (copier .env.staging.example)"
URL="$(extract_env .env.staging STAGING_DATABASE_URL)"
API="$(extract_env .env.staging NEXT_PUBLIC_SUPABASE_URL)"
CLE="$(extract_env .env.staging SUPABASE_SERVICE_ROLE_KEY)"
[ -n "$URL" ] || refuse "STAGING_DATABASE_URL absente dans .env.staging"
[ -n "$API" ] || refuse "NEXT_PUBLIC_SUPABASE_URL absente dans .env.staging"
[ -n "$CLE" ] || refuse "SUPABASE_SERVICE_ROLE_KEY absente dans .env.staging"
case "$URL" in
  postgres://*|postgresql://*) ;;
  *) refuse "STAGING_DATABASE_URL n'est pas une URL postgresql://" ;;
esac

# --- Garde-fou anti-production (AVANT toute connexion) -----------------------
garde_anti_production "$URL" "$API"
# Coherence: l'API et la base doivent etre le MEME projet de test. Sinon on
# creerait des comptes dans un projet et des restaurants dans un autre.
API_REF="$(normaliser "$API" | sed -nE 's#^https://([a-z0-9]+)\.supabase\.co/?$#\1#p')"
[ -n "$API_REF" ] || refuse "NEXT_PUBLIC_SUPABASE_URL doit etre de la forme https://<ref>.supabase.co (verification de coherence impossible sinon)."
case "$(normaliser "$URL")" in
  *"$API_REF"*) ;;
  *) refuse "NEXT_PUBLIC_SUPABASE_URL et STAGING_DATABASE_URL ne designent pas le meme projet." ;;
esac

command -v psql >/dev/null 2>&1 || refuse "psql introuvable"
# Supprime les PG* herites et retire le mot de passe de la ligne de commande de psql.
preparer_cible "$URL"
command -v curl >/dev/null 2>&1 || refuse "curl introuvable"
command -v openssl >/dev/null 2>&1 || refuse "openssl introuvable"

MOTDEPASSE_BASE="$(printf '%s' "$URL" | sed -nE 's#^[a-z]+://[^:]+:([^@]*)@.*#\1#p')"
HOTE="$(printf '%s' "$URL" | sed -E 's#.*@([^:/?]+).*#\1#')"
case "$HOTE" in
  *@*|*:*|*/*|"$URL"|"") HOTE_AFFICHE="(hote masque)"; HOTE="" ;;
  *) HOTE_AFFICHE="$HOTE" ;;
esac
nettoyer() {
  local t
  t="$(cat)"
  t="${t//"$URL"/(url)}"
  t="${t//"$PG_URL"/(url)}"
  if [ -n "$MOTDEPASSE_BASE" ]; then t="${t//"$MOTDEPASSE_BASE"/(secret)}"; fi
  if [ -n "$HOTE" ]; then t="${t//"$HOTE"/(hote)}"; fi
  printf '%s\n' "$t"
}

NOUVEAUX=()   # lignes "email|mot de passe": gardees en memoire seulement, jamais sur disque
AFFICHES=0
afficher_comptes() {
  [ ${#NOUVEAUX[@]} -gt 0 ] || return 0
  echo
  echo "Comptes proprietaires crees. Mot de passe affiche UNE SEULE FOIS, a noter maintenant:"
  local n
  for n in "${NOUVEAUX[@]}"; do echo "  ${n%%|*}  /  ${n#*|}"; done
  echo
  AFFICHES=1
}
LOGDIR="$(mktemp -d)"
# A la sortie, meme sur echec: les mots de passe des comptes DEJA crees sont
# affiches (sinon ils seraient perdus et la relance dirait "existe deja").
sortie_finale() { rm -rf "$LOGDIR"; if [ "$AFFICHES" -eq 0 ]; then afficher_comptes; fi; }
trap sortie_finale EXIT
sql() { psql_cible -X -A -t -q -c "$1" 2>"$LOGDIR/sql.err"; }

sql "select 1;" >/dev/null || { echo "staging: ECHEC - connexion impossible (hote et secret masques):"; tail -3 "$LOGDIR/sql.err" | nettoyer | sed 's/^/  /'; exit 3; }
[ "$(sql "select to_regclass('public.tenants') is not null;")" = "t" ] \
  || refuse "le schema n'est pas charge (public.tenants absent). Lancer d'abord scripts/staging/charger-base-staging.sh."

# Temoin ultime: la base ne doit contenir que des restaurants staging-*.
refuser_si_tenant_hors_staging

COMPTES=("proprietaire.bistro@example.com|Awa Test" "proprietaire.grill@example.com|Moussa Test")
echo "Base: $HOTE_AFFICHE"
if [ "$MODE" = "montrer" ]; then
  for c in "${COMPTES[@]}"; do
    email="${c%%|*}"
    existe="$(sql "select count(*) from auth.users where email = '$email';")"
    if [ "$existe" = "0" ]; then etat="a creer (mot de passe genere)"; else etat="existe deja (mot de passe inchange)"; fi
    echo "  compte $email: $etat"
  done
  echo "staging: MONTRE - rien ecrit (2 restaurants factices: staging-bistro, staging-grill)"
  exit 0
fi

# Cree un compte via l'API d'administration. La cle de service et le corps (mot de
# passe compris) passent par l'entree standard, jamais par la ligne de commande
# (visible avec `ps`).
creer_compte() { # email nom mot_de_passe
  local code
  code="$(
    {
      printf 'url = "%s/auth/v1/admin/users"\n' "${API%/}"
      printf 'header = "apikey: %s"\n' "$CLE"
      printf 'header = "Authorization: Bearer %s"\n' "$CLE"
      printf 'header = "Content-Type: application/json"\n'
      printf 'data = "{\\"email\\":\\"%s\\",\\"password\\":\\"%s\\",\\"email_confirm\\":true,\\"user_metadata\\":{\\"full_name\\":\\"%s\\"}}"\n' "$1" "$3" "$2"
    } | curl -sS -K - -o "$LOGDIR/api.out" -w '%{http_code}' 2>"$LOGDIR/api.err"
  )" || true
  case "$code" in
    200|201) return 0 ;;
    *) echo "  l'API d'administration a repondu HTTP ${code:-?} pour $1"; return 1 ;;
  esac
}

IDS=()
for c in "${COMPTES[@]}"; do
  email="${c%%|*}"; nom="${c##*|}"
  id="$(sql "select id from auth.users where email = '$email';")"
  if [ -z "$id" ]; then
    # Majuscule + minuscule + chiffre + symbole garantis, 18 caracteres aleatoires.
    mdp="Aa1-$(openssl rand -base64 24 | tr -d '/+=\n' | cut -c1-18)"
    creer_compte "$email" "$nom" "$mdp" || echec "creation du compte $email impossible (cle de service du projet de TEST ?)."
    id="$(sql "select id from auth.users where email = '$email';")"
    [ -n "$id" ] || echec "le compte $email n'apparait pas dans auth.users apres sa creation."
    NOUVEAUX+=("$email|$mdp")
  fi
  IDS+=("$id")
done

if ! psql_cible -X -q -1 -v ON_ERROR_STOP=1 -v proprio_bistro="${IDS[0]}" -v proprio_grill="${IDS[1]}" \
     -f scripts/staging/seed-staging.sql >/dev/null 2>"$LOGDIR/seed.err"; then
  echo "staging: ECHEC - le seed SQL a echoue et a ete annule. Message (hote masque):"
  tail -5 "$LOGDIR/seed.err" | nettoyer | sed 's/^/  /'
  exit 4
fi

afficher_comptes
echo "staging: CHARGE - 2 restaurants factices (staging-bistro, staging-grill) sur $HOTE_AFFICHE; ${#NOUVEAUX[@]} compte(s) cree(s)"
