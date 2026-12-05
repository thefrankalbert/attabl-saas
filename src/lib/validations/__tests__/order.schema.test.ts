import { describe, it, expect } from 'vitest';
import {
  createOrderSchema,
  createPOSOrderSchema,
  orderItemSchema,
  orderPreviewSchema,
} from '../order.schema';

describe('orderItemSchema', () => {
  const validItem = {
    id: '550e8400-e29b-41d4-a716-446655440000',
    name: 'Pizza Margherita',
    price: 12.5,
    quantity: 2,
  };

  it('should accept a valid order item', () => {
    const result = orderItemSchema.safeParse(validItem);
    expect(result.success).toBe(true);
  });

  it('should reject missing id', () => {
    const result = orderItemSchema.safeParse({ ...validItem, id: undefined });
    expect(result.success).toBe(false);
  });

  it('should reject non-UUID id', () => {
    const result = orderItemSchema.safeParse({ ...validItem, id: 'not-a-uuid' });
    expect(result.success).toBe(false);
  });

  it('should reject empty name', () => {
    const result = orderItemSchema.safeParse({ ...validItem, name: '' });
    expect(result.success).toBe(false);
  });

  it('should reject name exceeding 200 characters', () => {
    const result = orderItemSchema.safeParse({ ...validItem, name: 'a'.repeat(201) });
    expect(result.success).toBe(false);
  });

  it('should reject negative price', () => {
    const result = orderItemSchema.safeParse({ ...validItem, price: -1 });
    expect(result.success).toBe(false);
  });

  it('should reject zero quantity', () => {
    const result = orderItemSchema.safeParse({ ...validItem, quantity: 0 });
    expect(result.success).toBe(false);
  });

  it('should reject quantity over 100', () => {
    const result = orderItemSchema.safeParse({ ...validItem, quantity: 101 });
    expect(result.success).toBe(false);
  });

  it('should reject non-integer quantity', () => {
    const result = orderItemSchema.safeParse({ ...validItem, quantity: 1.5 });
    expect(result.success).toBe(false);
  });

  it('should accept optional fields', () => {
    const result = orderItemSchema.safeParse({
      ...validItem,
      name_en: 'Pizza Margherita',
      category_name: 'Pizzas',
      selectedOption: { name_fr: 'Extra fromage' },
      selectedVariant: { name_fr: 'Grande', price: 15 },
    });
    expect(result.success).toBe(true);
  });

  it('should reject selectedVariant with negative price', () => {
    const result = orderItemSchema.safeParse({
      ...validItem,
      selectedVariant: { name_fr: 'Grande', price: -5 },
    });
    expect(result.success).toBe(false);
  });
});

describe('orderPreviewSchema', () => {
  it('accepts items only', () => {
    const result = orderPreviewSchema.safeParse({
      items: [
        {
          id: '550e8400-e29b-41d4-a716-446655440000',
          name: 'Pizza',
          price: 10,
          quantity: 1,
        },
      ],
    });
    expect(result.success).toBe(true);
  });
});

describe('createOrderSchema', () => {
  const validItem = {
    id: '550e8400-e29b-41d4-a716-446655440000',
    name: 'Pizza',
    price: 10,
    quantity: 1,
  };

  it('should accept a valid order', () => {
    const result = createOrderSchema.safeParse({
      items: [validItem],
      tableNumber: '12',
    });
    expect(result.success).toBe(true);
  });

  it('should reject empty items array', () => {
    const result = createOrderSchema.safeParse({
      items: [],
    });
    expect(result.success).toBe(false);
  });

  it('should reject more than 50 items', () => {
    const items = Array.from({ length: 51 }, (_, i) => ({
      ...validItem,
      id: `550e8400-e29b-41d4-a716-44665544${String(i).padStart(4, '0')}`,
    }));
    const result = createOrderSchema.safeParse({ items });
    expect(result.success).toBe(false);
  });

  it('should accept optional notes', () => {
    const result = createOrderSchema.safeParse({
      items: [validItem],
      tableNumber: '12',
      notes: 'Sans oignons',
    });
    expect(result.success).toBe(true);
  });

  it('should reject notes exceeding 500 characters', () => {
    const result = createOrderSchema.safeParse({
      items: [validItem],
      notes: 'a'.repeat(501),
    });
    expect(result.success).toBe(false);
  });

  it('should accept optional customer details', () => {
    const result = createOrderSchema.safeParse({
      items: [validItem],
      tableNumber: '12',
      customerName: 'Jean Dupont',
      customerPhone: '+33612345678',
    });
    expect(result.success).toBe(true);
  });

  it('should reject tableNumber exceeding 50 characters', () => {
    const result = createOrderSchema.safeParse({
      items: [validItem],
      tableNumber: 'a'.repeat(51),
    });
    expect(result.success).toBe(false);
  });

  it('should accept an optional client_request_id (UUID)', () => {
    const result = createOrderSchema.safeParse({
      items: [validItem],
      tableNumber: '12',
      client_request_id: '11111111-2222-4333-8444-555555555555',
    });
    expect(result.success).toBe(true);
  });

  it('should reject a non-UUID client_request_id', () => {
    const result = createOrderSchema.safeParse({
      items: [validItem],
      client_request_id: 'not-a-uuid',
    });
    expect(result.success).toBe(false);
  });
});

