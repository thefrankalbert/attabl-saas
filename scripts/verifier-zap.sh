#!/usr/bin/env bash
# ZAP n'a pas de temoin: on exige qu'il ait recu assez de reponses, dont de
# vraies pages, et peu de refus (403, 429, 5xx) ou d'absences de reponse (0).
# Usage: verifier-zap.sh zap-codes.json (ecrit par .zap/compter-reponses.py)
set -uo pipefail
min="${ZAP_MIN_REPONSES:-200}"
min_pages="${ZAP_MIN_PAGES:-50}"
max_refus="${DAST_MAX_REFUS_PCT:-20}"
read -r total pages refus < <(jq -r '[to_entries[] | {c: (.key | tonumber), n: .value}]
  | [(map(.n) | add // 0), (map(select(.c == 200).n) | add // 0),
     (map(select(.c == 0 or .c == 403 or .c == 429 or .c >= 500).n) | add // 0)] | @tsv' "$1" 2>/dev/null)
if ! [[ "${total:-}" =~ ^[0-9]+$ ]]; then
  echo "zap: FAIL releve des reponses absent"
  exit 1
fi
echo "zap: $total reponses, $pages en 200, $refus refus $(jq -c . "$1")"
if [ "$total" -lt "$min" ] || [ "$pages" -lt "$min_pages" ]; then
  echo "zap: FAIL moins de $min reponses ou de $min_pages pages en 200"
  exit 1
fi
if [ $((refus * 100)) -gt $((total * max_refus)) ]; then
  echo "zap: FAIL plus de $max_refus % de refus"
  exit 1
fi
echo "zap: OK"
