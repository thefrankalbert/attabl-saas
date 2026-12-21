import { describe, it, expect } from 'vitest';
import { chevaletTaglineMaxWidthCm, CHEVALET_W_CM } from '../chevalet-layout';

describe('chevaletTaglineMaxWidthCm', () => {
  it('s arrete avant le QR quand il est a droite et sous la ligne', () => {
    expect(chevaletTaglineMaxWidthCm({ x: 1, y: 5 }, { x: 14.5, y: 0.8, width: 6 })).toBeCloseTo(
      13,
    );
  });
  it('va jusqu au bord quand le QR est sous le texte', () => {
    expect(chevaletTaglineMaxWidthCm({ x: 1, y: 8 }, { x: 14.5, y: 0.8, width: 6 })).toBeCloseTo(
      CHEVALET_W_CM - 1 - 0.5,
    );
  });
  it('va jusqu au bord quand le QR est a gauche du texte', () => {
    expect(chevaletTaglineMaxWidthCm({ x: 10, y: 2 }, { x: 1, y: 0.8, width: 6 })).toBeCloseTo(
      CHEVALET_W_CM - 10 - 0.5,
    );
  });
  it('ne descend jamais sous 1 cm', () => {
    expect(chevaletTaglineMaxWidthCm({ x: 5, y: 1 }, { x: 5.2, y: 0.8, width: 6 })).toBe(1);
  });
});
