// @vitest-environment happy-dom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { InstallAppSetting } from '../InstallPrompt';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

afterEach(cleanup);

function firePrompt() {
  const prompt = vi.fn().mockResolvedValue(undefined);
  window.dispatchEvent(
    Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt,
      userChoice: Promise.resolve({ outcome: 'dismissed' as const }),
    }),
  );
  return prompt;
}

describe('InstallAppSetting', () => {
  it('sans invite du navigateur: pas de bouton, une explication', () => {
    render(<InstallAppSetting />);
    expect(screen.getByText('unavailable')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('une invite recue avant le montage reste utilisable, une seule fois', async () => {
    const prompt = firePrompt();
    render(<InstallAppSetting />);
    fireEvent.click(screen.getByRole('button'));
    expect(prompt).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole('button')).toBeNull());
  });
});
