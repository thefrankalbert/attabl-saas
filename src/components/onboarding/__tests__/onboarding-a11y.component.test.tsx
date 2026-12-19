// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';
import type { OnboardingData } from '@/app/onboarding/page';

// La vitrine reelle n'a pas besoin d'etre rendue pour verifier l'enveloppe decorative.
vi.mock('../preview/StorefrontPhone', () => ({ StorefrontPhone: () => null }));
let mockTheme: string | undefined = 'dark';
vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: mockTheme }) }));
import { CompleteZones } from '../tables/CompleteZones';
import { OnboardingLoadingSkeleton } from '../OnboardingLoadingSkeleton';
import { LaunchMenuUrl } from '../launch/LaunchMenuUrl';
import { OnboardingPreviewPane } from '../OnboardingPreviewPane';
import { OnboardingTopNav } from '../OnboardingTopNav';
import type { PhaseDefinition } from '../onboarding-steps';

/**
 * Contre-audit 5 (verification visuelle, axe-core): chaque champ de zone a son
 * etiquette, le lien a icone seule a un nom, l'apercu telephone decoratif est
 * masque aux lecteurs d'ecran.
 */
function wrap(node: React.ReactNode) {
  return render(
    <NextIntlClientProvider locale="fr-FR" messages={fr}>
      {node}
    </NextIntlClientProvider>,
  );
}

describe('accessibilite de l onboarding', () => {
  it('mode complet: nom, prefixe et nombre de tables relies a leur etiquette', () => {
    wrap(
      <CompleteZones
        zones={[{ name: 'Salle', prefix: 'SAL', tableCount: 4, defaultCapacity: 2 }]}
        issues={[]}
        updateZone={vi.fn()}
        addZone={vi.fn()}
        removeZone={vi.fn()}
      />,
    );
    expect(screen.getByLabelText(fr.onboarding.zoneTableCount)).toHaveValue(4);
    expect(screen.getByLabelText(fr.onboarding.zoneName)).toHaveValue('Salle');
    expect(screen.getByLabelText(fr.onboarding.zonePrefix)).toHaveValue('SAL');
  });

  it('le lien qui ouvre le menu a un nom accessible traduit', () => {
    wrap(<LaunchMenuUrl menuUrl="https://chez-awa.attabl.com" accentColor="#000" />);
    expect(screen.getByRole('link', { name: fr.onboarding.openMenuUrl })).toHaveAttribute(
      'href',
      'https://chez-awa.attabl.com',
    );
  });

  it('l apercu client est decoratif (aria-hidden) et inerte', () => {
    const { container } = wrap(
      <OnboardingPreviewPane
        t={(key: string) => key}
        data={
          { tenantName: 'Chez Awa', menuItems: [], currency: 'XOF' } as unknown as OnboardingData
        }
      />,
    );
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    expect(container.firstElementChild).toHaveAttribute('inert');
  });

  it('en-tete: boutons d etape et lien du logo nommes, meme quand le libelle est cache sur telephone', () => {
    const phases: PhaseDefinition[] = [
      { labelKey: 'phaseIdentity', subScreens: ['establishment'] },
      { labelKey: 'phaseMenu', subScreens: ['menu'] },
    ];
    // Fournisseur de traductions: le bouton de deconnexion lit `common`.
    wrap(
      <OnboardingTopNav
        phases={phases}
        phase={1}
        screens={[
          { key: 'establishment', phase: 1, sub: 0 },
          { key: 'menu', phase: 2, sub: 0 },
        ]}
        currentIndex={0}
        tenantName="Chez Awa"
        autoSaveStatus="idle"
        t={(key: string) => `t:${key}`}
        phaseIsComplete={() => false}
        goToPhase={vi.fn()}
      />,
    );
    // Le libelle visible est cache sous 640 px (`hidden sm:inline`) ; happy-dom
    // n'applique pas ce CSS, donc on exige le nom porte par aria-label.
    const phaseLabels = screen
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label'))
      .filter((label) => label?.startsWith('t:phase'));
    expect(phaseLabels).toEqual(['t:phaseIdentity', 't:phaseMenu']);
    const home = screen.getByRole('link', { name: 't:home' });
    expect(home).toHaveAttribute('aria-label', 't:home');
    expect(home).toHaveAttribute('href', '/');
  });

  it('nombre de tables: saisi au clavier, borne au relachement (defauts 5 et 25)', () => {
    const updateZone = vi.fn();
    wrap(
      <CompleteZones
        zones={[{ name: 'Salle', prefix: 'SAL', tableCount: 4, defaultCapacity: 2 }]}
        issues={[]}
        updateZone={updateZone}
        addZone={vi.fn()}
        removeZone={vi.fn()}
      />,
    );
    const field = screen.getByLabelText(fr.onboarding.zoneTableCount);
    fireEvent.change(field, { target: { value: '40' } });
    expect(updateZone).toHaveBeenLastCalledWith(0, 'tableCount', 40);
    // temoin negatif: hors bornes, rien n'est envoye pendant la saisie...
    updateZone.mockClear();
    fireEvent.change(field, { target: { value: '999' } });
    expect(updateZone).not.toHaveBeenCalled();
    // ...puis la valeur est ramenee au maximum en quittant le champ.
    fireEvent.blur(field);
    expect(updateZone).toHaveBeenLastCalledWith(0, 'tableCount', 200);
  });

  it('en-tete: nom du restaurant affiche, et ecran inconnu (-1) retombe sur l etape 1', () => {
    const phases: PhaseDefinition[] = [
      { labelKey: 'phaseIdentity', subScreens: ['establishment'] },
    ];
    wrap(
      <OnboardingTopNav
        phases={phases}
        phase={1}
        screens={[{ key: 'establishment', phase: 1, sub: 0 }]}
        currentIndex={-1}
        tenantName="Chez Awa"
        autoSaveStatus="idle"
        t={(key: string, values?: Record<string, string | number>) =>
          values ? `${key}:${values.current}/${values.total}` : key
        }
        phaseIsComplete={() => false}
        goToPhase={vi.fn()}
      />,
    );
    expect(screen.getByText(/Chez Awa/)).toBeInTheDocument();
    expect(screen.getByText(/stepOf:1\/1/)).toBeInTheDocument();
    // temoin negatif: jamais "etape 0"
    expect(screen.queryByText(/stepOf:0/)).not.toBeInTheDocument();
  });

  it('le squelette de chargement suit le theme sombre, pas en sombre il reste clair', () => {
    mockTheme = 'dark';
    const dark = render(<OnboardingLoadingSkeleton />);
    expect(dark.container.firstElementChild).toHaveClass('dark');
    dark.unmount();
    mockTheme = 'light';
    const light = render(<OnboardingLoadingSkeleton />);
    expect(light.container.firstElementChild).not.toHaveClass('dark');
  });
});
