import { getTranslations } from 'next-intl/server';
import fr from '@/messages/fr-FR.json';

/** Texte francais d'un refus -> sa cle dans `orderRefusals`. */
const KEY_BY_FRENCH_TEXT = new Map(
  (Object.entries(fr.orderRefusals) as [keyof typeof fr.orderRefusals, string][]).map(
    ([key, text]) => [text, key],
  ),
);

/**
 * Un refus de commande ou de paiement, dans la langue de la personne.
 *
 * Les services levent leurs refus en francais ; c'est ici, au moment de
 * repondre, qu'ils sont traduits. Un texte absent de `orderRefusals` part tel
 * quel : `order-refusal.test.ts` verifie qu'il n'en reste aucun.
 */
export async function orderRefusal(message: string): Promise<string> {
  const key = KEY_BY_FRENCH_TEXT.get(message);
  if (!key) return message;
  try {
    return (await getTranslations('orderRefusals'))(key);
  } catch {
    // Hors requete (tests, taches) : pas de langue connue.
    return message;
  }
}
