#!/usr/bin/env bash
# Expurge les cles et jetons d'un journal (stdin -> stdout). Le depot est
# PUBLIC et un artefact n'est pas masque par GitHub comme l'est le journal.
# Teste par scripts/__tests__/expurger-journal.test.sh.
set -euo pipefail
sed -E \
  -e 's/(sk|rk|pk)_(test|live)_[A-Za-z0-9_*]+/[cle-expurgee]/g' \
  -e 's/whsec_[A-Za-z0-9_]+/[secret-expurge]/g' \
  -e 's/sb_(secret|publishable)_[A-Za-z0-9_-]+/[cle-expurgee]/g' \
  -e 's/(pi|seti)_[A-Za-z0-9]+_secret_[A-Za-z0-9]+/[secret-expurge]/g' \
  -e 's/ek_(test|live)_[A-Za-z0-9_]+/[cle-expurgee]/g' \
  -e 's#([A-Za-z][A-Za-z0-9+.-]*://[^:/@[:space:]]+:)[^[:space:]]+@#\1[expurge]@#g' \
  -e 's/(^|[^A-Za-z0-9])re_[A-Za-z0-9]{6,}_[A-Za-z0-9_]+/\1[cle-expurgee]/g' \
  -e 's/eyJ[A-Za-z0-9_.-]+/[jwt-expurge]/g' \
  -e 's#([Bb][Ee][Aa][Rr][Ee][Rr]|[Bb][Aa][Ss][Ii][Cc])([[:space:]]+)[A-Za-z0-9._~+/=%-]+#\1\2[expurge]#g'
