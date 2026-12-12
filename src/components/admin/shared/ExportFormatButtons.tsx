'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import { Csv01Icon, Download01Icon, Loading03Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { ExportFormat } from '@/lib/pdf/table-pdf';

interface ExportFormatButtonsProps {
  onExport: (format: ExportFormat) => void;
  /** Format en cours de generation (son bouton tourne), `null` au repos. */
  busy?: ExportFormat | null;
  disabled?: boolean;
  /** Ce qu'on exporte: sert de nom accessible ("<label> (PDF)"). */
  label: string;
  size?: 'sm' | 'default';
  className?: string;
  buttonClassName?: string;
}

/**
 * Choix du format d'un export, comme dans les Rapports: PDF en bouton
 * PRINCIPAL (a droite, plein), CSV en bouton secondaire (contour).
 */
export function ExportFormatButtons({
  onExport,
  busy = null,
  disabled = false,
  label,
  size = 'sm',
  className,
  buttonClassName,
}: ExportFormatButtonsProps) {
  const button = (format: ExportFormat) => {
    const pdf = format === 'pdf';
    return (
      <Button
        type="button"
        variant={pdf ? 'default' : 'outline'}
        size={size}
        className={cn('shrink-0', buttonClassName)}
        onClick={() => onExport(format)}
        disabled={disabled || busy !== null}
        aria-label={`${label} (${pdf ? 'PDF' : 'CSV'})`}
      >
        {busy === format ? (
          <HugeiconsIcon
            icon={Loading03Icon}
            size={16}
            strokeWidth={1.5}
            className="animate-spin motion-reduce:animate-none"
          />
        ) : (
          <HugeiconsIcon icon={pdf ? Download01Icon : Csv01Icon} size={16} strokeWidth={1.5} />
        )}
        {pdf ? 'PDF' : 'CSV'}
      </Button>
    );
  };

  return (
    <div className={cn('flex items-center gap-2', className)}>
      {button('csv')}
      {button('pdf')}
    </div>
  );
}
