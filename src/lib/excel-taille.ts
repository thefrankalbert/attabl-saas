import JSZip from 'jszip';

/** Plafond d'un classeur une fois decompresse. Un .xlsx de 5 Mo reste loin en dessous. */
export const MAX_UNZIPPED_BYTES = 100 * 1024 * 1024;

export const WORKBOOK_REJECTED = 'WORKBOOK_REJECTED';

/** Message montre au restaurateur, le meme pour les trois imports. */
export const WORKBOOK_REJECTED_MESSAGE = 'Le fichier Excel est illisible ou trop volumineux';

/**
 * `internalStream` est une methode publique et documentee de jszip, absente de
 * ses types: on ne decrit ici que ce dont le compte a besoin.
 */
interface FluxInterne {
  on(evenement: 'data', suite: (chunk: Uint8Array) => void): FluxInterne;
  on(evenement: 'error' | 'end', suite: () => void): FluxInterne;
  pause(): FluxInterne;
  resume(): FluxInterne;
}
interface EntreeEnFlux {
  internalStream(type: 'uint8array'): FluxInterne;
}

/**
 * Refuse un classeur dont le contenu depasse `max` une fois decompresse.
 *
 * Un .xlsx est une archive zip: 5 Mo envoyes peuvent en devenir plusieurs
 * milliers en memoire. Le compte est fait par jszip, le lecteur dont exceljs se
 * sert, avec le meme appel: ce qui est compte ici est exactement ce qui sera lu
 * ensuite. Chaque entree est decompressee en flux, et le flux est arrete des
 * que le plafond est passe.
 *
 * ponytail: le classeur est decompresse deux fois (ici, puis par exceljs). A
 * revoir seulement si l'import devient lent sur de gros classeurs.
 */
export async function assertUnzippedSizeWithin(
  buffer: ArrayBuffer,
  max: number = MAX_UNZIPPED_BYTES,
): Promise<void> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    // Illisible pour jszip, donc pour exceljs aussi: il le refusera de lui-meme.
    return;
  }

  let left = max;
  for (const file of Object.values(zip.files)) {
    if (file.dir) continue;
    await new Promise<void>((resolve, reject) => {
      const stream = (file as unknown as EntreeEnFlux).internalStream('uint8array');
      stream
        .on('data', (chunk) => {
          left -= chunk.length;
          if (left < 0) {
            stream.pause();
            reject(new Error(WORKBOOK_REJECTED));
          }
        })
        .on('error', () => reject(new Error(WORKBOOK_REJECTED)))
        .on('end', () => resolve())
        .resume();
    });
  }
}