describe('createPOSOrderSchema idempotency key', () => {
  const base = {
    table_number: '12',
    status: 'pending' as const,
    items: [{ menu_item_id: '550e8400-e29b-41d4-a716-446655440000', quantity: 1 }],
  };

  it('should accept an optional client_request_id (UUID)', () => {
    const result = createPOSOrderSchema.safeParse({
      ...base,
      client_request_id: '11111111-2222-4333-8444-555555555555',
    });
    expect(result.success).toBe(true);
  });

  it('should reject a non-UUID client_request_id', () => {
    const result = createPOSOrderSchema.safeParse({
      ...base,
      client_request_id: '123',
    });
    expect(result.success).toBe(false);
  });

  it('should accept a POS order without a client_request_id', () => {
    const result = createPOSOrderSchema.safeParse(base);
    expect(result.success).toBe(true);
  });
});

describe('createPOSOrderSchema payment reference (ordre 2026-12-05)', () => {
  const base = {
    status: 'pending' as const,
    items: [{ menu_item_id: '550e8400-e29b-41d4-a716-446655440000', quantity: 1 }],
  };

  it('accepte Moov Money avec sa reference', () => {
    const result = createPOSOrderSchema.safeParse({
      ...base,
      payment_method: 'moov_money',
      payment_reference: 'MOOV-2412',
    });
    expect(result.success).toBe(true);
    expect(result.success && result.data.payment_reference).toBe('MOOV-2412');
  });

  it('temoin negatif: une reference demesuree est refusee', () => {
    const result = createPOSOrderSchema.safeParse({
      ...base,
      payment_method: 'wave',
      payment_reference: 'A'.repeat(201),
    });
    expect(result.success).toBe(false);
  });
});

describe('order schema - destination required per service type (H5)', () => {
  const item = {
    id: '550e8400-e29b-41d4-a716-446655440000',
    name: 'Pizza',
    price: 10,
    quantity: 1,
  };

  // -- createOrderSchema (QR) --
  // Note: dine_in table requiredness is intentionally not enforced here yet
  // (storefront defaults to dine_in and table can be a legitimately-absent QR
  // scan) - it moves to Phase 1 with the table_id model. Here we cover the
  // delivery/room_service destinations which the schema does enforce.
  it('accepts dine_in without a table for now (enforced in Phase 1)', () => {
    const result = createOrderSchema.safeParse({ items: [item], service_type: 'dine_in' });
    expect(result.success).toBe(true);
  });

  it('rejects delivery without an address', () => {
    const result = createOrderSchema.safeParse({ items: [item], service_type: 'delivery' });
    expect(result.success).toBe(false);
  });

  it('accepts delivery with an address', () => {
    const result = createOrderSchema.safeParse({
      items: [item],
      service_type: 'delivery',
      delivery_address: 'Rue 12, Ouaga',
    });
    expect(result.success).toBe(true);
  });

  it('rejects room_service without a room number', () => {
    const result = createOrderSchema.safeParse({ items: [item], service_type: 'room_service' });
    expect(result.success).toBe(false);
  });

  it('accepts room_service with a room number', () => {
    const result = createOrderSchema.safeParse({
      items: [item],
      service_type: 'room_service',
      room_number: '204',
    });
    expect(result.success).toBe(true);
  });

  it('accepts takeaway without table/room/address', () => {
    const result = createOrderSchema.safeParse({ items: [item], service_type: 'takeaway' });
    expect(result.success).toBe(true);
  });

  // -- createPOSOrderSchema --
  it('rejects a POS delivery order without an address', () => {
    const result = createPOSOrderSchema.safeParse({
      table_number: 'CMD-1',
      status: 'pending',
      service_type: 'delivery',
      items: [{ menu_item_id: '550e8400-e29b-41d4-a716-446655440000', quantity: 1 }],
    });
    expect(result.success).toBe(false);
  });

  it('rejects a POS room_service order without a room', () => {
    const result = createPOSOrderSchema.safeParse({
      table_number: 'CMD-1',
      status: 'pending',
      service_type: 'room_service',
      items: [{ menu_item_id: '550e8400-e29b-41d4-a716-446655440000', quantity: 1 }],
    });
    expect(result.success).toBe(false);
  });
});

// Audit caisse 2026-11-15.
describe('createPOSOrderSchema: paiement et statut', () => {
  const base = {
    status: 'pending',
    service_type: 'takeaway',
    items: [{ menu_item_id: '550e8400-e29b-41d4-a716-446655440000', quantity: 1 }],
  };

  it('refuse un moyen de paiement hors de la liste de la base', () => {
    expect(
      createPOSOrderSchema.safeParse({ ...base, payment_method: 'mobile_money' }).success,
    ).toBe(false);
  });

  it('accepte un moyen connu (temoin)', () => {
    expect(createPOSOrderSchema.safeParse({ ...base, payment_method: 'cash' }).success).toBe(true);
  });

  it("ramene un ancien statut 'delivered' a 'pending': la caisse passe toujours par la cuisine", () => {
    const result = createPOSOrderSchema.safeParse({ ...base, status: 'delivered' });
    expect(result.success && result.data.status).toBe('pending');
  });
});
