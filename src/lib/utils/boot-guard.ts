/** Bloc du message, cache dans le HTML (voir IncompletePageNotice). */
export const INCOMPLETE_PAGE_ID = 'attabl-page-incomplete';

/**
 * Script en ligne : redemande un fichier de code du chargement initial, perdu, que
 * Next ne redemande pas.
 *
 * Next relance (une fois) les fichiers qu'il charge lui-meme, mais ni ses fichiers
 * principaux, ni ceux perdus avant son demarrage. React ne demarre alors jamais :
 * page vide ou inerte, sans ecran d'erreur possible (constat du 2026-12-25,
 * reproduit par une vraie coupure de connexion).
 *
 * Quand Next reprend un fichier, il retire la balise en echec : au premier echec on
 * le laisse donc faire, au second il a abandonne. Sinon on redemande le fichier,
 * 3 fois, apres 0,7 puis 2 puis 6 secondes ; il s'enregistre seul aupres de Next.
 * La page n'est JAMAIS rechargee d'ici : une saisie en cours ne peut pas etre
 * perdue. Apres le dernier echec, un message propose de reessayer ; le retour du
 * reseau redemande les fichiers manquants, et le message s'efface s'ils arrivent.
 * Le message se ferme : le fichier perdu peut etre facultatif, la page marcher.
 * Un fichier peut aussi se perdre avant que ce script n'arrive (reseau lent, page
 * recue en plusieurs fois) : personne n'a entendu l'echec. Une fois la page
 * chargee, on redemande toutes les balises d'avant dont on ne sait rien : un fichier
 * coupe en route ne se distingue pas d'un fichier entier. Ceux qui sont arrives
 * sortent du cache du navigateur ; les relire est sans effet.
 * Les fichiers demandes plus tard (navigation, fenetres) restent a Next.
 */
export const BOOT_GUARD_SCRIPT = `(function () {
  var manquants = {}, entendus = {}, charge = false, ferme = false, delais = [700, 2000, 6000, 700];
  var avant = Array.from(document.querySelectorAll('script[src*="/_next/static/"]:not([nomodule])'));
  function source(e) {
    var src = e.target && e.target.tagName === 'SCRIPT' && e.target.getAttribute('src');
    return src && src.indexOf('/_next/static/') !== -1 ? src : null;
  }
  function perdus() {
    return Object.keys(manquants).filter(function (src) { return manquants[src].perdu; });
  }
  function message() {
    var bloc = document.getElementById('${INCOMPLETE_PAGE_ID}');
    if (!bloc) return;
    bloc.hidden = ferme || !!self.attablPageHorsLigne || !perdus().length;
    bloc.querySelector('button').onclick = function () { ferme = true; message(); };
  }
  function redemander(src) {
    if (manquants[src].demande) return;
    manquants[src].demande = true;
    var balise = document.createElement('script');
    balise.setAttribute('src', src);
    balise.async = true;
    document.head.appendChild(balise);
  }
  addEventListener('load', function () {
    charge = true;
    setTimeout(function () {
      avant.forEach(function (balise) {
        var src = balise.getAttribute('src');
        if (entendus[src] || manquants[src]) return;
        manquants[src] = { echecs: 1, essais: 1 };
        redemander(src);
      });
    }, 700);
  });
  document.addEventListener('load', function (e) {
    var src = source(e);
    if (src) entendus[src] = true;
    if (!src || !manquants[src]) return;
    delete manquants[src];
    message();
  }, true);
  addEventListener('error', function (e) {
    var src = source(e), balise = e.target;
    if (!src || (charge && !manquants[src])) return;
    var suivi = manquants[src] || (manquants[src] = { echecs: 0, essais: 0 });
    suivi.echecs++;
    suivi.demande = false;
    if (suivi.attente) return;
    suivi.attente = true;
    setTimeout(function () {
      if (manquants[src] !== suivi) return;
      suivi.attente = false;
      if (!balise.isConnected && suivi.echecs < 2) return;
      if (suivi.essais < 3) { suivi.essais++; return redemander(src); }
      suivi.perdu = true;
      message();
    }, delais[suivi.essais]);
  }, true);
  addEventListener('online', function () { perdus().forEach(redemander); });
})();`;
