// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';

vi.mock('framer-motion', () => {
  const strip = ({ children, ...rest }: Record<string, unknown>) => {
    const dom: Record<string, unknown> = {};
    for (const k of ['className', 'id', 'tabIndex', 'role', 'aria-hidden', 'inert'])
      if (k in rest) dom[k] = rest[k];
    return React.createElement('div', dom, children as React.ReactNode);
  };
  return {
    AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    motion: new Proxy({}, { get: () => strip }),
    useReducedMotion: () => true,
  };
});
// Radix Select ne se pilote pas sous happy-dom : un select natif suffit pour ces tests.
// Deux listes dans le parcours (appareil, activite) : le nom vient des options portees.
function hasOption(node: React.ReactNode, value: string): boolean {
  return React.Children.toArray(node).some(
    (c) =>
      React.isValidElement<{ value?: string; children?: React.ReactNode }>(c) &&
      (c.props.value === value || hasOption(c.props.children, value)),
  );
}
vi.mock('@/components/ui/select', () => ({
  Select: ({
    value,
    onValueChange,
    children,
  }: {
    value: string;
    onValueChange: (v: string) => void;
    children: React.ReactNode;
  }) => (
    <select
      aria-label={hasOption(children, 'iphone') ? 'appareil' : 'activite'}
      value={value}
      onChange={(e) => onValueChange(e.target.value)}
    >
      <option value="" />
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => (
    <option value={value}>{children}</option>
  ),
}));
vi.mock('@/app/actions/beta-feedback', () => ({ actionSubmitBetaFeedback: vi.fn() }));
vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

import { actionSubmitBetaFeedback } from '@/app/actions/beta-feedback';
import { BetaExperienceForm } from '../BetaExperienceForm';
import { BetaIdeaForm } from '../BetaIdeaForm';
import { BetaFeedbackThanks } from '../BetaFeedbackThanks';

const action = vi.mocked(actionSubmitBetaFeedback);
const b = fr.betaFeedback;

function wrap(node: React.ReactNode) {
  return (
    <NextIntlClientProvider locale="fr-FR" messages={fr}>
      {node}
    </NextIntlClientProvider>
  );
}

type User = ReturnType<typeof userEvent.setup>;
const next = () => screen.getByRole('button', { name: b.next });
const heading = (name: string) => screen.getByRole('heading', { level: 2, name });

async function fillContact(user: User, whatsapp: string) {
  await user.type(screen.getByLabelText(b.firstName), 'Awa');
  await user.selectOptions(screen.getByLabelText('activite'), 'restaurant');
  await user.click(screen.getByRole('checkbox'));
  await user.type(screen.getByLabelText(b.whatsapp), whatsapp);
}

/** Avenir et prix : les deux ecrans obligatoires avant "vous". */
async function answerAvenirPrix(user: User) {
  await user.click(screen.getByRole('radio', { name: b.avenir.options.oui }));
  await user.click(next());
  await user.click(screen.getByRole('radio', { name: b.prix.options.correct }));
  await user.click(next());
}

async function reachLastStep(user: User) {
  await user.click(screen.getByRole('radio', { name: '4 sur 5 : Bien' }));
  for (let i = 0; i < 4; i += 1) await user.click(next());
  await answerAvenirPrix(user);
  await user.selectOptions(screen.getByLabelText('appareil'), 'android');
}

beforeEach(() => {
  action.mockReset();
  action.mockResolvedValue({ success: true });
});

describe('BetaExperienceForm : numero WhatsApp (M1)', () => {
  it('un numero sans indicatif, recontact coche : message sous le champ, rien n est envoye', async () => {
    const onSent = vi.fn();
    const user = userEvent.setup();
    render(wrap(<BetaExperienceForm onSent={onSent} />));
    await reachLastStep(user);
    await fillContact(user, '70 00 00 00');
    await user.click(screen.getByRole('button', { name: b.submit }));
    expect(await screen.findByText(/Numéro invalide/)).toBeInTheDocument();
    expect(action).not.toHaveBeenCalled();
    // Temoin : la case decochee ne bloque plus l'envoi (le serveur ecarte le numero).
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: b.submit }));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action.mock.calls[0][0]).toMatchObject({ recontact: false });
    expect(onSent).toHaveBeenCalled();
  });
});

