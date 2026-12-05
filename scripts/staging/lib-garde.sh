#!/usr/bin/env bash
# Garde-fou anti-production partage par les scripts de scripts/staging/.
# A SOURCER (jamais a lancer seul). Une seule copie, pour que le chargement du
# schema et le seed ne divergent jamais: la copie oubliee serait celle qui laisse
# passer une ecriture en production.
#
# L'appelant doit definir `refuse "message"` (affiche `staging: REFUSE - ...` puis
# sort) avant d'appeler garde_anti_production, et se placer a la racine du depot.

# Ref du projet Supabase de PRODUCTION (meme valeur que scripts/assert-not-production.ts).
PROD_REFS=("nqufpobuozrzwpeijkxt")

# Valeur d'une cle dans un fichier d'environnement, SANS sourcer le fichier
# (il peut contenir des valeurs non quotees qui casseraient le shell).
extract_env() { # fichier cle
  sed -n "s/^$2=//p" "$1" | head -1 | sed -e 's/^["'"'"']//' -e 's/["'"'"']$//'
}

# Refuse (via `refuse`) si une des cibles designe la production. Appeler AVANT
# toute connexion. Arguments: URL de la base, puis URL publique Supabase (peut
# etre vide).
garde_anti_production() { # url_base url_publique
  local url="$1" pub="$2" ref cle autre
  for ref in "${PROD_REFS[@]}"; do
    case "$url" in
      *"$ref"*) refuse "l'URL de la base designe le projet de PRODUCTION. Utiliser le projet Supabase de test." ;;
    esac
    case "$pub" in
      *"$ref"*) refuse "NEXT_PUBLIC_SUPABASE_URL de .env.staging designe la PRODUCTION." ;;
    esac
  done
  if [ -f .env.local ]; then
    for cle in DATABASE_URL DATABASE_URL_POOLED STAGING_DATABASE_URL; do
      autre="$(extract_env .env.local "$cle")"
      if [ -n "$autre" ] && [ "$autre" = "$url" ]; then
        refuse "l'URL de la base est identique a celle de .env.local (production)."
      fi
    done
    autre="$(extract_env .env.local NEXT_PUBLIC_SUPABASE_URL)"
    if [ -n "$pub" ] && [ -n "$autre" ] && [ "$autre" = "$pub" ]; then
      refuse "NEXT_PUBLIC_SUPABASE_URL est identique a celle de .env.local (production)."
    fi
  fi
}
