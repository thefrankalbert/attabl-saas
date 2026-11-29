import { submitOrder } from '@/lib/offline/submit-order';

/**
 * OFF-12. Envoie un geste de cuisine par le dispositif outbox au lieu d'appeler
 * la Server Action en direct.
 *
 * Avant, l'ecran cuisine etait le seul poste a ne pas beneficier du hors ligne:
 * marquer 14 articles "prets" pendant une coupure, c'etait 14 erreurs rouges et
 * tout le travail perdu, alors que le meme geste au niveau COMMANDE etait deja
 * durable. Meme endpoint idempotent, meme cle rejouee a l'identique.
 *
 * `scopeKey` = la commande: les gestes d'une meme commande se rejouent DANS
 * L'ORDRE (OFF-08). Sans lui, un "tout pret" pourrait s'appliquer avant le
 * changement d'article qui le precede et l'ecran afficherait un etat incoherent.
 *
 * La forme de retour imite celle des Server Actions (`{ error }`) pour rester
 * un remplacement direct sur les appels existants. Une mise en file compte comme
 * un succes: l'action est durablement capturee, le bandeau de synchronisation
 * porte l'information de ce qui reste a envoyer.
 */
export async function sendKitchenMutationNow(
  body: Record<string, unknown>,
  orderId: string,
): Promise<{ error?: string }> {
  const result = await submitOrder({
    endpoint: '/api/orders/mutations',
    body,
    clientRequestId: crypto.randomUUID(),
    scopeKey: `order:${orderId}`,
  });
  if (result.status === 'sent' || result.status === 'queued') return {};
  return { error: result.error };
}
