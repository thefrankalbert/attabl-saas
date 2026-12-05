#!/usr/bin/env bash
# Verrouille les garde-fous de scripts/staging/seed-staging.sh: refus ABSOLU sur la
# production (avant tout appel reseau ou SQL), coherence API/base, mot de passe
# genere affiche une seule fois et jamais l'URL ni la cle de service.
# Faux `psql` et faux `curl`: aucune base, aucun serveur n'est jamais contacte.
# Sortie: ^seed-staging: N/N passed
set -euo pipefail
cd "$(dirname "$0")/../.."

sandbox="$(mktemp -d)"
trap 'rm -rf "$sandbox"' EXIT
mkdir -p "$sandbox/scripts/staging" "$sandbox/bin"
cp scripts/staging/seed-staging.sh scripts/staging/lib-garde.sh scripts/staging/seed-staging.sql "$sandbox/scripts/staging/"

cat > "$sandbox/bin/psql" <<'STUB'
#!/usr/bin/env bash
echo "$*" >> "$CALLS"
env | grep '^PG' >> "$SANDBOX/env.log" || true
if [ -n "${STUB_FAIL_SEED:-}" ] && [[ "$*" == *"-f scripts/staging/seed-staging.sql"* ]]; then echo "ERROR: boom" >&2; exit 1; fi
case "$*" in
  *"not like 'staging-%'"*) echo "${STUB_AUTRES:-0}" ;;
  *"to_regclass('public.tenants')"*) echo "${STUB_TENANTS:-t}" ;;
  *"count(*) from auth.users"*) [ "${STUB_EXISTE:-0}" = 1 ] && echo 1 || echo 0 ;;
  *"id from auth.users"*)
    email="$(printf '%s' "$*" | sed -E "s/.*email = '([^']*)'.*/\1/")"
    if [ "${STUB_EXISTE:-0}" = 1 ] || { [ -e "$SANDBOX/cree" ] && grep -q "$email" "$SANDBOX/cree"; }; then echo "11111111-1111-4111-8111-111111111111"; fi ;;
esac
exit 0
STUB
cat > "$sandbox/bin/curl" <<'STUB'
#!/usr/bin/env bash
echo "curl $*" >> "$CALLS"
cat > "$SANDBOX/curl.stdin.tmp"
cat "$SANDBOX/curl.stdin.tmp" >> "$SANDBOX/curl.stdin"
grep -o '[a-z.]*@example.com' "$SANDBOX/curl.stdin.tmp" >> "$SANDBOX/cree"
printf '%s' "${STUB_HTTP:-200}"
STUB
chmod +x "$sandbox/bin/psql" "$sandbox/bin/curl"
export PATH="$sandbox/bin:$PATH" CALLS="$sandbox/calls.log" SANDBOX="$sandbox"

CLE="cle-de-service-secrete-123"
PWDB="Mdp-Base-42"
HOTE="aws-0-eu-west-1.pooler.supabase.com"
REF="abcdefghijklmnopqrst"
PROD="nqufpobuozrzwpeijkxt"
url_ok="postgresql://postgres.${REF}:${PWDB}@${HOTE}:5432/postgres"

passed=0; total=0; sortie=""; code=0
env_staging() { printf 'STAGING_DATABASE_URL=%s\nNEXT_PUBLIC_SUPABASE_URL=%s\nSUPABASE_SERVICE_ROLE_KEY=%s\n' "$1" "$2" "$CLE" > "$sandbox/.env.staging"; }
lancer() {
  : > "$CALLS"; rm -f "$sandbox/cree" "$sandbox/curl.stdin"
  set +e
  sortie="$(bash "$sandbox/scripts/staging/seed-staging.sh" "$@" 2>&1)"
  code=$?
  set -e
}
verdict() { total=$((total + 1)); if [ "$2" = "0" ]; then passed=$((passed + 1)); echo "ok - $1"; else echo "FAIL - $1"; echo "$sortie" | sed 's/^/    /'; fi; }
rien_appele() { [ ! -s "$CALLS" ]; }
no_fuite() { ! printf '%s' "$sortie" | grep -qE "$CLE|$PWDB|postgresql://"; }

# ---------------------------------------------------------------- production
env_staging "postgresql://postgres.${PROD}:${PWDB}@${HOTE}:5432/postgres" "https://${REF}.supabase.co"
lancer --confirmer
r=1; [ "$code" = 2 ] && printf '%s' "$sortie" | grep -q '^staging: REFUSE' && rien_appele && r=0
verdict "prod dans l'URL de la base: refus, aucun appel psql ni curl" "$r"

env_staging "$url_ok" "https://${PROD}.supabase.co"
lancer --confirmer
r=1; [ "$code" = 2 ] && rien_appele && r=0
verdict "prod dans NEXT_PUBLIC_SUPABASE_URL (creation de comptes en prod evitee): refus, aucun appel" "$r"

env_staging "postgresql://postgres.${PROD}:${PWDB}@${HOTE}:5432/postgres" "https://${PROD}.supabase.co"
lancer --montrer
r=1; [ "$code" = 2 ] && rien_appele && r=0
verdict "prod avec --montrer: refus aussi" "$r"

env_staging "$url_ok" "https://zzzzzzzzzzzzzzzzzzzz.supabase.co"
lancer --confirmer
r=1; [ "$code" = 2 ] && rien_appele && r=0
verdict "API et base de deux projets differents: refus, aucun appel" "$r"

