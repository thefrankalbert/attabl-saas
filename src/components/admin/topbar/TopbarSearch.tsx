'use client';

import { useEffect, useState } from 'react';
import { Search01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Kbd, KbdGroup } from '@/components/ui/kbd';

/**
 * Topbar search button.
 * Visually matches Dashboard.html lines 131-143 (search + kbd shortcut).
 * Clicking triggers a synthetic Cmd+K keydown picked up by the global
 * CommandPalette listener (src/components/features/command-palette/
 * CommandPalette.tsx:35-44).
 */
export function TopbarSearch({ className }: { className?: string }) {
  const tc = useTranslations('commandPalette');
  // Touche du raccourci: decidee apres le montage (le serveur ne connait pas la
  // plateforme). Tant que c'est null, rien n'est affiche: pas de Cmd qui clignote
  // sur Windows.
  const [isApple, setIsApple] = useState<boolean | null>(null);
  useEffect(() => {
    setIsApple(/Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent));
  }, []);

  const openPalette = () => {
    const event = new KeyboardEvent('keydown', {
      key: 'k',
      metaKey: true,
      ctrlKey: true,
      bubbles: true,
    });
    document.dispatchEvent(event);
  };

  return (
    <Button
      type="button"
      variant="ghost"
      onClick={openPalette}
      // Le libelle est coupe en ellipsis sur tablette: l'infobulle le donne entier.
      // (pas d'aria-label: le texte visible, raccourci compris, sert deja de nom)
      title={tc('placeholder')}
      className={cn(
        'hidden h-8 min-w-0 max-w-[380px] flex-1 items-center justify-start gap-2 rounded-[0.625rem] border border-[var(--border)] bg-[var(--background)] px-2.5 text-[13px] font-normal text-[var(--muted-foreground)] shadow-none hover:bg-[var(--accent)] hover:text-[var(--foreground)] md:inline-flex',
        className,
      )}
    >
      <HugeiconsIcon icon={Search01Icon} size={15} strokeWidth={1.5} className="shrink-0" />
      <span className="flex-1 truncate text-left" data-troncature-voulue="">
        {tc('placeholder')}
      </span>
      {isApple !== null && (
        <>
          <KbdGroup aria-hidden>
            <Kbd>{isApple ? '⌘' : 'Ctrl'}</Kbd>
            <Kbd>K</Kbd>
          </KbdGroup>
          <span className="sr-only">
            {tc('shortcutLabel', { key: isApple ? 'Cmd K' : 'Ctrl K' })}
          </span>
        </>
      )}
    </Button>
  );
}
