import type { ChevaletConfig } from '@/types/supports.types';

/** Dimensions du chevalet imprime, en cm (apercu et PDF). */
export const CHEVALET_W_CM = 21.7;
export const CHEVALET_H_CM = 11;
const MARGIN_CM = 0.5;
const MIN_WIDTH_CM = 1;

/**
 * Largeur maximale (cm) du texte de description : jusqu'au bord droit, ou jusqu'au
 * QR code quand celui-ci est a droite du texte et descend sous sa ligne de depart.
 * Meme calcul pour l'apercu et le PDF, sinon le texte imprime passe sous le QR.
 */
export function chevaletTaglineMaxWidthCm(
  tagline: Pick<ChevaletConfig['tagline'], 'x' | 'y'>,
  qr: Pick<ChevaletConfig['qrCode'], 'x' | 'y' | 'width'>,
): number {
  const qrBlocks = qr.x > tagline.x && tagline.y < qr.y + qr.width;
  const right = qrBlocks ? qr.x : CHEVALET_W_CM;
  return Math.max(MIN_WIDTH_CM, right - tagline.x - MARGIN_CM);
}
