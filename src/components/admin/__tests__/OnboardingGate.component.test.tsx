// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

const nav = vi.hoisted(() => ({ pathname: '' }));
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

import { OnboardingGate } from '../OnboardingGate';

const ouvrir = (pathname: string, tenantSlug: string | null) => {
  nav.pathname = pathname;
  return render(<OnboardingGate tenantSlug={tenantSlug}>espace</OnboardingGate>);
};

describe('OnboardingGate', () => {
  it.each(['/sites/resto/admin', '/sites/resto/admin/pos', '/admin', '/admin/orders'])(
    'installation inachevee, %s: envoye la finir',
    (chemin) => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      expect(() => ouvrir(chemin, 'resto')).toThrow(/REDIRECT:.*\/onboarding\?site=resto$/);
      vi.restoreAllMocks();
    },
  );

  it.each(['/sites/resto/admin/subscription', '/admin/subscription'])(
    'installation inachevee, %s: la page d abonnement s ouvre',
    (chemin) => {
      ouvrir(chemin, 'resto');
      expect(screen.getByText('espace')).toBeInTheDocument();
    },
  );

  it('rien a finir: l espace s ouvre', () => {
    ouvrir('/sites/resto/admin', null);
    expect(screen.getByText('espace')).toBeInTheDocument();
  });
});
