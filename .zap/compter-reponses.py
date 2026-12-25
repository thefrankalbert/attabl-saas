# Point d'accroche officiel de zap-baseline (--hook), juste avant l'arret: ecrit
# le nombre de reponses par code HTTP. Le rapport de ZAP ne donne qu'un
# pourcentage de "4xx", ou un refus (403, 429) ne se distingue pas d'un 404.
import collections
import json


def zap_pre_shutdown(zap):
    codes = collections.Counter()
    debut = 0
    while True:
        messages = zap.core.messages(start=debut, count=500)
        for m in messages:
            premiere_ligne = m["responseHeader"].split("\r\n", 1)[0].split(" ")
            codes[premiere_ligne[1] if len(premiere_ligne) > 1 else "0"] += 1
        if len(messages) < 500:
            break
        debut += 500
    with open("/zap/wrk/zap-codes.json", "w") as f:
        json.dump(codes, f)
