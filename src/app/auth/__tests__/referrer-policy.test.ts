import { describe, it, expect, vi } from 'vitest';

// Audit securite du 2026-12-13: une page dont le formulaire poste vers une
// route protegee par verifyOrigin ne doit PAS etre en `no-referrer`. Le
// navigateur enverrait `Origin: null` et la route repondrait 403 (constate au
// banc local sur /auth/recovery; meme cause sur /auth/confirm-email-change).
vi.mock('../../../styles/auth-theme.css', () => ({}));

import { metadata as recovery } from '../recovery/layout';
import { metadata as confirmEmailChange } from '../confirm-email-change/layout';

describe('politique de referent des pages qui postent vers une route verifyOrigin', () => {
  it.each([
    ['/auth/recovery', recovery],
    ['/auth/confirm-email-change', confirmEmailChange],
  ])('%s est en same-origin', (_page, metadata) => {
    expect(metadata.referrer).toBe('same-origin');
  });
});
