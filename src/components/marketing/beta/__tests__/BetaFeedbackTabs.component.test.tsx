// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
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
import { BetaFeedbackTabs } from '../BetaFeedbackTabs';

/**
 * Les deux mecanismes reecrits par l'empilement des cartes (hauteur stable) :
 * - changer d'onglet ne perd pas un parcours commence (onglets forceMount) ;
 * - apres le remerciement, "Raconter autre chose" repart d'un formulaire vide (key).
 */

const action = vi.mocked(actionSubmitBetaFeedback);
const b = fr.betaFeedback;

function wrap(node: React.ReactNode) {
  return (
    <NextIntlClientProvider locale="fr-FR" messages={fr}>
      {node}
    </NextIntlClientProvider>
  );
}

const next = () => screen.getByRole('button', { name: b.next });
const etape = (n: number) => screen.queryByRole('progressbar', { name: `\u00c9tape ${n} sur 7` });

beforeEach(() => {
  action.mockReset();
  action.mockResolvedValue({ success: true });
});

describe('BetaFeedbackTabs : onglets et remerciement empiles', () => {
  it('changer d onglet garde le parcours commence, et l onglet cache est injoignable', async () => {
    const user = userEvent.setup();
    render(wrap(<BetaFeedbackTabs />));
    await user.click(screen.getByRole('radio', { name: '4 sur 5 : Bien' }));
    await user.click(next());
    expect(etape(2)).not.toBeNull();

    await user.click(screen.getByRole('tab', { name: b.tabs.idea }));
    expect(screen.getByRole('heading', { level: 2, name: b.idea.title })).toBeInTheDocument();
    // Temoin negatif : le parcours, cache, n'est plus atteignable.
    expect(etape(2)).toBeNull();

    await user.click(screen.getByRole('tab', { name: b.tabs.experience }));
    expect(etape(2)).not.toBeNull();
  });

  it('apres le remerciement, Raconter autre chose repart d un formulaire vide', async () => {
    const user = userEvent.setup();
    render(wrap(<BetaFeedbackTabs />));
    await user.click(screen.getByRole('radio', { name: '4 sur 5 : Bien' }));
    for (let i = 0; i < 4; i += 1) await user.click(next());
    await user.click(screen.getByRole('radio', { name: b.avenir.options.non }));
    await user.click(next());
    await user.click(screen.getByRole('radio', { name: b.prix.options.trop_cher }));
    await user.click(next());
    await user.selectOptions(screen.getByRole('combobox', { name: 'appareil' }), 'android');
    await user.type(screen.getByRole('textbox', { name: b.firstName }), 'Awa');
    await user.selectOptions(screen.getByRole('combobox', { name: 'activite' }), 'restaurant');
    await user.click(screen.getByRole('button', { name: b.submit }));

    expect(
      await screen.findByRole('heading', { name: b.thanks.title.replace('{name}', 'Awa') }),
    ).toBeInTheDocument();
    // Les onglets, caches derriere le remerciement, sont injoignables.
    expect(screen.queryByRole('tab', { name: b.tabs.idea })).toBeNull();

    await user.click(screen.getByRole('button', { name: b.thanks.another }));
    await waitFor(() => expect(etape(1)).not.toBeNull());
    expect(screen.getByRole('radio', { name: '4 sur 5 : Bien' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });
});
