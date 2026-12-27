import { headers } from 'next/headers';
import {
  SCANNED_TABLE_TTL_MS,
  TABLE_TOKEN_PATTERN,
  scannedTableCookieName,
} from '@/lib/qr/table-param';

/**
 * Enregistre la table du QR des la lecture du HTML, avant le demarrage de React.
 * Sans lui, un client qui touche "Menu" tout de suite sur un reseau lent quitte
 * la page avant l'effet de `useScannedTable`, et sa table est perdue.
 *
 * Meme cle, meme valeur et meme cookie que `saveScannedTable` (un essai compare
 * les deux). Le texte du script est CONSTANT : la table et le restaurant passent
 * par des attributs `data-*`, echappes par React, et la preuve (`k`) est relue
 * dans l'adresse. Le serveur verifie toujours la preuve a la commande.
 */
export const SAVE_SCANNED_TABLE = `(function () {
  try {
    var d = document.currentScript.dataset, key = d.key, table = d.table;
    var secure = location.protocol === 'https:' ? '; Secure' : '';
    var cookie = function (value, age) {
      document.cookie = key + '=' + encodeURIComponent(value) + '; Path=/; Max-Age=' + age + '; SameSite=Lax' + secure;
    };
    var token = new URLSearchParams(location.search).get('k'), now = Date.now(), old = null;
    try { old = JSON.parse(localStorage.getItem(key)); } catch (e) {}
    var same = !!old && old.table === table;
    if (!d.known) {
      if (!same) { localStorage.removeItem(key); cookie('', 0); }
      return;
    }
    if (token === null && same && now - old.at <= ${SCANNED_TABLE_TTL_MS}) token = old.token;
    var stored = { table: table, at: now };
    if (token && ${TABLE_TOKEN_PATTERN}.test(token)) stored.token = token;
    try { localStorage.setItem(key, JSON.stringify(stored)); } catch (e) {
      // Ecriture refusee : l'ancienne table ne doit pas revenir au rechargement.
      // Chacun son try : l'echec de l'un ne doit pas empecher l'autre.
      try { cookie('', 0); } catch (e2) {}
      try { localStorage.removeItem(key); } catch (e2) {}
      return;
    }
    cookie(table, ${SCANNED_TABLE_TTL_MS / 1000});
  } catch (e) {}
})();`;

export async function SaveScannedTable({
  tenantSlug,
  scannedTable,
  knownTable,
}: {
  tenantSlug: string;
  /** Table lue dans l'adresse, pas encore verifiee. */
  scannedTable: string | undefined;
  /**
   * La meme, si elle existe dans ce restaurant. Absente alors qu'un QR a ete
   * scanne : la table d'un scan precedent est oubliee, la commande ne doit pas
   * partir a une table que le client a quittee. Si c'est la MEME table, elle est
   * gardee : la liste des tables est vide quand sa lecture echoue.
   */
  knownTable: string | undefined;
}) {
  if (!scannedTable) return null;
  const nonce = (await headers()).get('x-csp-nonce') ?? undefined;
  return (
    <script
      nonce={nonce}
      data-key={scannedTableCookieName(tenantSlug)}
      data-table={scannedTable}
      data-known={knownTable ? 'true' : undefined}
      dangerouslySetInnerHTML={{ __html: SAVE_SCANNED_TABLE }}
    />
  );
}
