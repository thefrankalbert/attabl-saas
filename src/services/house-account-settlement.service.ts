import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from './errors';
import { createOrderAnnotationService } from './order-annotation.service';
import { createPaymentService } from './payment.service';
import { ACTIVE_PAYMENT_METHOD_IDS, type PaymentMethodId } from '@/lib/payments/methods';
import {
  paymentReferenceFor,
  paymentReferenceIssue,
} from '@/lib/validations/payment-reference.schema';

/**
 * Solder une ardoise = ENCAISSER ce qu'elle doit, puis la fermer.
 *
 * Audit du 2026-11-10 (C-054). "Solder" ne faisait que poser l'etiquette
 * `settled` sur l'ardoise: aucune ligne n'entrait au registre des paiements, les
 * commandes restaient impayees, et l'ecran affichait "Soldee" a cote de "reste
 * du 3 500 FCFA". L'argent reçu du client n'apparaissait jamais dans le chiffre
 * d'affaires, et l'ardoise fermee ne permettait plus de retrouver la dette.
 *
 * Le solde de chaque commande est LU AU REGISTRE au moment de solder (du moins
 * le net deja encaisse): une commande payee en partie n'est encaissee que de
 * son reste. Si une commande echoue, l'ardoise reste ouverte et un second essai
 * ne reprend que ce qui manque, puisque le reste est recalcule a chaque fois.
 */
interface SettleInput {
  settledBy?: string | null;
  /** Moyen reel du reglement (audit PC-01): jamais suppose espaces. */
  method: PaymentMethodId;
  /** Reference de la transaction, obligatoire pour le mobile money seulement. */
  reference?: string | null;
}

export interface HouseAccountSettlement {
  /** Nombre de commandes encaissees par ce solde. */
  orders: number;
  /** Montant total entre au registre, en unites MINEURES. */
  collected: number;
}

/**
 * Cle d'idempotence STABLE d'un encaissement de solde: la meme ardoise et la
 * meme commande donnent toujours la meme cle (au format UUID, exige par la
 * colonne). Deux "Solder" simultanes (double clic, deux caisses) lisent le meme
 * reste du avant que l'un des deux n'ecrive: sans cle, chacun inserait son
 * paiement et la commande etait encaissee deux fois. Avec elle, l'index unique
 * (tenant_id, client_request_id) refuse le second, et `recordTender` le traite
 * comme un rejeu sans second mouvement de caisse.
 */
