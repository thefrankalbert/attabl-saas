#!/usr/bin/env python3
# Genere, sur VOTRE machine, un mot de passe fort pour le role
# sauvegarde_lecture et la commande SQL qui le pose SANS l'envoyer en clair.
# Postgres ne recoit que le verifieur SCRAM-SHA-256 (sel + cles derivees) :
# le journal de la base et pg_stat_statements ne voient jamais le mot de passe.
# Python 3 standard, aucune dependance, rien n'est envoye sur le reseau.
#
# Usage : python3 scripts/sauvegarde/generer-mot-de-passe-role.py
# (sur un Mac neuf, macOS peut proposer d'installer les outils de
# developpement : accepter, puis relancer). Fermer le terminal une fois le
# mot de passe range dans le gestionnaire.
# Affiche 2 lignes :
#   1. la commande SQL a coller dans l'editeur SQL de Supabase ;
#   2. le mot de passe, a ranger dans le gestionnaire et a mettre dans le
#      secret GitHub BACKUP_DB_URL. Ne le collez nulle part ailleurs.
import base64
import hashlib
import hmac
import secrets
import string
import sys

ROLE = "sauvegarde_lecture"
ITERATIONS = 4096  # valeur par defaut de Postgres (scram_iterations)


def verifieur_scram(mot_de_passe: str, sel: bytes, iterations: int = ITERATIONS) -> str:
    # RFC 5802 / 7677, format stocke par Postgres dans pg_authid.rolpassword.
    sale = hashlib.pbkdf2_hmac("sha256", mot_de_passe.encode("utf-8"), sel, iterations)
    cle_client = hmac.new(sale, b"Client Key", hashlib.sha256).digest()
    cle_stockee = hashlib.sha256(cle_client).digest()
    cle_serveur = hmac.new(sale, b"Server Key", hashlib.sha256).digest()
    b64 = lambda b: base64.b64encode(b).decode("ascii")
    return f"SCRAM-SHA-256${iterations}:{b64(sel)}${b64(cle_stockee)}:{b64(cle_serveur)}"


def main() -> None:
    # Lettres et chiffres seulement : pas de % / @ : qui cassent une URL de connexion.
    alphabet = string.ascii_letters + string.digits
    mot_de_passe = "".join(secrets.choice(alphabet) for _ in range(40))
    verifieur = verifieur_scram(mot_de_passe, secrets.token_bytes(16))
    assert verifieur.startswith("SCRAM-SHA-256$") and mot_de_passe not in verifieur
    print(f"ALTER ROLE {ROLE} WITH LOGIN PASSWORD '{verifieur}';")
    print(mot_de_passe)


if __name__ == "__main__":
    if len(sys.argv) > 1:
        sys.exit("aucun argument attendu")
    main()
