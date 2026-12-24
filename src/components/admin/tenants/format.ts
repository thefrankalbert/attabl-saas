import { formatCurrency } from '@/lib/utils/currency';
import { contrastRatio } from '@/lib/utils/wcag';

/** Montant d'un restaurant; le code de devise est ajoute quand elles different. */
export function money(amount: number, currency: string | null | undefined, showCode = false) {
  const text = formatCurrency(amount, currency);
  return showCode ? `${text} (${(currency || 'XAF').toUpperCase()})` : text;
}

export function timeOf(at: Date | string, locale: string): string {
  return new Date(at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
}

/** Couleur du restaurant en fond, texte lisible dessus. */
export function brandStyle(color: string | null | undefined) {
  if (!color || !/^#[0-9a-f]{6}$/i.test(color)) return undefined;
  return {
    backgroundColor: color,
    color: contrastRatio(color, '#ffffff') >= 4.5 ? '#ffffff' : '#000000',
  };
}

export const ORDER_STATUS_KEY: Record<string, string> = {
  pending: 'pending',
  confirmed: 'confirmed',
  prep: 'preparing',
  ready: 'ready',
  delivered: 'delivered',
  cancelled: 'cancelled',
};

/** Boutons a 44px au tactile (maquette validee). */
export const BUTTON_SIZE = 'h-9 pointer-coarse:h-11';
export const ICON_SIZE = 'size-9 pointer-coarse:size-11';
