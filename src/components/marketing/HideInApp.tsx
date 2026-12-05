'use client';

import type { ReactNode } from 'react';
import { useInApp } from '@/lib/in-app';

/** Remplace un lien par `inApp` (ex. le mot sans le lien dans une phrase) en mode app. */
export function HideInApp({ children, inApp = null }: { children: ReactNode; inApp?: ReactNode }) {
  return useInApp() ? inApp : children;
}
