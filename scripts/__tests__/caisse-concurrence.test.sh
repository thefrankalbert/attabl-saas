#!/usr/bin/env bash
# Vente en especes et cloture de caisse au MEME moment (migration 20261229090000).
#
# Un fichier pgTAP tient dans une session : il ne peut pas croiser deux
# transactions. Ici la vente commence avant la cloture et se valide apres, comme
# en vrai quand deux appareils travaillent ensemble.
#
#   CAISSE_CONCURRENCE_TEST_DB_URL=postgresql://...@127.0.0.1:<port>/<base> \
#     bash scripts/__tests__/caisse-concurrence.test.sh
#
# Sans la variable, le test est saute. La CI pgTAP le lance sur la base qu'elle
# vient de construire. Refuse toute base qui n'est pas locale.
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1

URL="${CAISSE_CONCURRENCE_TEST_DB_URL:-}"
if [ -z "$URL" ]; then
  echo "caisse-concurrence: saute (CAISSE_CONCURRENCE_TEST_DB_URL absente)"
  exit 0
fi
case "$URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "caisse-concurrence: REFUS base non locale"; exit 1 ;;
esac
for d in /opt/homebrew/opt/postgresql@17/bin /usr/lib/postgresql/17/bin; do
  [ -x "$d/psql" ] && export PATH="$d:$PATH" && break
done

T=fc000000-0000-4000-8000-00000000000a
U=fc000000-0000-4000-8000-000000000001
TMP="$(mktemp -d)"
OK=0
KO=0
q() { psql "$URL" -X -q -A -t -v ON_ERROR_STOP=1 -c "$1"; }
gerant() { PGOPTIONS="-c role=authenticated -c request.jwt.claims={\"sub\":\"$U\",\"role\":\"authenticated\"}" q "$1"; }
nettoyer() { q "delete from public.tenants where id = '$T'; delete from auth.users where id = '$U'" >/dev/null 2>&1; }
trap 'nettoyer; rm -rf "$TMP"' EXIT
verifier() { # nom, attendu, obtenu
  if [ "$2" = "$3" ]; then echo "ok - $1"; OK=$((OK + 1))
  else echo "not ok - $1 (attendu $2, obtenu $3)"; KO=$((KO + 1)); fi
}

nettoyer
psql "$URL" -X -q -v ON_ERROR_STOP=1 >/dev/null <<SQL || { echo "caisse-concurrence: ERROR jeu de test"; exit 1; }
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values ('$U', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'caisse-concurrence@test.local', 'x', now(), now());
insert into public.tenants (id, slug, name, is_active, subscription_plan, subscription_status)
values ('$T', 'caisse-concurrence', 'Caisse', true, 'business', 'active');
insert into public.admin_users (tenant_id, user_id, email, full_name, postes, is_active)
values ('$T', '$U', 'caisse-concurrence@test.local', 'Gerant', array['owner'], true);
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status)
select ('fc400000-0000-4000-8000-00000000000' || o)::uuid, '$T', 'K-' || o, 1000, 1000, 'pending', 'pending'
  from generate_series(1, 2) o;
SQL

ouvrir() { gerant "select public.ouvrir_caisse('$T', 5000)"; }
cloturer() { gerant "select public.cloturer_caisse('$1', 5000) ->> 'attendu'"; }
encaisser() { gerant "select public.record_tender('fc400000-0000-4000-8000-00000000000$1', '$T', 1000, 'cash')"; }
hors() { gerant "select public.apercu_caisse('$1') ->> 'hors_service'"; }
attendre() { # condition SQL : 5 s au plus
  for _ in $(seq 50); do [ "$(q "$1")" = "t" ] && return 0; sleep 0.1; done
  echo "caisse-concurrence: ERROR attente depassee"; exit 1
}

# --- 1. La vente attend un verrou ; la cloture passe pendant ce temps.
S1="$(ouvrir)"
mkfifo "$TMP/verrou"
psql "$URL" -X -q -v ON_ERROR_STOP=1 <"$TMP/verrou" >/dev/null 2>&1 &
exec 9>"$TMP/verrou"
# Si le test s'arrete en route, la base lache ce verrou seule : sans ce delai, le
# nettoyage attendrait sans fin.
echo "set idle_in_transaction_session_timeout = '15s'; begin; set application_name = 'caisse_verrou'; select 1 from public.orders where id = 'fc400000-0000-4000-8000-000000000001' for update;" >&9
attendre "select exists (select 1 from pg_stat_activity where application_name = 'caisse_verrou' and state = 'idle in transaction')"
encaisser 1 >"$TMP/vente.log" 2>&1 &
VENTE=$!
attendre "select exists (select 1 from pg_stat_activity where wait_event_type = 'Lock' and query like '%record_tender%' and pid <> pg_backend_pid())"
verifier "la cloture ne voit pas la vente en cours" 5000 "$(cloturer "$S1")"
echo "commit;" >&9
exec 9>&-
wait "$VENTE" || { echo "caisse-concurrence: ERROR vente"; cat "$TMP/vente.log"; exit 1; }
S2="$(ouvrir)"
verifier "la vente est datee d'avant la cloture" t \
  "$(q "select p.created_at < s.counted_at from public.payments p, public.cash_sessions s where p.tenant_id = '$T' and s.id = '$S1'")"
verifier "elle est montree sur la caisse suivante" 1000 "$(hors "$S2")"

# --- 2. Temoin : la meme vente, validee avant la cloture.
encaisser 2 >/dev/null
verifier "temoin: validee avant la cloture, elle est dans l'attendu" 6000 "$(cloturer "$S2")"
S3="$(ouvrir)"
verifier "temoin: rien hors service sur la suivante" 0 "$(hors "$S3")"

if [ "$KO" -gt 0 ]; then echo "caisse-concurrence: $KO failed"; exit 1; fi
echo "caisse-concurrence: $OK/$OK passed"
