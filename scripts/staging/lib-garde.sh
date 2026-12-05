#!/usr/bin/env bash
# Garde-fou anti-production partage par les scripts de scripts/staging/ et par
# scripts/db-migrate.sh (cible staging). A SOURCER (jamais a lancer seul). Une
# seule copie, pour que les scripts ne divergent jamais: la copie oubliee serait
# celle qui laisse passer une ecriture en production.
#
# L'appelant doit definir `refuse "message"` (qui sort) avant d'appeler
# garde_anti_production, et se placer a la racine du depot.
#
# Ce que le garde ferme (variantes d'ecriture d'une meme adresse de production):
#   - la casse (le DNS l'ignore): comparaison en minuscules;
#   - l'encodage %XX (libpq decode l'hote): decode avant comparaison;
#   - l'URI sans hote (`postgresql:///postgres`, hote pris dans PGHOST ou
#     ~/.pgpass) et les parametres host=, hostaddr=, service=: refuses;
#   - les variables PG* de l'environnement (PGHOST, PGSERVICE...): supprimees
#     par preparer_cible avant le moindre appel a psql.
# Et il ne peut pas tout voir: le temoin ultime est controle APRES connexion par
# refuser_si_tenant_hors_staging (la production a des restaurants, pas la base
# de test).

# Ref du projet Supabase de PRODUCTION (meme valeur que scripts/assert-not-production.ts).
PROD_REFS=("nqufpobuozrzwpeijkxt")

# Valeur d'une cle dans un fichier d'environnement, SANS sourcer le fichier
# (il peut contenir des valeurs non quotees qui casseraient le shell).
extract_env() { # fichier cle
  sed -n "s/^$2=//p" "$1" | head -1 | tr -d '\r' | sed -e 's/^["'"'"']//' -e 's/["'"'"']$//'
}

# Decode %XX (deux passes: %2541 -> %41 -> A). Les `\` deja presents sont
# doubles avant `printf '%b'`: sinon une sequence comme `\c` couperait la chaine
# (et la ref de production avec).
decoder_pourcent() {
  local t="$1" _
  for _ in 1 2; do
    t="$(printf '%b' "$(printf '%s' "$t" | sed -e 's/\\/\\\\/g' -e 's/%\([0-9a-fA-F][0-9a-fA-F]\)/\\x\1/g')")"
  done
  printf '%s' "$t"
}

# Forme de comparaison: decodee, en minuscules.
normaliser() { decoder_pourcent "$1" | tr 'A-Z' 'a-z'; }

# Refuse (via `refuse`) si une des cibles designe la production ou est ambigue.
# Appeler AVANT toute connexion. Arguments: URL de la base, puis URL publique
# Supabase (peut etre vide).
garde_anti_production() { # url_base url_publique
  local url="$1" pub="$2" nurl npub ref cle autre reste autorite hote
  nurl="$(normaliser "$url")"
  npub="$(normaliser "$pub")"

  # Hote explicite obligatoire: sans hote, libpq prend PGHOST, ~/.pgpass ou un
  # service, que ce garde ne voit pas.
  reste="${nurl#*://}"
  autorite="${reste%%[/?#]*}"
  hote="${autorite##*@}"
  case "$hote" in
    ""|:*) refuse "l'URL de la base n'a pas de nom de serveur explicite (l'hote viendrait de PGHOST, ~/.pgpass ou d'un service): refus par principe." ;;
  esac
  case "$nurl" in
    *\\*) refuse "l'URL de la base contient un antislash (\\), y compris encode %5C: refus par principe." ;;
  esac
  case "$nurl" in
    *host=*|*hostaddr=*|*service=*|*servicefile=*)
      refuse "l'URL de la base contient host=, hostaddr= ou service=: l'hote reel n'est plus verifiable." ;;
  esac

  for ref in "${PROD_REFS[@]}"; do
    case "$nurl" in
      *"$ref"*) refuse "l'URL de la base designe le projet de PRODUCTION. Utiliser le projet Supabase de test." ;;
    esac
    case "$npub" in
      *"$ref"*) refuse "NEXT_PUBLIC_SUPABASE_URL de .env.staging designe la PRODUCTION." ;;
    esac
  done
  if [ -f .env.local ]; then
    for cle in DATABASE_URL DATABASE_URL_POOLED STAGING_DATABASE_URL; do
      autre="$(extract_env .env.local "$cle")"
      if [ -n "$autre" ] && [ "$(normaliser "$autre")" = "$nurl" ]; then
        refuse "l'URL de la base est identique a celle de .env.local (production)."
      fi
    done
    autre="$(extract_env .env.local NEXT_PUBLIC_SUPABASE_URL)"
    if [ -n "$npub" ] && [ -n "$autre" ] && [ "$(normaliser "$autre")" = "$npub" ]; then
      refuse "NEXT_PUBLIC_SUPABASE_URL est identique a celle de .env.local (production)."
    fi
  fi
}

# Prepare les appels psql: supprime toute variable PG* heritee (PGHOST,
# PGSERVICE, PGPASSFILE...) puis separe le mot de passe de l'URL, pour qu'il ne
# figure jamais dans la ligne de commande de psql (visible avec `ps`). Il ne
# voyage que dans l'environnement de chaque appel (voir psql_cible).
preparer_cible() { # url
  local v
  for v in $(env | sed -n 's/^\(PG[A-Z0-9_]*\)=.*/\1/p'); do unset "$v"; done
  PG_MDP="$(printf '%s' "$1" | sed -nE 's#^[a-zA-Z]+://[^:@/]+:([^@]*)@.*#\1#p')"
  PG_MDP="$(decoder_pourcent "$PG_MDP")"
  PG_URL="$(printf '%s' "$1" | sed -E 's#^([a-zA-Z]+://[^:@/]+):[^@]*@#\1@#')"
}

# psql vers la cible preparee. Le mot de passe est dans l'environnement de CET
# appel seulement.
psql_cible() {
  if [ -n "$PG_MDP" ]; then
    env "PGPASSWORD=$PG_MDP" psql "$PG_URL" "$@"
  else
    psql "$PG_URL" "$@"
  fi
}

# Temoin ultime, APRES connexion, qui ne depend pas de l'ecriture de l'URL: la
# base de test ne contient que des restaurants dont le slug commence par
# `staging-` (le seed). La production en a d'autres (7 restaurants de test aux
# slugs libres, plus tout client reel). A appeler une fois connecte, si
# public.tenants existe.
refuser_si_tenant_hors_staging() {
  local n
  n="$(psql_cible -X -A -t -q -c "select count(*) from public.tenants where slug not like 'staging-%';" 2>/dev/null)"
  case "$n" in
    0) return 0 ;;
    ''|*[!0-9]*) refuse "impossible de verifier le contenu de public.tenants: refus par principe." ;;
    *) refuse "la base contient $n restaurant(s) dont le slug ne commence pas par staging-: ce n'est pas la base de test. (Un restaurant cree a la main sur une preview doit avoir un slug staging-..., ou etre supprime.)" ;;
  esac
}
