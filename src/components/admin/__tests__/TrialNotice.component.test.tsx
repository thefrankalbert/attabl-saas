// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { TrialNotice } from '../TrialNotice';
import { PermissionsProvider } from '@/contexts/PermissionsContext';
import { getEffectiveLevels } from '@/lib/permissions';
import type { Poste } from '@/types/permission.types';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function renderAs(poste: Poste, days: number) {
  const levels = getEffectiveLevels({ postes: [poste], permission_overrides: {} });
  const trialEndsAt = new Date(Date.now() + days * 86_400_000 - 3_600_000).toISOString();
  return render(
    <PermissionsProvider postes={[poste]} levels={levels}>
      <TrialNotice tenantSlug="resto" trialEndsAt={trialEndsAt} />
    </PermissionsProvider>,
  );
}

describe('TrialNotice', () => {
  it('le proprietaire ouvre la pastille: echeance, carte bancaire et choix de l offre', () => {
    renderAs('owner', 14);
    fireEvent.click(screen.getByRole('button', { name: 'pill' }));
    expect(screen.getByText('daysRemaining')).toBeInTheDocument();
    expect(screen.getByText('cardNotice')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'choosePlan' })).toHaveAttribute(
      'href',
      '/sites/resto/admin/subscription',
    );
  });

  it('un serveur ne la voit pas a plus de 3 jours', () => {
    const { container } = renderAs('waiter', 10);
    expect(container).toBeEmptyDOMElement();
  });

  it('un serveur la voit a 2 jours, sans lien vers les offres', () => {
    renderAs('waiter', 2);
    fireEvent.click(screen.getByRole('button', { name: 'pill' }));
    expect(screen.getByText('cardNotice')).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('l horloge arrondie a la minute n ajoute pas un jour a un essai qui vient de commencer', () => {
    // 30 s apres la minute: sans correction, 3 jours pile compteraient pour 4.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-19T10:00:30Z') });
    renderAs('waiter', 3 + 1 / 24);
    expect(screen.getByRole('button', { name: 'pill' })).toBeInTheDocument();
  });
});
