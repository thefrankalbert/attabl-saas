#!/usr/bin/env bash
# Etape "Ignored Build Step" de Vercel (vercel.json, ignoreCommand).
# Code de sortie lu par Vercel : 0 = build IGNORE, 1 = build fait.
#
# But : ne pas construire une preview quand le commit ne touche que des
# fichiers sans effet sur le site (tests, documentation, migrations SQL).
#
# Regle de surete : la PRODUCTION se construit TOUJOURS (promote-prod.sh cherche
# son deploiement par commit), et tout doute construit aussi : base inconnue,
# historique trop court (clone peu profond), commande git en echec, liste vide.
# Le script ne fait jamais "exit 0" par accident : seul le dernier test y mene.

construire() { echo "vercel-ignorer-build: construire ($1)"; exit 1; }

[ "${VERCEL_ENV:-}" = "production" ] && construire "production"

base="${VERCEL_GIT_PREVIOUS_SHA:-}"
[ -n "$base" ] || construire "pas de deploiement precedent"
git cat-file -e "${base}^{commit}" 2>/dev/null || construire "base absente du clone"

fichiers="$(git diff --name-only --no-renames "$base" HEAD 2>/dev/null)" || construire "git diff en echec"
[ -n "$fichiers" ] || construire "aucun fichier change"

while IFS= read -r f; do
  case "$f" in
    docs/*|*.md) ;;
    supabase/migrations/*|supabase/tests/*) ;;
    scripts/__tests__/*|e2e/*) ;;
    */__tests__/*|*.test.ts|*.test.tsx) ;;
    *) construire "$f" ;;
  esac
done <<< "$fichiers"

echo "vercel-ignorer-build: ignorer (tests, docs ou migrations seulement)"
exit 0
