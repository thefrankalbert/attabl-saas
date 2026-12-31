import { inflateRawSync } from 'node:zlib';

/** Plafond d'un classeur une fois decompresse. Un .xlsx de 5 Mo reste loin en dessous. */
export const MAX_UNZIPPED_BYTES = 100 * 1024 * 1024;

export const WORKBOOK_REJECTED = 'WORKBOOK_REJECTED';

/**
 * Refuse un classeur dont le contenu depasse `max` une fois decompresse.
 *
 * Un .xlsx est une archive zip: 5 Mo envoyes peuvent en devenir plusieurs
 * milliers en memoire. La taille annoncee dans l'archive se falsifie, donc
 * chaque entree est reellement decompressee, avec un plafond que zlib applique
 * lui-meme (`maxOutputLength`). Une archive que cette lecture ne comprend pas
 * est refusee, jamais passee telle quelle au lecteur de classeurs.
 *
 * ponytail: le fichier est decompresse deux fois (ici, puis par exceljs). A
 * revoir seulement si l'import devient lent sur de gros classeurs.
 */
export function assertUnzippedSizeWithin(
  buffer: ArrayBuffer,
  max: number = MAX_UNZIPPED_BYTES,
): void {
  const b = Buffer.from(buffer);
  const refuse = (): never => {
    throw new Error(WORKBOOK_REJECTED);
  };

  // Fin du repertoire central: dans les 22 derniers octets, plus un commentaire.
  let end = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
    if (b.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  // Pas une archive: le lecteur de classeurs la refusera de lui-meme.
  if (end < 0) return;

  const count = b.readUInt16LE(end + 10);
  let entry = b.readUInt32LE(end + 16);
  // Archive zip64: jamais necessaire sous la taille d'envoi autorisee.
  if (count === 0xffff || entry === 0xffffffff) refuse();

  let left = max;
  for (let n = 0; n < count; n++) {
    if (entry + 46 > b.length || b.readUInt32LE(entry) !== 0x02014b50) refuse();
    const method = b.readUInt16LE(entry + 10);
    const size = b.readUInt32LE(entry + 20);
    const local = b.readUInt32LE(entry + 42);
    if (size === 0xffffffff || local + 30 > b.length || b.readUInt32LE(local) !== 0x04034b50) {
      refuse();
    }
    const start = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    if (start + size > b.length) refuse();

    if (method === 0) {
      left -= size;
    } else if (method === 8 && size > 0) {
      if (left <= 0) refuse();
      try {
        left -= inflateRawSync(b.subarray(start, start + size), { maxOutputLength: left }).length;
      } catch {
        refuse();
      }
    } else if (method !== 8) {
      refuse();
    }
    if (left < 0) refuse();

    entry +=
      46 + b.readUInt16LE(entry + 28) + b.readUInt16LE(entry + 30) + b.readUInt16LE(entry + 32);
  }
}
