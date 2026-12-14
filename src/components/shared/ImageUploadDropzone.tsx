'use client';

import type { RefObject } from 'react';
import { useTranslations } from 'next-intl';
import { ImageAdd01Icon } from '@hugeicons/core-free-icons';
import { FileDropItem } from './FileDropItem';

interface ImageUploadDropzoneProps {
  disabled?: boolean;
  isLoading: boolean;
  error: string | null;
  fileInputRef: RefObject<HTMLInputElement | null>;
  onFile: (file: File | undefined) => void;
}

export default function ImageUploadDropzone({
  disabled,
  isLoading,
  error,
  fileInputRef,
  onFile,
}: ImageUploadDropzoneProps) {
  const tc = useTranslations('common');
  return (
    <div>
      <FileDropItem
        accept="image/jpeg,image/png,image/webp"
        icon={ImageAdd01Icon}
        inputRef={fileInputRef}
        onFile={onFile}
        disabled={disabled}
        busy={isLoading}
        title={tc('dropImagePrompt')}
        description={tc('dropImageHint')}
      />
      {error && <p className="mt-2 text-sm text-status-error">{error}</p>}
    </div>
  );
}