export function settlementRequestId(accountId: string, orderId: string): string {
  const h = createHash('sha256')
    .update(`house-account-settle:${accountId}:${orderId}`)
    .digest('hex');
  // Version 5 (derivee d'un nom) et variante RFC 4122, pour un UUID valide.
  const variante = ((parseInt(h.slice(16, 18), 16) & 0x3f) | 0x80).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variante}${h.slice(18, 20)}-${h.slice(20, 32)}`;
}

export function createHouseAccountSettlementService(supabase: SupabaseClient) {
  return {
    async settle(
      accountId: string,
      tenantId: string,
      { settledBy, method, reference }: SettleInput,
    ): Promise<HouseAccountSettlement> {
      // Audit PC-01: le moyen note au registre est celui que le caissier a
      // encaisse (especes, carte ou mobile money), jamais 'cash' par defaut:
      // un solde par carte gonflait les especes attendues du tiroir.
      if (!(ACTIVE_PAYMENT_METHOD_IDS as readonly string[]).includes(method)) {
        throw new ServiceError('Moyen de paiement inconnu', 'VALIDATION');
      }
      const referenceIssue = paymentReferenceIssue(method, reference);
      if (referenceIssue) throw new ServiceError(referenceIssue, 'VALIDATION');
      const paymentReference = paymentReferenceFor(method, reference);

      const { data: account, error: accountError } = await supabase
        .from('house_accounts')
        .select('id, status')
        .eq('id', accountId)
        .eq('tenant_id', tenantId)
        .maybeSingle();

      if (accountError) {
        throw new ServiceError("Erreur lors du chargement de l'ardoise", 'INTERNAL', accountError);
      }
      if (!account) {
        throw new ServiceError('Ardoise introuvable', 'NOT_FOUND');
      }
      // Deja soldee: un double clic ou un rejeu ne doit rien encaisser de plus.
      if (account.status === 'settled') {
        return { orders: 0, collected: 0 };
      }

      const { data: orders, error: ordersError } = await supabase
        .from('orders')
        .select('id, session_id')
        .eq('tenant_id', tenantId)
        .eq('house_account_id', accountId)
        .neq('status', 'cancelled')
        // Meme population que get_house_account_balances et que la garde en
        // base (guard_house_account_settle): tout sauf 'paid' et 'comp', un
        // statut NULL valant 'pending' (la colonne est nullable; `in` seul
        // excluait NULL et l'ardoise ne se soldait jamais). Une commande
        // 'refunded' etait sautee ici alors que les soldes la comptaient
        // encore due (revue L007, B50).
        .or('payment_status.is.null,payment_status.in.(pending,partial,refunded)');

      if (ordersError) {
        throw new ServiceError(
          "Erreur lors du chargement des commandes de l'ardoise",
          'INTERNAL',
          ordersError,
        );
      }

      // Une reference de mobile money ne sert qu'UNE fois (decision du
      // proprietaire): la base ne tolere la meme que sur les commandes d'une
      // meme session de table. Sur plusieurs commandes sans session commune, le
      // 2e encaissement serait refuse apres le 1er: on refuse AVANT d'ecrire,
      // plutot que de laisser une ardoise a moitie encaissee.
      const payments = createPaymentService(supabase);
      if (paymentReference && (orders ?? []).length > 1) {
        // Seules comptent les commandes que ce solde va VRAIMENT encaisser (meme
        // regle que la boucle d'ecriture: reste > 0), pas celles deja reglees.
        const aPayer: Array<{ session_id?: string | null }> = [];
        for (const order of orders ?? []) {
          const s = await payments.getSummary(order.id as string, tenantId);
          if (s.due - s.net > 0) aPayer.push(order);
        }
        const sessions = new Set(aPayer.map((o) => o.session_id ?? null));
        if (aPayer.length > 1 && (sessions.size > 1 || sessions.has(null))) {
          throw new ServiceError(
            "Cette ardoise a plusieurs commandes qui ne viennent pas de la même table : une référence mobile money ne peut servir qu'une fois. Encaissez chaque commande depuis sa fiche avec sa référence, ou soldez en espèces ou par carte.",
            'CONFLICT',
          );
        }
      }

      let collected = 0;
      let settledOrders = 0;
      for (const order of orders ?? []) {
        const summary = await payments.getSummary(order.id as string, tenantId);
        const remaining = summary.due - summary.net;
        // Rien a encaisser (commande a 0, ou deja reglee au registre): elle ne
        // bloque pas le solde. La garde en base applique la meme regle.
        if (remaining <= 0) continue;
        // Un remboursement (partiel: 'partial', ou total: 'refunded') laisse un
        // reste. Ce reste est-il une dette ou de l'argent rendu volontairement ?
        // Le code ne peut pas le savoir: encaisser ferait repayer le client,
        // ignorer fermerait l'ardoise sur un solde non regle. On refuse donc de
        // solder et on laisse la decision a un humain, sur la fiche de la
        // commande: encaisser le reste (OrderPaymentPanel) ou l'annuler (bouton
        // "Annuler la commande", CancelOrderButton).
        if (summary.refunded > 0) {
          throw new ServiceError(
            "Une commande de cette ardoise a été remboursée. Encaissez son reste ou annulez-la depuis sa fiche, puis soldez l'ardoise.",
            'CONFLICT',
          );
        }
        const apres = await payments.recordTender(order.id as string, tenantId, {
          amount: remaining,
          method,
          reference: paymentReference,
          createdBy: settledBy ?? null,
          clientRequestId: settlementRequestId(accountId, order.id as string),
        });
        // On juge sur le REGISTRE relu, pas sur l'appel: si la cle a deja servi
        // (rejeu, ou cle prise par une autre ecriture), aucun paiement n'est
        // entre et il reste un solde. Fermer l'ardoise la-dessus cacherait une
        // dette.
        if (apres.due - apres.net > 0) {
          throw new ServiceError(
            "Le solde d'une commande n'a pas pu être encaissé. L'ardoise reste ouverte.",
            'CONFLICT',
          );
        }
        collected += Math.max(0, apres.net - summary.net);
        settledOrders += 1;
      }

      // Seulement une fois TOUT encaisse: une ardoise fermee ne doit plus rien.
      await createOrderAnnotationService(supabase).settleHouseAccount(accountId, tenantId, {
        settledBy,
      });

      return { orders: settledOrders, collected };
    },
  };
}
