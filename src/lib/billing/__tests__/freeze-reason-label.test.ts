import { expect, it } from 'vitest';
import fr from '@/messages/fr-FR.json';
import { FREEZE_REASONS, freezeReasonLabel } from '../freeze-reason';

it('les refus du serveur et l ecran nomment chaque cause de gel avec les memes mots', () => {
  const ecran: Record<string, string> = fr.admin.platform.mobileMoney.freezeReasons;
  for (const reason of Object.values(FREEZE_REASONS)) {
    expect(freezeReasonLabel(reason), reason).toBe(ecran[reason]);
  }
  expect(freezeReasonLabel(null)).toBeNull();
  expect(freezeReasonLabel('inconnue')).toBeNull();
});