env_staging "$url_ok" "https://${REF}.supabase.co"
echo "NEXT_PUBLIC_SUPABASE_URL=https://${REF}.supabase.co" > "$sandbox/.env.local"
lancer --confirmer
r=1; [ "$code" = 2 ] && rien_appele && r=0
verdict "NEXT_PUBLIC_SUPABASE_URL identique a .env.local: refus" "$r"
rm -f "$sandbox/.env.local"

# coherence API/base fail-closed (avant: sautee si l'API n'avait pas la forme attendue)
env_staging "postgresql://postgres:${PWDB}@db.NQUFPOBUOZRZWPEIJKXT.supabase.co:5432/postgres" "https://MonDomaine.example.com"
lancer --confirmer
r=1; [ "$code" = 2 ] && rien_appele && r=0
verdict "prod en MAJUSCULES + API de forme inattendue: refus (plus de controle saute)" "$r"

env_staging "$url_ok" "https://mondomaine.example.com"
lancer --confirmer
r=1; [ "$code" = 2 ] && printf '%s' "$sortie" | grep -q 'https://<ref>.supabase.co' && rien_appele && r=0
verdict "API de forme inattendue: refus, aucun appel" "$r"

for variante in "postgresql:///postgres" "postgresql://?service=prod" "postgresql://postgres:${PWDB}@${HOTE}:5432/postgres?host=x" "postgresql://postgres:${PWDB}@db.%6equfpobuozrzwpeijkxt.supabase.co:5432/postgres"; do
  env_staging "$variante" "https://${REF}.supabase.co"
  lancer --confirmer
  r=1; [ "$code" = 2 ] && rien_appele && no_fuite && r=0
  verdict "contournement refuse sans appel: ${variante%%${PWDB}*}..." "$r"
done
env_staging "$url_ok" "https://${REF}.supabase.co"

# temoin ultime apres connexion
STUB_AUTRES=7 lancer --confirmer
r=1; [ "$code" = 2 ] && printf '%s' "$sortie" | grep -q '^staging: REFUSE' && ! grep -q '^curl' "$CALLS" && ! grep -q 'seed-staging.sql' "$CALLS" && r=0
verdict "base avec des restaurants hors staging-* (= production): refus, aucun compte cree, seed non lance" "$r"

: > "$sandbox/env.log"
PGHOST=hote-de-prod.example PGSERVICE=prod lancer --confirmer
r=1; [ "$code" = 0 ] && ! grep -q -E '^(PGHOST|PGSERVICE)=' "$sandbox/env.log" && ! grep -q "$PWDB" "$CALLS" && r=0
verdict "PG* neutralisees et mot de passe de la base absent des lignes de commande" "$r"

# ------------------------------------------------------------ temoin positif
lancer --confirmer
r=1
[ "$code" = 0 ] && printf '%s' "$sortie" | grep -q '^staging: CHARGE' \
  && [ "$(grep -c '^curl' "$CALLS")" = 2 ] && grep -q 'seed-staging.sql' "$CALLS" && no_fuite \
  && [ "$(printf '%s' "$sortie" | grep -c 'proprietaire\.')" = 2 ] && r=0
verdict "temoin: base de test valide, 2 comptes crees, seed lance, aucun secret affiche" "$r"

r=1
! grep -q "$CLE" "$CALLS" && ! grep -q 'Aa1-' "$CALLS" && grep -q 'Aa1-' "$sandbox/curl.stdin" && r=0
verdict "la cle de service et le mot de passe passent par stdin, jamais par la ligne de commande" "$r"

STUB_EXISTE=1 lancer --confirmer
r=1
[ "$code" = 0 ] && ! grep -q '^curl' "$CALLS" && ! printf '%s' "$sortie" | grep -q 'Aa1-' \
  && printf '%s' "$sortie" | grep -q '0 compte(s) cree(s)' && r=0
verdict "comptes deja existants: aucun appel API, aucun mot de passe affiche" "$r"

# mots de passe conserves si le seed SQL echoue apres la creation des comptes
STUB_FAIL_SEED=1 lancer --confirmer
r=1; [ "$code" = 4 ] && printf '%s' "$sortie" | grep -q '^staging: ECHEC' && [ "$(printf '%s' "$sortie" | grep -c 'Aa1-')" = 2 ] && r=0
verdict "seed SQL en echec apres creation des comptes: les 2 mots de passe sont quand meme affiches" "$r"

STUB_HTTP=500 lancer --confirmer
r=1; [ "$code" = 4 ] && printf '%s' "$sortie" | grep -q '^staging: ECHEC' && no_fuite && ! grep -q 'seed-staging.sql' "$CALLS" && r=0
verdict "API en erreur: ECHEC, seed non lance, rien d'affiche" "$r"

lancer --montrer
r=1; [ "$code" = 0 ] && printf '%s' "$sortie" | grep -q '^staging: MONTRE' && ! grep -q '^curl' "$CALLS" && ! grep -q 'seed-staging.sql' "$CALLS" && r=0
verdict "--montrer: aucune ecriture" "$r"

STUB_TENANTS=f lancer --confirmer
r=1; [ "$code" = 2 ] && printf '%s' "$sortie" | grep -q '^staging: REFUSE' && ! grep -q '^curl' "$CALLS" && r=0
verdict "schema non charge: refus, aucun compte cree" "$r"

echo "seed-staging: $passed/$total passed"
[ "$passed" = "$total" ]
