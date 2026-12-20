import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from '../errors';
import { logger } from '@/lib/logger';
import { toMinorUnits } from '@/lib/utils/money';
import type { CreateOrderInput, CreateOrderResult } from './order-types';
import { verifiedPriceKey } from './verified-price-key';
import { minorOrderAmounts } from './minor-order-amounts';

export function createCreationMethods(supabase: SupabaseClient) {
  return {
    /**
     * Returns an existing order for a client-minted idempotency key, or null.
     * Used to short-circuit an offline-replayed order BEFORE any side effect
     * (coupon claim, order creation) so a replay never duplicates the order.
     */
    async findOrderByClientRequestId(
      tenantId: string,
      clientRequestId: string,
    ): Promise<CreateOrderResult | null> {
      const { data, error } = await supabase
        .from('orders')
        .select('id, order_number, total, awaiting_validation')
        .eq('tenant_id', tenantId)
        .eq('client_request_id', clientRequestId)
        .maybeSingle();

      if (error) {
        throw new ServiceError('Erreur lors de la vérification de la commande', 'INTERNAL', error);
      }
      if (!data) return null;

      return {
        orderId: data.id as string,
        orderNumber: data.order_number as string,
        total: data.total as number,
        awaitingValidation: data.awaiting_validation === true,
      };
    },

    /**
     * Creates an order with its items atomically via a DB function.
     * The entire operation runs in a single PostgreSQL transaction -
     * if item insertion fails, the order is automatically rolled back.
     *
     * Idempotent when input.clientRequestId is set: a replay returns the
     * already-created order (the DB function dedupes on (tenant, key)).
     *
     * The order number (CMD-YYYYMMDD-NNN, per restaurant and service day) is
     * given by the database INSIDE the creation transaction (migration
     * 20261204130400): a failed creation leaves no gap, and there is no
     * "out of sequence" fallback number any more.
     */
    async createOrderWithItems(input: CreateOrderInput): Promise<CreateOrderResult> {
      // Money crosses the boundary here: CreateOrderInput carries MAJOR-unit
      // amounts (menu prices, computed pricing) and the DB stores integer MINOR
      // units. Convert every transactional amount with the order's currency.
      //
      // F2: la devise n'est plus OPTIONNELLE sur ce chemin. `toMinorUnits(x,
      // undefined)` retombait silencieusement sur XAF (zero decimale): pour un
      // tenant en EUR, 12,50 devenait 13, relu 0,13 EUR. Un repli silencieux sur
      // une devise a zero decimale est une erreur d'un facteur 100 qui ne laisse
      // aucune trace. Un appelant qui l'oublie doit echouer bruyamment, pas
      // ecrire un montant faux dans le registre.
      const currency = input.display_currency;
      if (!currency) {
        throw new ServiceError(
          'Devise de comptabilisation manquante à la création de commande',
          'VALIDATION',
        );
      }

      // Build items array for the DB function
      const itemsJson = input.items.map((item, index) => {
        // Libelles de la carte (voir VerifiedLineLabels). Le repli sur ceux du
        // client ne sert qu'aux appelants qui ne valident pas (tests unitaires).
        const labels = input.verifiedLabels?.[index];
        const parts: string[] = [];
        if (item.selectedVariant) parts.push(labels?.variantName ?? item.selectedVariant.name_fr);
        if (item.selectedOption) parts.push(item.selectedOption.name_fr);
        if (item.customerNotes) parts.push(item.customerNotes);
        const combinedNotes = parts.length > 0 ? parts.join(' - ') : null;

        return {
          menu_item_id: item.id,
          item_name: labels?.name ?? item.name,
          item_name_en: (labels ? labels.nameEn : item.name_en) || null,
          quantity: item.quantity,
          // price_at_order: server-verified MAJOR menu price -> integer minor units.
          price_at_order: toMinorUnits(
            input.verifiedPrices?.get(verifiedPriceKey(item)) ?? item.price,
            currency,
          ),
          customer_notes: combinedNotes,
          modifiers: labels?.modifiers ?? item.modifiers ?? [],
          // Taille vendue, pour deduire le stock de cette taille (lot A). La base
          // refuse une taille qui n'appartient pas a l'article.
          variant_id: labels ? labels.variantId : (item.selectedVariant?.id ?? null),
          course: item.course || null,
          preparation_zone: input.itemPreparationZones?.get(item.id) || 'kitchen',
        };
      });

      // Les montants partent des PARTIES en unites mineures, et le total en est
      // la somme: la base refuse un total qui ne correspond pas aux lignes
      // (migrations/20261204140000_creation_commande_total_verifie.sql, meme
      // formule). Convertir le total majeur a part
      // pouvait s'ecarter d'une unite (remise en pourcentage arrondie).
      const amounts = minorOrderAmounts(itemsJson, input, currency);

      const { data, error } = await supabase.rpc('create_order_with_items', {
        p_tenant_id: input.tenantId,
        p_order_number: null,
        p_total: amounts.total,
        p_table_number: input.tableNumber || null,
        p_customer_name: input.customerName || null,
        p_customer_phone: input.customerPhone || null,
        p_notes: input.notes || null,
        p_service_type: input.service_type || 'dine_in',
        p_room_number: input.room_number || null,
        p_delivery_address: input.delivery_address || null,
        p_subtotal: amounts.subtotal,
        p_tax_amount: amounts.tax,
        p_service_charge_amount: amounts.serviceCharge,
        p_discount_amount: amounts.discount,
        p_tip_amount: toMinorUnits(input.tip_amount ?? 0, currency),
        p_coupon_id: input.coupon_id || null,
        p_server_id: input.server_id ?? null,
        p_display_currency: input.display_currency || null,
        p_preparation_zone: input.preparation_zone || 'kitchen',
        p_items: itemsJson,
        p_client_request_id: input.clientRequestId ?? null,
        p_awaiting_validation: input.awaitingValidation === true,
      });

      if (error) {
        logger.error('Atomic order creation failed', error);
        throw new ServiceError('Erreur lors de la création de la commande', 'INTERNAL', error);
      }

      const result = data as {
        orderId: string;
        orderNumber: string;
        total: number;
        deduplicated?: boolean;
      };

      return {
        orderId: result.orderId,
        orderNumber: result.orderNumber,
        total: result.total,
        deduplicated: result.deduplicated === true,
      };
    },
  };
}
