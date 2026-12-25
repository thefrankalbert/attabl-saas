# Point d'accroche officiel de zap-baseline (--hook), juste avant l'arret: ecrit
# le nombre de reponses par code HTTP. Le rapport de ZAP ne donne qu'un
# pourcentage de "4xx", ou un refus (403, 429) ne se distingue pas d'un 404.
import collections
import json


def zap_pre_shutdown(zap):
    codes = collections.Counter()
    introuvables = []
    debut = 0
    while True:
        messages = zap.core.messages(start=debut, count=500)
        for m in messages:
            premiere_ligne = m["responseHeader"].split("\r\n", 1)[0].split(" ")
            code = premiere_ligne[1] if len(premiere_ligne) > 1 else "0"
            codes[code] += 1
            adresse = m["requestHeader"].split(" ", 2)[1:2]
            # ZAP decoupe mal les images de Next.js ("/%2F...&w=640"): ces
            # adresses n'existent pas sur le site et cacheraient les autres.
            if code == "404" and adresse and "/%2F" not in adresse[0]:
                introuvables.append(adresse[0])
        if len(messages) < 500:
            break
        debut += 500
    with open("/zap/wrk/zap-codes.json", "w") as f:
        json.dump(codes, f)
    # Un vrai lien casse du site se voit ici, parmi les adresses devinees.
    print("Exemples de 404:", *sorted(set(introuvables))[:40], sep="\n  ")
