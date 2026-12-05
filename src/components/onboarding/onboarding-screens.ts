import {
  CheckmarkCircle02Icon,
  Location01Icon,
  MenuRestaurantIcon,
  PaintBoardIcon,
  QrCode01Icon,
  Rocket01Icon,
  Store01Icon,
  TableIcon,
} from '@hugeicons/core-free-icons';
import type { IconSvgElement } from '@hugeicons/react';

import type { PhaseDefinition, ScreenKey } from './onboarding-steps';

/** One screen of the studio, flattened out of the phases (display only). */
export interface FlatScreen {
  key: ScreenKey;
  phase: number;
  sub: number;
}

export function flattenScreens(phases: PhaseDefinition[]): FlatScreen[] {
  return phases.flatMap((p, pi) =>
    p.subScreens.map((key, si) => ({ key, phase: pi + 1, sub: si })),
  );
}

export const SCREEN_ICONS: Record<ScreenKey, IconSvgElement> = {
  establishment: Store01Icon,
  branding: PaintBoardIcon,
  details: Location01Icon,
  tables: TableIcon,
  menu: MenuRestaurantIcon,
  qr: QrCode01Icon,
  summary: Rocket01Icon,
};

export const DONE_ICON = CheckmarkCircle02Icon;
