// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import UnauthorizedPage from '../page';
import DeleteAccountSection from '@/components/features/settings/DeleteAccountSection';

const auth = vi.hoisted(() => ({ user: null as null | { id: string } }));

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('next-intl/server', () => ({
  getTranslations: async () => (key: string) => key,
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: auth.user } }) },
  }),
}));
// Since #637 the delete dialog reads the account type when it opens.
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: null }, error: null }) },
  }),
}));
vi.mock('@/app/actions/account-deletion', () => ({
  actionDeleteOwnerAccount: vi.fn(),
  actionDeleteStaffAccount: vi.fn(),
}));
vi.mock('@/components/auth/AuthFrame', () => ({
  AuthFrame: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

describe('page Acces non autorise', () => {
  it('personne non connectee: aucun lien de suppression (temoin negatif)', async () => {
    auth.user = null;
    render(await UnauthorizedPage());
    expect(screen.getByText('title')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'openButton' })).not.toBeInTheDocument();
  });

  it('personne connectee: lien discret, jamais de bouton destructif plein', async () => {
    auth.user = { id: 'u1' };
    render(await UnauthorizedPage());
    const link = screen.getByRole('button', { name: 'openButton' });
    expect(link).toHaveAttribute('data-variant', 'link');
    for (const b of screen.queryAllByRole('button')) {
      expect(b.getAttribute('data-variant')).not.toBe('destructive');
      expect(b.getAttribute('data-variant')).not.toBe('outline');
    }
    expect(link.className).not.toMatch(/bg-status-error|border-status-error/);
  });

  it('le lien ouvre la meme confirmation que les parametres', async () => {
    auth.user = { id: 'u1' };
    render(await UnauthorizedPage());
    expect(screen.queryByText('staff_dialogTitle')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'openButton' }));
    expect(screen.getByText('staff_dialogTitle')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'staff_confirmButton' })).toBeDisabled();
  });

  it('temoin: dans les parametres, la presentation par defaut garde le bouton plein', () => {
    render(<DeleteAccountSection variant="staff" />);
    expect(screen.getByRole('button', { name: 'openButton' })).toHaveAttribute(
      'data-variant',
      'outline',
    );
  });
});
