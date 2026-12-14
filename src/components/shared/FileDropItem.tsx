'use client';

import { useState, type DragEvent, type RefObject } from 'react';
import { useTranslations } from 'next-intl';
import { Loading03Icon, Upload01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';

import { Button } from '@/components/ui/button';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from '@/components/ui/item';
import { cn } from '@/lib/utils';

interface FileDropItemProps {
  accept: string;
  /** Recoit le fichier choisi ou depose; la verification (type, taille) reste chez l'appelant. */
  onFile: (file: File | undefined) => void;
  title: string;
  description: string;
  inputRef: RefObject<HTMLInputElement | null>;
  icon?: IconSvgElement;
  disabled?: boolean;
  busy?: boolean;
}

/** Compact file drop zone built on the shadcn `Item` component. */
export function FileDropItem({
  accept,
  onFile,
  title,
  description,
  inputRef,
  icon = Upload01Icon,
  disabled,
  busy,
}: FileDropItemProps) {
  const t = useTranslations('common');
  const [isDragOver, setIsDragOver] = useState(false);
  const locked = disabled || busy;

  const handleDrag = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(e.type === 'dragover' && !locked);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    if (!locked) onFile(e.dataTransfer.files[0]);
  };

  return (
    <Item
      variant="outline"
      size="sm"
      className={cn(
        'border-dashed',
        isDragOver && 'border-ring bg-muted/50',
        locked ? 'opacity-60' : 'cursor-pointer',
      )}
      onDragOver={handleDrag}
      onDragLeave={handleDrag}
      onDrop={handleDrop}
      onClick={() => !locked && inputRef.current?.click()}
    >
      {/* eslint-disable-next-line react/forbid-elements -- <input type="file"> is the CLAUDE.md-documented exception (no shadcn equivalent) */}
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="hidden"
        disabled={locked}
        onChange={(e) => {
          onFile(e.target.files?.[0]);
          // Permet de rechoisir le meme fichier apres un refus.
          e.target.value = '';
        }}
      />
      <ItemMedia variant="icon">
        <HugeiconsIcon
          icon={busy ? Loading03Icon : icon}
          strokeWidth={1.5}
          className={busy ? 'animate-spin' : undefined}
        />
      </ItemMedia>
      <ItemContent className="min-w-36">
        <ItemTitle className="max-w-full break-words text-balance">{title}</ItemTitle>
        <ItemDescription>{description}</ItemDescription>
      </ItemContent>
      <ItemActions>
        {/* Le clic remonte a la zone, qui ouvre le selecteur. */}
        <Button type="button" variant="outline" size="sm" disabled={locked}>
          {t('browse')}
        </Button>
      </ItemActions>
    </Item>
  );
}
