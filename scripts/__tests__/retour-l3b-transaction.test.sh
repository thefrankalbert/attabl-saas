#!/usr/bin/env bash
# Temoin de la garde "transaction unique" du retour arriere de L3-B
# (supabase/retour-arriere/20261206010000_roles_lot3_b_fin_interim.sql).
#
# POURQUOI PAS DANS LE pgTAP. Un fichier pgTAP tourne tout entier dans un
# BEGIN ... ROLLBACK : l'autocommit (psql sans --single-transaction), seul cas
# ou la garde doit refuser, ne peut pas s'y produire. Ce test joue donc le
# fichier par psql, sur une VRAIE base jetable ou supabase/schema.sql est
# charge (corps de L3-B en place).
#
#   RETOUR_L3B_TEST_DB_URL=postgresql://... bash scripts/__tests__/retour-l3b-transaction.test.sh
#
# Sans la variable, le test est saute (la boucle des tests de scripts de la CI
# n'a pas de base). La CI pgTAP le lance apres scripts/run-pgtap.sh, sur la
# base qu'il vient de construire (.github/workflows/pgtap.yml).
#
# Cas : 1-2 hors transaction, sans puis avec ON_ERROR_STOP : refus, corps
# inchange ; 3 temoin positif en --single-transaction : corps de L3-A restaure.
# Ensuite L3-B est reappliquee pour rendre la base dans son etat d'origine.
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1

URL="${RETOUR_L3B_TEST_DB_URL:-}"
if [ -z "$URL" ]; then
  echo "retour-l3b-transaction: saute (RETOUR_L3B_TEST_DB_URL absente)"
  exit 0
fi

RETOUR=supabase/retour-arriere/20261206010000_roles_lot3_b_fin_interim.sql
L3B=supabase/migrations/20261206010000_roles_lot3_b_fin_interim.sql
CORPS_L3B=e8b2de97ab06ad6bd71dd232ad93d57c
CORPS_L3A=f73382354098a6cb8c7993325d585439
OK=0
KO=0

empreinte() {
  psql "$URL" -X -A -t -c "select md5(prosrc) from pg_catalog.pg_proc
    where oid = 'public.refuser_argent_sans_orders_pay()'::regprocedure;"
}
verifier() { # nom, attendu, obtenu
  if [ "$2" = "$3" ]; then echo "ok - $1"; OK=$((OK + 1))
  else echo "not ok - $1 (attendu $2, obtenu $3)"; KO=$((KO + 1)); fi
}

verifier "etat de depart : corps de L3-B en place" "$CORPS_L3B" "$(empreinte)"

SORTIE="$(psql "$URL" -X -q -f "$RETOUR" 2>&1)"
case "$SORTIE" in *"REFUS : fichier a appliquer en UNE transaction"*) R=refus ;; *) R=applique ;; esac
verifier "hors transaction, sans ON_ERROR_STOP : refus" refus "$R"
verifier "hors transaction, sans ON_ERROR_STOP : corps inchange" "$CORPS_L3B" "$(empreinte)"

psql "$URL" -X -q -v ON_ERROR_STOP=1 -f "$RETOUR" >/dev/null 2>&1
verifier "hors transaction, avec ON_ERROR_STOP : psql echoue" 3 "$?"
verifier "hors transaction, avec ON_ERROR_STOP : corps inchange" "$CORPS_L3B" "$(empreinte)"

psql "$URL" -X -q -v ON_ERROR_STOP=1 --single-transaction -f "$RETOUR" >/dev/null 2>&1
verifier "temoin : en --single-transaction le retour s'applique" 0 "$?"
verifier "temoin : corps de L3-A restaure" "$CORPS_L3A" "$(empreinte)"

# Remise en etat : L3-B de nouveau.
psql "$URL" -X -q -v ON_ERROR_STOP=1 --single-transaction -f "$L3B" >/dev/null 2>&1
verifier "remise en etat : L3-B reappliquee" "$CORPS_L3B" "$(empreinte)"

if [ "$KO" -gt 0 ]; then echo "retour-l3b-transaction: $KO failed"; exit 1; fi
echo "retour-l3b-transaction: $OK/$OK passed"
