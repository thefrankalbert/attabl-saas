'use client';

import { useState } from 'react';
import { ArrowDown01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';

interface FolderEntryProps {
  icon: IconSvgElement;
  label: string;
  containsActive: boolean;
  children: React.ReactNode;
}

/** Un dossier s'ouvre de lui-meme quand la page courante est l'un de ses enfants. */
export function FolderEntry({ icon, label, containsActive, children }: FolderEntryProps) {
  const [open, setOpen] = useState(containsActive);
  // Ajuste l'etat pendant le rendu (pas d'effet): quand la page active entre dans
  // le dossier, il s'ouvre; quand elle en sort, le choix de la personne est gardee.
  const [wasActive, setWasActive] = useState(containsActive);
  if (containsActive !== wasActive) {
    setWasActive(containsActive);
    if (containsActive) setOpen(true);
  }

  return (
    <Collapsible asChild open={open} onOpenChange={setOpen} className="group/collapsible">
      <SidebarMenuItem>
        <CollapsibleTrigger asChild>
          <SidebarMenuButton tooltip={label}>
            <HugeiconsIcon icon={icon} size={16} strokeWidth={1.5} />
            <span>{label}</span>
            <HugeiconsIcon
              icon={ArrowDown01Icon}
              size={16}
              strokeWidth={1.5}
              className="ml-auto text-muted-foreground transition-transform duration-200 group-data-[state=open]/collapsible:rotate-180"
            />
          </SidebarMenuButton>
        </CollapsibleTrigger>
        <CollapsibleContent>{children}</CollapsibleContent>
      </SidebarMenuItem>
    </Collapsible>
  );
}
