import type { KitchenOrder } from '@/types/admin.types';

/**
 * Rich mock data for KDS demo mode.
 * Displayed when no real orders exist or when demo toggle is on.
 */
export const MOCK_ORDERS: KitchenOrder[] = [
  {
    id: 'mock-1',
    order_number: '047',
    table_number: '12',
    status: 'pending',
    service_type: 'dine_in',
    created_at: new Date(Date.now() - 3 * 60 * 1000).toISOString(),
    notes: 'Allergie aux noix \u2014 table VIP',
    items: [
      {
        id: 'm1',
        name: 'Tartare de Saumon',
        quantity: 2,
        item_status: 'pending',
        course: 'appetizer',
      },
      {
        id: 'm2',
        name: 'Entrecôte Grillée',
        quantity: 1,
        item_status: 'pending',
        course: 'main',
        notes: 'Cuisson saignante',
        modifiers: [{ name: 'Sauce béarnaise' }],
      },
      {
        id: 'm3',
        name: 'Risotto Truffe',
        quantity: 1,
        item_status: 'pending',
        course: 'main',
      },
      {
        id: 'm4',
        name: 'Frites Maison',
        quantity: 2,
        item_status: 'pending',
        course: 'main',
      },
    ],
    tenant_id: 'mock',
  },
  {
    id: 'mock-2',
    order_number: '045',
    table_number: '05',
    status: 'preparing',
    service_type: 'dine_in',
    created_at: new Date(Date.now() - 14 * 60 * 1000).toISOString(),
    items: [
      {
        id: 'm5',
        name: 'Pizza Margherita',
        quantity: 1,
        item_status: 'preparing',
        course: 'main',
        customer_notes: 'Sans olives, extra mozzarella',
      },
      {
        id: 'm6',
        name: 'Tiramisu',
        quantity: 2,
        item_status: 'pending',
        course: 'dessert',
      },
    ],
    tenant_id: 'mock',
  },
  {
    id: 'mock-4',
    order_number: '044',
    table_number: '03',
    status: 'preparing',
    service_type: 'takeaway',
    created_at: new Date(Date.now() - 8 * 60 * 1000).toISOString(),
    items: [
      {
        id: 'm9',
        name: 'Burger Classic',
        quantity: 2,
        item_status: 'ready',
        course: 'main',
      },
      {
        id: 'm10',
        name: 'Onion Rings',
        quantity: 1,
        item_status: 'preparing',
        course: 'main',
      },
    ],
    tenant_id: 'mock',
  },
  {
    id: 'mock-3',
    order_number: '042',
    table_number: '08',
    status: 'ready',
    service_type: 'room_service',
    room_number: '304',
    created_at: new Date(Date.now() - 22 * 60 * 1000).toISOString(),
    ready_at: new Date(Date.now() - 4 * 60 * 1000).toISOString(),
    items: [
      {
        id: 'm7',
        name: 'Salade César',
        quantity: 1,
        item_status: 'ready',
        course: 'appetizer',
      },
      {
        id: 'm8',
        name: 'Fondant Chocolat',
        quantity: 2,
        item_status: 'ready',
        course: 'dessert',
      },
    ],
    tenant_id: 'mock',
  },
];
