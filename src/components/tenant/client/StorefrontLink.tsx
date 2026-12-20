'use client';

import { useContext, type ComponentProps } from 'react';
import Link from 'next/link';
import { StorefrontPreviewContext } from '@/lib/storefront-href';

export { StorefrontPreviewContext };

/** next/link that stays idle in the preview (no prefetch to the fake tenant), identical elsewhere. */
export default function StorefrontLink({ prefetch, ...props }: ComponentProps<typeof Link>) {
  const preview = useContext(StorefrontPreviewContext);
  return <Link {...props} prefetch={preview ? false : prefetch} />;
}
