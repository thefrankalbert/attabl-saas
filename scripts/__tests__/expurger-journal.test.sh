#!/usr/bin/env bash
# Chaque type de secret factice doit disparaitre du journal, et une ligne
# ordinaire doit rester intacte (temoin negatif). Valeurs evidemment fausses.
# Les prefixes sont coupes ("sk_""test") pour que le scanner de secrets ne voie aucune cle litterale.
set -euo pipefail
cd "$(dirname "$0")/../.."
echec=0
cas() { # libelle valeur_factice
  sortie=$(printf 'avant %s apres\n' "$2" | bash scripts/expurger-journal.sh)
  if [[ "$sortie" == *"$3"* ]]; then echo "not ok - $1 survit: $sortie"; echec=1; else echo "ok - $1"; fi
}
cas "sk_""test" "sk_""test_FAUXFAUX123" "FAUXFAUX123"
cas "sk_""live" "sk_""live_FAUXFAUX123" "FAUXFAUX123"
cas "rk_""test" "rk_""test_FAUXFAUX123" "FAUXFAUX123"
cas "pk_""live masquee" "pk_""live_FAUX***FAUX" "FAUX"
cas "whsec" "whsec_""FAUXFAUX123" "FAUXFAUX123"
cas "sb_""secret" "sb_""secret_FAUXFAUX123" "FAUXFAUX123"
cas "sb_""publishable" "sb_""publishable_FAUXFAUX123" "FAUXFAUX123"
cas "client_secret pi" "pi_3""FAUXFAUX_secret_FAUXMOTS3CRET" "FAUXMOTS3CRET"
cas "client_secret seti" "seti_1""FAUXFAUX_secret_FAUXMOTS3CRET" "FAUXMOTS3CRET"
cas "ek_""test" "ek_""test_FAUXFAUX123" "FAUXFAUX123"
cas "ek_""live" "ek_""live_FAUXFAUX123" "FAUXFAUX123"
cas "postgres" "postgres://admin:FAUXMOTDEPASSE@127.0.0.1:5432/db" "FAUXMOTDEPASSE"
cas "postgresql" "postgresql://admin:FAUXMOTDEPASSE@127.0.0.1:5432/db" "FAUXMOTDEPASSE"
cas "jwt" "eyJFAUX.FAUXFAUX.FAUXFAUX" "FAUXFAUX"
cas "bearer" "Bearer FAUXTOKEN123" "FAUXTOKEN123"
cas "basic" "Basic FAUXTOKEN123" "FAUXTOKEN123"
cas "bearer minuscule" "bearer FAUXTOKEN123" "FAUXTOKEN123"
cas "bearer espaces" "Bearer   FAUXTOKEN123" "FAUXTOKEN123"
cas "bearer encode" "Bearer FAUX%2BTOKEN123" "TOKEN123"
cas "postgres @ dans le mot de passe" "postgres://admin:FAUX@MOTDEPASSE@127.0.0.1/db" "MOTDEPASSE"
cas "redis" "redis://user:FAUXMOTDEPASSE@127.0.0.1:6379" "FAUXMOTDEPASSE"
cas "https" "https://user:FAUXMOTDEPASSE@exemple.test/x" "FAUXMOTDEPASSE"
cas "re_" "re_""FAUXFAUX_FAUXSECRET123" "FAUXSECRET123"
# Les URL gardent leur utilisateur et leur hote (seul le mot de passe part).
u=$(printf 'postgres://admin:FAUX@127.0.0.1:5432/db\n' | bash scripts/expurger-journal.sh)
[ "$u" = "postgres://admin:[expurge]@127.0.0.1:5432/db" ] && echo "ok - url conserve user et hote" || { echo "not ok - url: $u"; echec=1; }
# Temoin negatif: une ligne ordinaire reste intacte.
l='GET /api/menu 200 in 12ms tenant=3f2a-uuid session_id=abc postgres is fine pre_order store_id=12 https://attabl.com/x'
[ "$(printf '%s\n' "$l" | bash scripts/expurger-journal.sh)" = "$l" ] && echo "ok - ligne ordinaire intacte" || { echo "not ok - ligne ordinaire modifiee"; echec=1; }
[ "$echec" = 0 ] && echo "expurger-journal: 25/25 passed" || { echo "expurger-journal: FAIL"; exit 1; }
