'use client';

import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Keeps keyboard focus inside a hand-built modal layer while it is open: moves
 * focus in on open, cycles Tab / Shift+Tab within it, and gives focus back to
 * what had it on close. Radix dialogs do this themselves; the full-screen POS
 * layers (payment, item options, "A encaisser") are not Radix dialogs.
 */
export function useFocusTrap(ref: RefObject<HTMLElement | null>, active: boolean): void {
  // The trigger is read at render time: a field with `autoFocus` takes focus at
  // commit, so by the time the effect runs `document.activeElement` is the field.
  const trigger = useRef<HTMLElement | null | undefined>(undefined);
  if (typeof document !== 'undefined' && (!active || trigger.current === undefined)) {
    trigger.current = document.activeElement as HTMLElement | null;
  }

  useEffect(() => {
    const container = ref.current;
    if (!active || !container) return;
    // A field with `autoFocus` already took focus when the layer mounted: keep
    // it there (opening the mobile keyboard) instead of focusing the container.
    const focused = document.activeElement as HTMLElement | null;
    const alreadyInside = focused !== null && container.contains(focused);
    const opener = trigger.current ?? null;
    const previous = opener !== null && !container.contains(opener) ? opener : null;
    if (!alreadyInside) container.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const items = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const current = document.activeElement;
      if (e.shiftKey && (current === first || current === container)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && current === last) {
        e.preventDefault();
        first.focus();
      }
    };
    container.addEventListener('keydown', onKeyDown);
    return () => {
      container.removeEventListener('keydown', onKeyDown);
      previous?.focus?.();
    };
  }, [ref, active]);
}
