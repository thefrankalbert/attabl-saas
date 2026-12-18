'use client';

import { useTranslations } from 'next-intl';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLegend, FieldSet, FieldTitle } from '@/components/ui/field';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import { getModifierSymbol, type ShortcutDefinition } from '@/hooks/useKeyboardShortcuts';

// --- Types ----------------------------------------------

interface ShortcutsHelpProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shortcuts: ShortcutDefinition[];
}

// --- Key display ----------------------------------------

function ShortcutKeys({ shortcut }: { shortcut: ShortcutDefinition }) {
  const t = useTranslations('shortcuts');

  if (shortcut.modifier) {
    return (
      <KbdGroup>
        <Kbd>{getModifierSymbol()}</Kbd>
        <Kbd>{shortcut.keys[0].toUpperCase()}</Kbd>
      </KbdGroup>
    );
  }

  // Go-sequence (2 keys)
  if (shortcut.keys.length === 2) {
    return (
      <KbdGroup>
        <Kbd>{shortcut.keys[0].toUpperCase()}</Kbd>
        <span className="text-[10px] text-app-text-muted">{t('then')}</span>
        <Kbd>{shortcut.keys[1].toUpperCase()}</Kbd>
      </KbdGroup>
    );
  }

  // Single key
  return (
    <Kbd>
      {shortcut.keys[0] === '?'
        ? '?'
        : shortcut.keys[0] === '/'
          ? '/'
          : shortcut.keys[0].toUpperCase()}
    </Kbd>
  );
}

// --- Component ------------------------------------------

export function ShortcutsHelp({ open, onOpenChange, shortcuts }: ShortcutsHelpProps) {
  const t = useTranslations('shortcuts');
  const modifier = getModifierSymbol();

  const globalShortcuts: ShortcutDefinition[] = [
    // Static global entries (not from registered shortcuts)
    {
      id: 'cmd-k',
      label: t('commandPalette'),
      section: 'global',
      keys: ['K'],
      action: () => {},
      modifier: true,
    },
    {
      id: 'toggle-sidebar',
      label: t('toggleSidebar'),
      section: 'global',
      keys: ['B'],
      action: () => {},
      modifier: true,
    },
    { id: 'help', label: t('openHelp'), section: 'global', keys: ['?'], action: () => {} },
    { id: 'search', label: t('focusSearch'), section: 'global', keys: ['/'], action: () => {} },
  ];

  const navShortcuts = shortcuts.filter((s) => s.section === 'navigation');
  const contextualShortcuts = shortcuts.filter((s) => s.section === 'contextual');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>

        <FieldGroup className="gap-6">
          {/* Global */}
          <Section title={t('sectionGlobal')}>
            {globalShortcuts.map((s) => (
              <ShortcutRow key={s.id} shortcut={s} />
            ))}
          </Section>

          {/* Navigation */}
          {navShortcuts.length > 0 && (
            <Section title={t('sectionNavigation')}>
              {navShortcuts.map((s) => (
                <ShortcutRow key={s.id} shortcut={s} />
              ))}
            </Section>
          )}

          {/* Contextual */}
          {contextualShortcuts.length > 0 && (
            <Section title={t('sectionContextual')}>
              {contextualShortcuts.map((s) => (
                <ShortcutRow key={s.id} shortcut={s} />
              ))}
            </Section>
          )}
        </FieldGroup>

        <p className="text-[11px] text-app-text-muted mt-3 text-center">
          {t('modifierNote', { modifier })}
        </p>
      </DialogContent>
    </Dialog>
  );
}

// --- Sub-components -------------------------------------

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <FieldSet className="gap-0">
      <FieldLegend variant="label">{title}</FieldLegend>
      <FieldGroup className="gap-3">{children}</FieldGroup>
    </FieldSet>
  );
}

function ShortcutRow({ shortcut }: { shortcut: ShortcutDefinition }) {
  return (
    <Field orientation="horizontal">
      <FieldTitle className="flex-auto font-normal">{shortcut.label}</FieldTitle>
      <ShortcutKeys shortcut={shortcut} />
    </Field>
  );
}
