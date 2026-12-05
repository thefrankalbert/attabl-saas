import React from 'react';
import { describe, it, expect, vi } from 'vitest';

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: null } }) },
  })),
}));
vi.mock('@/lib/auth/session-destination', () => ({ loadSessionMemberships: vi.fn() }));
vi.mock('@/components/auth/AuthForm', () => ({ AuthForm: () => null }));
vi.mock('@/components/auth/AuthShell', () => ({ AuthShell: () => null }));
vi.mock('@/components/auth/AuthFormSkeleton', () => ({ AuthFormSkeleton: () => null }));
vi.mock('@/components/shared/ClearSwCache', () => ({ ClearSwCache: () => null }));
vi.mock('@/components/auth/ClearInviteIntent', () => ({ ClearInviteIntent: () => null }));

import LoginPage from '../page';
import { ClearInviteIntent } from '@/components/auth/ClearInviteIntent';

/** Parcourt l'arbre d'elements React rendu par la page serveur. */
function contains(node: React.ReactNode, type: unknown): boolean {
  if (!React.isValidElement<{ children?: React.ReactNode }>(node)) return false;
  if (node.type === type) return true;
  return React.Children.toArray(node.props.children).some((child) => contains(child, type));
}

describe('/login efface le cookie d invitation par lien (audit PR #550 F1)', () => {
  it('le formulaire de connexion porte ClearInviteIntent', async () => {
    const tree = await LoginPage({ searchParams: Promise.resolve({}) });
    expect(contains(tree, ClearInviteIntent)).toBe(true);
  });

  it('temoin negatif : le detecteur ne voit pas un composant absent', async () => {
    const tree = await LoginPage({ searchParams: Promise.resolve({}) });
    const Absent = () => null;
    expect(contains(tree, Absent)).toBe(false);
  });
});
