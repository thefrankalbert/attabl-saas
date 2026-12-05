// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { SidebarProvider, useSidebar } from '../sidebar';

// Cmd/Ctrl B: bascule la barre, sauf dans un champ de texte et sur les pages
// immersives (shortcutDisabled). La barre n ecrit plus de cookie.

vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => false }));

afterEach(cleanup);

function State() {
  const { state } = useSidebar();
  return <span data-testid="state">{state}</span>;
}

function setup(props: { shortcutDisabled?: boolean } = {}) {
  render(
    <SidebarProvider {...props}>
      <State />
      <input aria-label="champ" />
    </SidebarProvider>,
  );
  return screen.getByTestId('state');
}

const press = (target: Element | Document = document) =>
  fireEvent.keyDown(target, { key: 'b', ctrlKey: true });

describe('SidebarProvider: raccourci Cmd/Ctrl B', () => {
  it('bascule la barre', () => {
    const state = setup();
    expect(state).toHaveTextContent('expanded');
    press();
    expect(state).toHaveTextContent('collapsed');
  });

  it('ignore le raccourci quand le focus est dans un champ de texte', () => {
    const state = setup();
    press(screen.getByLabelText('champ'));
    expect(state).toHaveTextContent('expanded');
  });

  it('ignore le raccourci sur une page immersive (shortcutDisabled)', () => {
    const state = setup({ shortcutDisabled: true });
    press();
    expect(state).toHaveTextContent('expanded');
  });

  it('ignore un evenement clavier sans key (remplissage automatique)', () => {
    const state = setup();
    fireEvent.keyDown(document, { ctrlKey: true });
    expect(state).toHaveTextContent('expanded');
  });

  it('n ecrit aucun cookie', () => {
    document.cookie = '';
    setup();
    press();
    expect(document.cookie).not.toContain('sidebar_state');
  });
});
