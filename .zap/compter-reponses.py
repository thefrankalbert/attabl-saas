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
            if code == "404":
                introuvables.append(m["requestHeader"].split(" ", 2)[1])
        if len(messages) < 500:
            break
        debut += 500
    with open("/zap/wrk/zap-codes.json", "w") as f:
        json.dump(codes, f)
    # Un vrai lien casse du site se voit ici, parmi les adresses devinees.
    print("Exemples de 404:", *sorted(set(introuvables))[:40], sep="\n  ")
