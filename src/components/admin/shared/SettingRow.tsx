import type { ReactNode } from 'react';
import type { IconSvgElement } from '@hugeicons/react';
import { SectionCard } from '@/components/admin/shared/SectionCard';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from '@/components/ui/field';
import { cn } from '@/lib/utils';

/** Groupe de reglages: carte de section, phrase de contexte, puis des lignes `SettingRow` separees par un filet. */
export function SettingsGroup({
  icon,
  title,
  description,
  action,
  className,
  children,
}: {
  icon: IconSvgElement;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <SectionCard
      icon={icon}
      title={title}
      action={action}
      headingLevel="h2"
      className={className}
      contentClassName="pt-2"
    >
      {description ? <p className="mb-1 text-xs text-app-text-muted">{description}</p> : null}
      <FieldGroup className="gap-0 divide-y divide-app-border">{children}</FieldGroup>
    </SectionCard>
  );
}

/**
 * Un reglage: `Field` shadcn responsive, comme `Row` de l'onboarding. Libelle et description a
 * gauche, controle a droite a la taille de son contenu; empile quand la carte fait moins de 448px
 * (requete de conteneur du `FieldGroup`, independante du viewport et de la barre laterale).
 */
export function SettingRow({
  label,
  description,
  htmlFor,
  hint,
  wide = false,
  inline = false,
  className,
  children,
}: {
  label: ReactNode;
  description?: ReactNode;
  /** Id du controle, pour relier le libelle quand ce n'est pas un `Switch` nomme par `aria-label`. */
  htmlFor?: string;
  /** Ligne d'aide ou d'erreur sous la description. */
  hint?: ReactNode;
  /** Colonne de controle a largeur fixe, pour un champ de saisie ou une liste. */
  wide?: boolean;
  /** Interrupteur ou case: reste sur la meme ligne que le libelle, meme sur telephone. */
  inline?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Field
      orientation={inline ? 'horizontal' : 'responsive'}
      className={cn('py-3 first:pt-1 last:pb-1', className)}
    >
      <FieldContent className="min-w-0 flex-1">
        {htmlFor ? (
          <FieldLabel htmlFor={htmlFor}>{label}</FieldLabel>
        ) : (
          <FieldTitle>{label}</FieldTitle>
        )}
        {description ? <FieldDescription>{description}</FieldDescription> : null}
        {hint}
      </FieldContent>
      <div
        className={cn(
          'flex min-w-0 items-center gap-2',
          !inline && '@md/field-group:shrink-0',
          wide && '@md/field-group:w-64!',
        )}
      >
        {children}
      </div>
    </Field>
  );
}
