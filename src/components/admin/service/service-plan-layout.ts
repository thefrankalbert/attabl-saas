import type { PlanPosition } from './use-plan-positions';

/** Geometrie du plan de salle, en pixels (le format des positions sauvegardees est en pixels). */
export const PLAN_PAD = 24;
const COLS = 4;
const CELL_W = 136;
const CELL_H = 112;

export interface PlanTableSize {
  w: number;
  h: number;
  /** Classes de taille et de forme: rond jusqu'a 4 couverts, carre arrondi au-dessus. */
  cls: string;
}

export function planTableSize(capacity: number): PlanTableSize {
  if (capacity <= 2) return { w: 64, h: 64, cls: 'size-16 rounded-full' };
  if (capacity <= 4) return { w: 80, h: 80, cls: 'size-20 rounded-full' };
  return { w: 112, h: 80, cls: 'h-20 w-28 rounded-xl' };
}

/** Place d'une table qui n'a jamais ete deplacee: grille reguliere, coin haut gauche. */
export function defaultPlanPosition(index: number): PlanPosition {
  return {
    x: PLAN_PAD + (index % COLS) * CELL_W,
    y: PLAN_PAD + Math.floor(index / COLS) * CELL_H,
  };
}

/** Dimensions minimales du plan: assez grand pour contenir toutes les tables. */
export function planExtent(boxes: Array<{ x: number; y: number; w: number; h: number }>): {
  width: number;
  height: number;
} {
  const width = boxes.reduce((m, b) => Math.max(m, b.x + b.w), 0) + PLAN_PAD;
  const height = boxes.reduce((m, b) => Math.max(m, b.y + b.h), 0) + PLAN_PAD;
  return { width, height };
}
