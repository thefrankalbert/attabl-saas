'use client';

import { useState } from 'react';
import Image from 'next/image';
import { HugeiconsIcon } from '@hugeicons/react';
import type { IconSvgElement } from '@hugeicons/react';
import { Image01Icon } from '@hugeicons/core-free-icons';
import { cn } from '@/lib/utils';

interface AdminThumbProps {
  src: string | null | undefined;
  alt: string;
  /** Pixel size used for the image request (the box size comes from className). */
  size: number;
  className: string;
  icon?: IconSvgElement;
  iconSize?: number;
}

/**
 * Vignette d'article de l'admin. Sans photo, ou quand l'adresse de la photo
 * echoue (fichier supprime, stockage injoignable), on montre le meme carre
 * neutre avec une icone (un span: la vignette peut etre dans un bouton), jamais le texte alternatif coupe dans 40 px.
 */
export function AdminThumb({
  src,
  alt,
  size,
  className,
  icon = Image01Icon,
  iconSize = 16,
}: AdminThumbProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (!src || failedSrc === src) {
    return (
      <span className={cn('flex items-center justify-center bg-app-bg', className)}>
        <HugeiconsIcon
          size={iconSize}
          icon={icon}
          strokeWidth={1.5}
          className="text-app-text-muted"
        />
      </span>
    );
  }

  return (
    <Image
      src={src}
      alt={alt}
      width={size}
      height={size}
      onError={() => setFailedSrc(src)}
      className={cn('object-cover', className)}
    />
  );
}
