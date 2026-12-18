// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import UnauthorizedPage from '../page';
import DeleteAccountSection from '@/components/features/settings/DeleteAccountSection';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('next-intl/server', () => ({
  getTranslations: async () => (key: string) => key,
}));
vi.mock('@/app/actions/account-deletion', () => ({
  actionDeleteOwnerAccount: vi.fn(),
  actionDeleteStaffAccount: vi.fn(),
}));
vi.mock('@/components/auth/AuthFrame', () => ({
  AuthFrame: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

describe('page Acces non autorise', () => {
  it('ne propose pas la suppression de compte', async () => {
    render(await UnauthorizedPage());
    expect(screen.getByText('title')).toBeInTheDocument();
    expect(screen.getByText('myEstablishments')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'openButton' })).not.toBeInTheDocument();
  });

  it('temoin negatif: le composant des parametres rend toujours le bouton', () => {
    render(<DeleteAccountSection variant="staff" />);
    expect(screen.getByRole('button', { name: 'openButton' })).toBeInTheDocument();
  });
});
