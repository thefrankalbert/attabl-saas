// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';

// Les transitions ne sont pas le sujet : sans animation, l'etape suivante est tout de suite rendue.
vi.mock('framer-motion', () => {
  const strip = ({ children, ...rest }: Record<string, unknown>) => {
    const dom: Record<string, unknown> = {};
    for (const k of ['className', 'id', 'tabIndex', 'role']) if (k in rest) dom[k] = rest[k];
    return React.createElement('div', dom, children as React.ReactNode);
  };
  return {
    AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    motion: new Proxy({}, { get: () => strip }),
    useReducedMotion: () => true,
  };
});
vi.mock('@/app/actions/beta-feedback', () => ({ actionSubmitBetaFeedback: vi.fn() }));
vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

import { BetaExperienceForm } from '../BetaExperienceForm';

function setup() {
  const onSent = vi.fn();
  render(
    <NextIntlClientProvider locale="fr-FR" messages={fr}>
      <BetaExperienceForm onSent={onSent} />
    </NextIntlClientProvider>,
  );
  return { user: userEvent.setup(), onSent };
}

const next = () => screen.getByRole('button', { name: fr.betaFeedback.next });

describe('BetaExperienceForm : navigation par etapes', () => {
  it('Continuer reste desactive sans note, puis passe a l etape 2 sur 6', async () => {
    const { user } = setup();
    expect(screen.getAllByText('Étape 1 sur 6').length).toBeGreaterThan(0);
    expect(next()).toBeDisabled();
    await user.click(screen.getByRole('radio', { name: '5 sur 5 : Excellent' }));
    expect(next()).toBeEnabled();
    await user.click(next());
    expect(screen.getAllByText('Étape 2 sur 6').length).toBeGreaterThan(0);
    expect(
      screen.getByRole('heading', { level: 2, name: fr.betaFeedback.steps.fonctions.title }),
    ).toBeInTheDocument();
  });

  it('les etapes facultatives laissent continuer, Retour revient en arriere', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('radio', { name: '3 sur 5 : Correct' }));
    await user.click(next());
    // Fonctions : rien de coche, on continue quand meme.
    expect(next()).toBeEnabled();
    await user.click(next());
    await user.click(next());
    expect(
      screen.getByRole('heading', { level: 2, name: fr.betaFeedback.steps.coince.title }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: fr.betaFeedback.back }));
    expect(
      screen.getByRole('heading', { level: 2, name: fr.betaFeedback.steps.plait.title }),
    ).toBeInTheDocument();
  });

  it('l appareil est obligatoire : Continuer ne s active qu apres le choix', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('radio', { name: '4 sur 5 : Bien' }));
    for (let i = 0; i < 4; i += 1) await user.click(next());
    expect(
      screen.getByRole('heading', { level: 2, name: fr.betaFeedback.steps.appareil.title }),
    ).toBeInTheDocument();
    expect(next()).toBeDisabled();
    await user.click(screen.getByRole('radio', { name: 'Android' }));
    expect(next()).toBeEnabled();
    await user.click(next());
    expect(screen.getByRole('button', { name: fr.betaFeedback.submit })).toBeDisabled();
  });

  it('la question d ecran n apparait que si un blocage est declare', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('radio', { name: '2 sur 5 : Moyen' }));
    for (let i = 0; i < 3; i += 1) await user.click(next());
    expect(screen.queryByLabelText(fr.betaFeedback.blocage.screen)).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /Bloquant/ }));
    expect(screen.getByLabelText(fr.betaFeedback.blocage.screen)).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /^Non/ }));
    expect(screen.queryByLabelText(fr.betaFeedback.blocage.screen)).not.toBeInTheDocument();
  });
});
