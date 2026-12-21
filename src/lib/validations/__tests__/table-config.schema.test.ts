import { describe, it, expect } from 'vitest';
import {
  zoneSchema,
  addTablesSchema,
  tableCapacitySchema,
  DEFAULT_TABLE_CAPACITY,
  TABLE_CAPACITY_OPTIONS,
} from '../table-config.schema';

describe('zoneSchema', () => {
  it('accepts valid zone', () => {
    const result = zoneSchema.safeParse({
      name: 'Interieur',
      prefix: 'INT',
      tableCount: 10,
    });
    expect(result.success).toBe(true);
  });

  it('rejects empty name', () => {
    const result = zoneSchema.safeParse({
      name: '',
      prefix: 'INT',
      tableCount: 5,
    });
    expect(result.success).toBe(false);
  });

  it('rejects prefix longer than 5 chars', () => {
    const result = zoneSchema.safeParse({
      name: 'Interieur',
      prefix: 'INTERIEUR',
      tableCount: 5,
    });
    expect(result.success).toBe(false);
  });

  it('rejects zero tables', () => {
    const result = zoneSchema.safeParse({
      name: 'Terrasse',
      prefix: 'TER',
      tableCount: 0,
    });
    expect(result.success).toBe(false);
  });

  it('accepts optional capacity', () => {
    const result = zoneSchema.safeParse({
      name: 'VIP',
      prefix: 'VIP',
      tableCount: 4,
      defaultCapacity: 6,
    });
    expect(result.success).toBe(true);
  });
});

describe('addTablesSchema', () => {
  it('without a capacity, tables get the default 4 seats', () => {
    const result = addTablesSchema.safeParse({
      zone_id: '123e4567-e89b-12d3-a456-426614174000',
      count: 2,
    });
    expect(result.success && result.data.capacity).toBe(4);
  });

  it('accepts valid add tables input', () => {
    const result = addTablesSchema.safeParse({
      zone_id: '123e4567-e89b-12d3-a456-426614174000',
      count: 5,
      capacity: 4,
    });
    expect(result.success).toBe(true);
  });

  it('rejects count above 50', () => {
    const result = addTablesSchema.safeParse({
      zone_id: '123e4567-e89b-12d3-a456-426614174000',
      count: 51,
      capacity: 2,
    });
    expect(result.success).toBe(false);
  });
});

// Defaut 6 (Le Restaurant, 18/12) : une capacite permise s'affiche toujours dans
// la grille Reglages > Tables, et la valeur par defaut est 4 partout.
describe('capacite des tables', () => {
  it('la grille propose chaque valeur de 1 a 20, rien au-dela', () => {
    expect(TABLE_CAPACITY_OPTIONS).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    for (const n of TABLE_CAPACITY_OPTIONS) {
      expect(tableCapacitySchema.safeParse(n).success).toBe(true);
    }
    expect(tableCapacitySchema.safeParse(21).success).toBe(false);
  });

  it('4 places par defaut', () => {
    expect(DEFAULT_TABLE_CAPACITY).toBe(4);
  });
});