describe('BetaIdeaForm : numero WhatsApp (M1)', () => {
  it('meme controle sur le formulaire d idee', async () => {
    const onSent = vi.fn();
    const user = userEvent.setup();
    render(wrap(<BetaIdeaForm onSent={onSent} />));
    await user.type(screen.getByLabelText(b.idea.titleLabel), 'Plan de salle');
    await user.type(
      screen.getByLabelText(b.idea.descriptionLabel),
      'Placer mes tables sur un plan.',
    );
    await user.click(screen.getByRole('radio', { name: /Utile/ }));
    await user.click(next());
    await fillContact(user, '70 00 00 00');
    await user.click(screen.getByRole('button', { name: b.idea.submit }));
    expect(await screen.findByText(/Numéro invalide/)).toBeInTheDocument();
    expect(action).not.toHaveBeenCalled();
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: b.idea.submit }));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(onSent).toHaveBeenCalled();
  });

  it('le message d importance manquante est relie au groupe (aria-describedby)', async () => {
    const user = userEvent.setup();
    render(wrap(<BetaIdeaForm onSent={vi.fn()} />));
    await user.type(screen.getByLabelText(b.idea.titleLabel), 'Plan de salle');
    await user.type(
      screen.getByLabelText(b.idea.descriptionLabel),
      'Placer mes tables sur un plan.',
    );
    await user.click(next());
    const group = await screen.findByRole('radiogroup');
    await waitFor(() => expect(group).toHaveAttribute('aria-invalid', 'true'));
    expect(group.getAttribute('aria-describedby')).toBeTruthy();
  });
});

describe('BetaExperienceForm : champ refuse sur une etape precedente (M2)', () => {
  it('l envoi ramene a l etape fautive avec son message', async () => {
    const user = userEvent.setup();
    render(wrap(<BetaExperienceForm onSent={vi.fn()} />));
    await user.click(screen.getByRole('radio', { name: '4 sur 5 : Bien' }));
    await user.click(next());
    await user.click(next());
    // Etape "plait" : un caractere de controle colle depuis un traitement de texte.
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Super\u000Bappli' } });
    for (let i = 0; i < 3; i += 1) await user.click(next());
    await answerAvenirPrix(user);
    await user.selectOptions(screen.getByLabelText('appareil'), 'android');
    await user.type(screen.getByLabelText(b.firstName), 'Awa');
    await user.selectOptions(screen.getByLabelText('activite'), 'restaurant');
    await user.click(screen.getByRole('button', { name: b.submit }));
    expect(
      await screen.findByRole('heading', { level: 2, name: b.steps.plait.title }),
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('caractère non autorisé');
    expect(action).not.toHaveBeenCalled();
  });
});

describe('Focus (M4)', () => {
  it('le titre de la nouvelle etape prend le focus, pas a l ouverture', async () => {
    const user = userEvent.setup();
    render(wrap(<BetaExperienceForm onSent={vi.fn()} />));
    expect(document.body).toHaveFocus();
    await user.click(screen.getByRole('radio', { name: '4 sur 5 : Bien' }));
    await user.click(next());
    expect(heading(b.steps.fonctions.title)).toHaveFocus();
  });

  it('le remerciement prend le focus sur son titre', () => {
    render(
      wrap(
        <BetaFeedbackThanks
          recap={{ kind: 'fonctionnalite', prenom: 'Awa', titre: 'Plan de salle' }}
          onOther={vi.fn()}
          onAnother={vi.fn()}
        />,
      ),
    );
    expect(screen.getByRole('heading', { level: 2 })).toHaveFocus();
  });
});
