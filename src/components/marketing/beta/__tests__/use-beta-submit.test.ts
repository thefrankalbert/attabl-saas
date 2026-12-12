import { describe, it, expect, vi } from 'vitest';

vi.mock('@/app/actions/beta-feedback', () => ({ actionSubmitBetaFeedback: vi.fn() }));

import { extraireCode } from '../use-beta-submit';

describe('extraireCode', () => {
  it("retire ?code de l'adresse et garde le reste", () => {
    expect(
      extraireCode('https://attabl.com/beta/retours?code=secret-12345&utm_source=wa#x'),
    ).toEqual({ code: 'secret-12345', adresse: '/beta/retours?utm_source=wa#x' });
  });

  it('sans code : rien a faire', () => {
    expect(extraireCode('https://attabl.com/beta/retours?utm_source=wa')).toBeNull();
  });
});
