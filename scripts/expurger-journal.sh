#!/usr/bin/env bash
# Expurge les cles et jetons d'un journal (stdin -> stdout). Le depot est
# PUBLIC et un artefact n'est pas masque par GitHub comme l'est le journal.
# Teste par scripts/__tests__/expurger-journal.test.sh.
sed -E \
  -e 's/(sk|rk|pk)_(test|live)_[A-Za-z0-9_*]+/[cle-expurgee]/g' \
  -e 's/whsec_[A-Za-z0-9_]+/[secret-expurge]/g' \
  -e 's/sb_(secret|publishable)_[A-Za-z0-9_-]+/[cle-expurgee]/g' \
  -e 's/(pi|seti)_[A-Za-z0-9]+_secret_[A-Za-z0-9]+/[secret-expurge]/g' \
  -e 's/ek_(test|live)_[A-Za-z0-9_]+/[cle-expurgee]/g' \
  -e 's#(postgres(ql)?://[^:/@[:space:]]+:)[^@[:space:]]+@#\1[expurge]@#g' \
  -e 's/eyJ[A-Za-z0-9_.-]+/[jwt-expurge]/g' \
  -e 's#(Bearer|Basic) [A-Za-z0-9._~+/=-]+#\1 [expurge]#g'
