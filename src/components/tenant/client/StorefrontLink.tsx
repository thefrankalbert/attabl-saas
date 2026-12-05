'use client';

import { createContext, useContext, type ComponentProps } from 'react';
import Link from 'next/link';

/** True inside the onboarding phone preview: its links point to a fake tenant and must never prefetch. */
export const StorefrontPreviewContext = createContext(false);

/** next/link that stays idle in the preview (no prefetch to the fake tenant), identical elsewhere. */
export default function StorefrontLink({ prefetch, ...props }: ComponentProps<typeof Link>) {
  const preview = useContext(StorefrontPreviewContext);
  return <Link {...props} prefetch={preview ? false : prefetch} />;
}
