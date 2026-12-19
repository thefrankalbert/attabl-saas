// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { SubscriptionBanners } from '../SubscriptionBanners';
import { PermissionsProvider } from '@/contexts/PermissionsContext';
import { getEffectiveLevels } from '@/lib/permissions';
import type { PermissionMap, Poste } from '@/types/permission.types';

// Fait 7 et X18: "Choisir mon plan", "Voir les plans" et "Mettre a jour" la
// carte etaient montres a toute l'equipe, alors que /subscription exige
// billing.manage (niveau borne compris, BILLING_READ) et que le portail de
// facturation exige billing.manage EN ENTIER. Le message reste visible pour
// tous; seul le bouton suit les permissions.

const sub = { isFrozen: false, isPastDue: false, isInTrial: true };
vi.mock('@/contexts/SubscriptionContext', () => ({ useSubscription: () => sub }));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

afterEach(() => {
  Object.assign(sub, { isFrozen: false, isPastDue: false });
});

function renderAs(poste: Poste, overrides: PermissionMap = {}) {
  const levels = getEffectiveLevels({ postes: [poste], permission_overrides: overrides });
  return render(
    <PermissionsProvider postes={[poste]} levels={levels}>
      <SubscriptionBanners tenantSlug="resto" />
    </PermissionsProvider>,
  );
}

describe('SubscriptionBanners - bouton d action selon les permissions', () => {
  it('essai: aucun bandeau (la pastille de la barre du haut le remplace)', () => {
    const { container } = renderAs('owner');
    expect(container).toBeEmptyDOMElement();
  });

  it('gel: un caissier ne voit pas "voir les plans"', () => {
    sub.isFrozen = true;
    renderAs('cashier');
    expect(screen.getByText('expired')).toBeInTheDocument();
    expect(screen.queryByText('seePlans')).toBeNull();
  });

  it('gel: le gerant voit "voir les plans"', () => {
    sub.isFrozen = true;
    renderAs('manager');
    expect(screen.getByText('seePlans')).toBeInTheDocument();
  });

  it('impaye: le bouton de carte est reserve a qui a billing.manage en entier (proprietaire)', () => {
    sub.isPastDue = true;
    renderAs('owner');
    expect(screen.getByRole('button', { name: 'pastDueBannerAction' })).toBeInTheDocument();
  });

  it('impaye: le gerant lit le message mais ne voit pas le bouton de carte', () => {
    sub.isPastDue = true;
    renderAs('manager');
    expect(screen.queryByRole('button', { name: 'pastDueBannerAction' })).toBeNull();
  });

  it('impaye: un gerant avec permission_overrides billing.manage voit le bouton', () => {
    sub.isPastDue = true;
    renderAs('manager', { 'billing.manage': true });
    expect(screen.getByRole('button', { name: 'pastDueBannerAction' })).toBeInTheDocument();
  });

  // Cle Stripe de test en production: le portail refuse (503). Le bouton
  // menerait a un clic sans effet; il disparait, et le message renvoie au
  // contact au lieu de demander une mise a jour de carte impossible.
  it('impaye, carte fermee: le proprietaire lit le message de contact, sans bouton de carte', () => {
    sub.isPastDue = true;
    const levels = getEffectiveLevels({ postes: ['owner'], permission_overrides: {} });
    render(
      <PermissionsProvider postes={['owner']} levels={levels}>
        <SubscriptionBanners tenantSlug="resto" cardPaymentOpen={false} />
      </PermissionsProvider>,
    );
    expect(screen.getByText('pastDueBannerContact')).toBeInTheDocument();
    expect(screen.queryByText('pastDueBanner')).toBeNull();
    expect(screen.queryByRole('button', { name: 'pastDueBannerAction' })).toBeNull();
  });

  // Sur mobile la phrase tronquee ("Contactez-nous pour regu...") cachait la
  // consigne: le message doit pouvoir passer a la ligne.
  it('impaye: le message n est jamais tronque', () => {
    Object.assign(sub, { isPastDue: true });
    renderAs('owner');
    expect(screen.getByText('pastDueBanner')).not.toHaveClass('truncate');
  });

  it('impaye, carte ouverte: le message demande la mise a jour de la carte', () => {
    sub.isPastDue = true;
    renderAs('owner');
    expect(screen.getByText('pastDueBanner')).toBeInTheDocument();
    expect(screen.queryByText('pastDueBannerContact')).toBeNull();
  });
});
