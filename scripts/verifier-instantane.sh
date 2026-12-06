#!/usr/bin/env bash
#
# Fraicheur de supabase/schema.sql : compte les migrations POSTERIEURES au
# marqueur SCHEMA_SNAPSHOT_MIGRATION.
#
# POURQUOI. run-pgtap.sh et le chargeur de staging chargent l'instantane puis
# rejouent les migrations posterieures. Plus la liste s'allonge, plus la base de
# test s'eloigne de ce que l'instantane decrit, et plus un audit qui lit
# schema.sql se trompe. Au-dela du seuil, il est temps de regenerer l'instantane
# (methode dans son en-tete).
#
# Usage: scripts/verifier-instantane.sh [--seuil N] [schema.sql [dossier]]
#   defauts: --seuil 8, supabase/schema.sql, supabase/migrations
# Codes: 0 = OK, 1 = EN-RETARD, 2 = erreur (fichier, dossier ou marqueur absent).
# La decision avertissement / echec appartient a l'appelant (pgtap.yml).
# Sortie grep-friendly: ^instantane: OK|EN-RETARD <n> migration(s)
set -euo pipefail

SEUIL=8
if [ "${1:-}" = "--seuil" ]; then
  SEUIL="${2:-}"
  shift 2 || true
fi
case "$SEUIL" in
  ''|*[!0-9]*) echo "instantane: ERREUR seuil invalide: '$SEUIL'"; exit 2 ;;
esac
SCHEMA="${1:-supabase/schema.sql}"
DOSSIER="${2:-supabase/migrations}"

[ -f "$SCHEMA" ] || { echo "instantane: ERREUR fichier introuvable: $SCHEMA"; exit 2; }
[ -d "$DOSSIER" ] || { echo "instantane: ERREUR dossier introuvable: $DOSSIER"; exit 2; }

MARQUEUR="$(sed -n 's/^-- SCHEMA_SNAPSHOT_MIGRATION=\([0-9]*\).*/\1/p' "$SCHEMA" | head -1)"
[ -n "$MARQUEUR" ] || { echo "instantane: ERREUR marqueur SCHEMA_SNAPSHOT_MIGRATION absent de $SCHEMA"; exit 2; }

N=0
for f in "$DOSSIER"/*.sql; do
  [ -e "$f" ] || continue
  base="$(basename "$f")"
  case "$base" in
    [0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]_*.sql) ;;
    *) continue ;;
  esac
  v="${base%%_*}"
  # Comparaison ARITHMETIQUE (10# evite la lecture en octal), comme run-pgtap.sh.
  if [ "$((10#$v))" -gt "$((10#$MARQUEUR))" ]; then N=$((N + 1)); fi
done

if [ "$N" -gt "$SEUIL" ]; then
  echo "instantane: EN-RETARD $N migration(s) apres le marqueur $MARQUEUR (seuil $SEUIL): regenerer supabase/schema.sql"
  exit 1
fi
echo "instantane: OK $N migration(s) apres le marqueur $MARQUEUR (seuil $SEUIL)"
