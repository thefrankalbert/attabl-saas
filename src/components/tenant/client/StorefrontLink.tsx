'use client';

import { useContext, type ComponentProps } from 'react';
import Link from 'next/link';
import { StorefrontPreviewContext, useStorefrontHref } from '@/lib/storefront-href';

export { StorefrontPreviewContext };

/** next/link that stays idle in the preview (no prefetch to the fake tenant), identical elsewhere. */
export default function StorefrontLink({ prefetch, ...props }: ComponentProps<typeof Link>) {
  const preview = useContext(StorefrontPreviewContext);
  return <Link {...props} prefetch={preview ? false : prefetch} />;
}

type TenantLinkProps = Omit<ComponentProps<typeof Link>, 'href'> & { slug: string; path?: string };

/** Lien d'une page de la vitrine depuis un Server Component: le chemin court ou long se decide cote client. */
export function TenantLink({ slug, path = '', ...props }: TenantLinkProps) {
  const href = useStorefrontHref(slug);
  return <StorefrontLink {...props} href={href(path)} />;
}
