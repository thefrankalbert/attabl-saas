'use client';

import { useCallback, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import type { PlanPosition } from './use-plan-positions';

const DRAG_THRESHOLD = 4;
const EDGE = 4;

interface DragState {
  tableId: string;
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  width: number;
  height: number;
  moved: boolean;
}

interface LivePosition extends PlanPosition {
  tableId: string;
}

/**
 * Deplacement d'une table du plan au pointeur (souris, doigt, stylet), actif
 * seulement en mode "Modifier la disposition". La position n'est ecrite qu'au
 * relachement, apres un vrai deplacement (seuil de 4 px), via `onCommit`.
 */
export function usePlanDrag(
  editMode: boolean,
  canvasRef: RefObject<HTMLDivElement | null>,
  onCommit: (tableId: string, position: PlanPosition) => void,
) {
  const stateRef = useRef<DragState | null>(null);
  const [live, setLive] = useState<LivePosition | null>(null);

  const onPointerDown = useCallback(
    (
      e: ReactPointerEvent<HTMLElement>,
      tableId: string,
      origin: PlanPosition,
      size: { w: number; h: number },
    ) => {
      if (!editMode) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      stateRef.current = {
        tableId,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        originX: origin.x,
        originY: origin.y,
        width: size.w,
        height: size.h,
        moved: false,
      };
    },
    [editMode],
  );

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const s = stateRef.current;
      if (!s || e.pointerId !== s.pointerId) return;
      const dx = e.clientX - s.startX;
      const dy = e.clientY - s.startY;
      if (!s.moved && Math.abs(dx) + Math.abs(dy) < DRAG_THRESHOLD) return;
      s.moved = true;
      const canvas = canvasRef.current;
      const maxX = Math.max(EDGE, (canvas?.clientWidth ?? 0) - s.width - EDGE);
      const maxY = Math.max(EDGE, (canvas?.clientHeight ?? 0) - s.height - EDGE);
      setLive({
        tableId: s.tableId,
        x: Math.min(maxX, Math.max(EDGE, s.originX + dx)),
        y: Math.min(maxY, Math.max(EDGE, s.originY + dy)),
      });
    },
    [canvasRef],
  );

  const onPointerUp = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const s = stateRef.current;
      if (!s || e.pointerId !== s.pointerId) return;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      if (s.moved && live) onCommit(s.tableId, { x: live.x, y: live.y });
      stateRef.current = null;
      setLive(null);
    },
    [live, onCommit],
  );

  return { live, onPointerDown, onPointerMove, onPointerUp };
}
