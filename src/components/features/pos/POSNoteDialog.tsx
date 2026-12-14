'use client';

import { useTranslations } from 'next-intl';
import { useSegmentTerms } from '@/hooks/useSegmentTerms';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface POSNoteDialogProps {
  open: boolean;
  value: string;
  onChange: (value: string) => void;
  onCancel: () => void;
  onSave: () => void;
}

/** Kitchen note for one cart line (accessible dialog: title, Escape, focus). */
export function POSNoteDialog({ open, value, onChange, onCancel, onSave }: POSNoteDialogProps) {
  const tc = useTranslations('common');
  const seg = useSegmentTerms();

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{seg.productionNoteTitle}</DialogTitle>
          <DialogDescription className="sr-only">{seg.productionNotePlaceholder}</DialogDescription>
        </DialogHeader>
        <Textarea
          autoFocus
          aria-label={seg.productionNoteTitle}
          className="h-32 resize-none"
          placeholder={seg.productionNotePlaceholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="ghost" className="min-h-[44px]" onClick={onCancel}>
            {tc('cancel')}
          </Button>
          <Button variant="default" className="min-h-[44px]" onClick={onSave}>
            {tc('save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
