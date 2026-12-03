import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Jeton signe du QR d'une table (audit 2026-12-03, constat 3.3, decision D5).
 *
 * POURQUOI. Un numero de table se devine ("1", "2"...) : n'importe qui envoyait
 * une commande "sur place" depuis chez lui. Le QR imprime porte desormais un
 * jeton `k` = HMAC-SHA256(secret, "v1:<restaurant>:<table>:<version>"), tronque
 * a 22 caracteres base64url (132 bits). Il prouve qu'on a eu le QR sous les
 * yeux ; la version (`tables.qr_version`) le fait tourner : "Renouveler le QR"
 * invalide l'ancien.
 *
 * SECRET : `QR_TABLE_SIGNING_SECRET`, 32 caracteres au moins, serveur seulement.
 * Sans lui (ou trop court), AUCUN jeton n'est fabrique ni accepte, partout :
 * les commandes sur place par QR sont refusees avec un message clair, la vente
 * a emporter et la caisse continuent. Fermer est le seul choix sur : un secret
 * par defaut, connu de tous, ne prouverait rien. Le banc des parcours en tire un
 * au hasard a chaque passage (scripts/run-journeys-local.sh).
 * Le changer invalide tous les QR imprimes : ne pas le faire tourner sans
 * raison (pour un seul QR, utiliser la version de la table).
 */

const VERSION = 'v1';
const TOKEN_LENGTH = 22;
const MIN_SECRET_LENGTH = 32;

function secret(): string | null {
  const configured = process.env.QR_TABLE_SIGNING_SECRET;
  return configured && configured.length >= MIN_SECRET_LENGTH ? configured : null;
}

/** Le secret est-il utilisable ? Sans lui, pas de commande sur place par QR. */
export function isTableTokenConfigured(): boolean {
  return secret() !== null;
}

interface TableRef {
  tenantId: string;
  tableId: string;
  version: number;
}

/** Jeton du QR d'une table, ou `null` si le secret manque. */
export function signTableToken({ tenantId, tableId, version }: TableRef): string | null {
  const key = secret();
  if (!key) return null;
  return createHmac('sha256', key)
    .update(`${VERSION}:${tenantId}:${tableId}:${version}`)
    .digest('base64url')
    .slice(0, TOKEN_LENGTH);
}

/** Le jeton est-il celui de cette table, dans sa version courante ? */
export function verifyTableToken(token: string | undefined | null, table: TableRef): boolean {
  if (!token || token.length !== TOKEN_LENGTH) return false;
  const expected = signTableToken(table);
  if (!expected) return false;
  const given = Buffer.from(token);
  const wanted = Buffer.from(expected);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}
