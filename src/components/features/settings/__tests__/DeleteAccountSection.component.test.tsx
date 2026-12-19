// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import DeleteAccountSection from '../DeleteAccountSection';

const ownerAction = vi.fn();
const staffAction = vi.fn();
let sessionUser: { email?: string; app_metadata: Record<string, unknown> } = {
  email: 'a@x.test',
  app_metadata: { provider: 'email', providers: ['email'] },
};

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/app/actions/account-deletion', () => ({
  actionDeleteOwnerAccount: (input: unknown) => ownerAction(input),
  actionDeleteStaffAccount: (input: unknown) => staffAction(input),
}));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: sessionUser }, error: null }) },
  }),
}));

function openAndType(text: string, password?: string) {
  fireEvent.click(screen.getByRole('button', { name: 'openButton' }));
  fireEvent.change(screen.getByLabelText(/confirmLabel/), { target: { value: text } });
  if (password !== undefined) {
    fireEvent.change(screen.getByLabelText('passwordLabel'), { target: { value: password } });
  }
}

describe('DeleteAccountSection', () => {
  beforeEach(() => {
    ownerAction.mockReset();
    staffAction.mockReset();
    sessionUser = { email: 'a@x.test', app_metadata: { provider: 'email', providers: ['email'] } };
  });

  it('owner: the button stays disabled until the restaurant name is typed', () => {
    render(<DeleteAccountSection variant="owner" restaurantName="Chez Awa" />);
    openAndType('Chez', 'secret');
    expect(screen.getByRole('button', { name: 'owner_confirmButton' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/confirmLabel/), { target: { value: ' chez awa ' } });
    expect(screen.getByRole('button', { name: 'owner_confirmButton' })).toBeEnabled();
  });

  it('staff: confirms with the translated word (no e-mail needed), never the owner action', async () => {
    staffAction.mockResolvedValue({ success: false, error: 'ownerMustClose' });
    render(<DeleteAccountSection variant="staff" />);
    openAndType('staff_confirmWord', 'secret');
    fireEvent.click(screen.getByRole('button', { name: 'staff_confirmButton' }));
    await waitFor(() => expect(screen.getByText('error_ownerMustClose')).toBeInTheDocument());
    expect(staffAction).toHaveBeenCalledWith({
      confirmation: 'staff_confirmWord',
      password: 'secret',
      captchaToken: '',
    });
    expect(ownerAction).not.toHaveBeenCalled();
  });

  it('title: h3 in the settings by default, h2 when asked (alone under a page h1)', () => {
    const { unmount } = render(<DeleteAccountSection variant="staff" />);
    expect(screen.getByRole('heading', { name: 'staff_title' }).tagName).toBe('H3');
    unmount();
    render(<DeleteAccountSection variant="staff" headingLevel="h2" />);
    expect(screen.getByRole('heading', { name: 'staff_title' }).tagName).toBe('H2');
  });

  it('success: no error, the button stays busy while the server redirects', async () => {
    // L'action redirige elle-meme vers /login?deleted=true et ne rend rien.
    staffAction.mockResolvedValue(undefined);
    render(<DeleteAccountSection variant="staff" />);
    openAndType('staff_confirmWord', 'secret');
    fireEvent.click(screen.getByRole('button', { name: 'staff_confirmButton' }));
    await waitFor(() => expect(staffAction).toHaveBeenCalled());
    expect(screen.queryByText(/^error_/)).toBeNull();
    expect(screen.getByRole('button', { name: 'inProgress' })).toBeDisabled();
  });

  // Audit securite du 2026-12-13 (L2-B6): le mot de passe est redemande.
  it('owner: the right name alone is not enough, the password is required', () => {
    render(<DeleteAccountSection variant="owner" restaurantName="Chez Awa" />);
    openAndType('Chez Awa');
    expect(screen.getByLabelText('passwordLabel')).toHaveAttribute('type', 'password');
    expect(screen.getByRole('button', { name: 'owner_confirmButton' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('passwordLabel'), { target: { value: 'secret' } });
    expect(screen.getByRole('button', { name: 'owner_confirmButton' })).toBeEnabled();
  });

  it('wrong password: shows the error and clears the password', async () => {
    ownerAction.mockResolvedValue({ success: false, error: 'wrongPassword' });
    render(<DeleteAccountSection variant="owner" restaurantName="Chez Awa" />);
    openAndType('Chez Awa', 'faux');
    fireEvent.click(screen.getByRole('button', { name: 'owner_confirmButton' }));
    await waitFor(() => expect(screen.getByText('error_wrongPassword')).toBeInTheDocument());
    expect(screen.getByLabelText('passwordLabel')).toHaveValue('');
  });

  it('Google account: no password field, the hint explains the recent sign-in', async () => {
    sessionUser = {
      email: 'a@x.test',
      app_metadata: { provider: 'google', providers: ['google'] },
    };
    ownerAction.mockResolvedValue({ success: false, error: 'reauthRequired' });
    render(<DeleteAccountSection variant="owner" restaurantName="Chez Awa" />);
    fireEvent.click(screen.getByRole('button', { name: 'openButton' }));
    await waitFor(() => expect(screen.getByText('googleReauthHint')).toBeInTheDocument());
    expect(screen.queryByLabelText('passwordLabel')).toBeNull();
    fireEvent.change(screen.getByLabelText(/confirmLabel/), { target: { value: 'Chez Awa' } });
    fireEvent.click(screen.getByRole('button', { name: 'owner_confirmButton' }));
    await waitFor(() => expect(screen.getByText('error_reauthRequired')).toBeInTheDocument());
    expect(ownerAction).toHaveBeenCalledWith({ confirmation: 'Chez Awa' });
  });
});
