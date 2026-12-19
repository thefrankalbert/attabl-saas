#!/usr/bin/env python3
# Genere, sur VOTRE machine, un mot de passe fort pour le role
# sauvegarde_lecture et la commande SQL qui le pose SANS l'envoyer en clair.
# Postgres ne recoit que le verifieur SCRAM-SHA-256 (sel + cles derivees) :
# le journal de la base et pg_stat_statements ne voient jamais le mot de passe.
# Python 3 standard, aucune dependance, rien n'est envoye sur le reseau.
#
# Usage : python3 generer-mot-de-passe-role.py HOTE_DU_POOLER
#   (HOTE_DU_POOLER : ex. aws-1-eu-west-1.pooler.supabase.com, donne dans la
#   fiche ; ce n'est pas un secret).
# (sur un Mac neuf, macOS peut proposer d'installer les outils de
# developpement : accepter, puis relancer). Fermer le terminal une fois le
# mot de passe range dans le gestionnaire.
# Affiche 3 lignes :
#   1. la commande SQL a coller dans l'editeur SQL de Supabase ;
#   2. le mot de passe seul, a ranger dans le gestionnaire ;
#   3. l'URL de connexion complete, a coller telle quelle dans le secret GitHub
#      BACKUP_DB_URL (et DATABASE_URL_LECTURE de .env.local). Nulle part ailleurs.
import base64
import hashlib
import hmac
import re
import secrets
import string
import sys

ROLE = "sauvegarde_lecture"
# Reference du projet Supabase de prod : publique (elle figure dans l'URL de
# l'API servie aux navigateurs), le pooler l'exige dans le nom d'utilisateur.
PROJET = "nqufpobuozrzwpeijkxt"
HOTE_VALIDE = re.compile(r"^[a-z0-9-]+(\.[a-z0-9-]+)*\.pooler\.supabase\.com$")
ITERATIONS = 4096  # valeur par defaut de Postgres (scram_iterations)


def verifieur_scram(mot_de_passe: str, sel: bytes, iterations: int = ITERATIONS) -> str:
    # RFC 5802 / 7677, format stocke par Postgres dans pg_authid.rolpassword.
    sale = hashlib.pbkdf2_hmac("sha256", mot_de_passe.encode("utf-8"), sel, iterations)
    cle_client = hmac.new(sale, b"Client Key", hashlib.sha256).digest()
    cle_stockee = hashlib.sha256(cle_client).digest()
    cle_serveur = hmac.new(sale, b"Server Key", hashlib.sha256).digest()
    b64 = lambda b: base64.b64encode(b).decode("ascii")
    return f"SCRAM-SHA-256${iterations}:{b64(sel)}${b64(cle_stockee)}:{b64(cle_serveur)}"


def main(hote: str) -> None:
    # Lettres et chiffres seulement : pas de % / @ : qui cassent une URL de connexion.
    alphabet = string.ascii_letters + string.digits
    mot_de_passe = "".join(secrets.choice(alphabet) for _ in range(40))
    verifieur = verifieur_scram(mot_de_passe, secrets.token_bytes(16))
    assert verifieur.startswith("SCRAM-SHA-256$") and mot_de_passe not in verifieur
    print(f"ALTER ROLE {ROLE} WITH LOGIN PASSWORD '{verifieur}';")
    print(mot_de_passe)
    # Port 5432 = mode session du pooler (pg_dump en a besoin).
    print(f"postgresql://{ROLE}.{PROJET}:{mot_de_passe}@{hote}:5432/postgres")


if __name__ == "__main__":
    if len(sys.argv) != 2 or not HOTE_VALIDE.fullmatch(sys.argv[1]):
        sys.exit("usage : python3 generer-mot-de-passe-role.py HOTE_DU_POOLER (ex. aws-1-eu-west-1.pooler.supabase.com)")
    main(sys.argv[1])
