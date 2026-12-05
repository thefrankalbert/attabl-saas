// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { SOUND_LIBRARY } from '@/lib/sounds/sound-library';

const plan = { current: 'starter' };

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, string>) =>
    values?.name ? `${key}:${values.name}` : key,
}));
vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/contexts/SubscriptionContext', () => ({
  useSubscription: () => ({ effectivePlan: plan.current }),
}));
vi.mock('@/contexts/SoundContext', () => ({
  useSound: () => ({ setSoundId: vi.fn(), preview: vi.fn() }),
}));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { SoundSettings } from '../SoundSettings';

const premium = SOUND_LIBRARY.find((s) => s.isPremium);
const free = SOUND_LIBRARY.find((s) => !s.isPremium);

describe('SoundSettings: sons de l offre Pro', () => {
  it('offre gratuite: le son premium est grise, une offre renvoie vers l abonnement, l ecoute a un nom distinct', () => {
    plan.current = 'starter';
    render(<SoundSettings onSoundChange={vi.fn()} tenantSlug="demo" />);
    expect(premium).toBeDefined();
    expect(screen.getByRole('radio', { name: new RegExp(premium!.name) })).toBeDisabled();
    expect(screen.getAllByRole('link', { name: 'proOffer' })[0]).toHaveAttribute(
      'href',
      '/sites/demo/admin/subscription',
    );
    // Deux controles, deux noms: le radio dit le son, le bouton dit "ecouter".
    expect(screen.getByRole('button', { name: `listenSound:${free!.name}` })).toBeEnabled();
    expect(screen.getByRole('button', { name: `listenSound:${premium!.name}` })).toBeDisabled();
  });

  it('temoin, offre Pro: plus de verrou ni de lien, le son premium se choisit', () => {
    plan.current = 'pro';
    render(<SoundSettings onSoundChange={vi.fn()} />);
    expect(screen.getByRole('radio', { name: new RegExp(premium!.name) })).toBeEnabled();
    expect(screen.queryByRole('link', { name: 'proOffer' })).toBeNull();
  });
});
