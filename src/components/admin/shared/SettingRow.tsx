import type { ReactNode } from 'react';
import type { IconSvgElement } from '@hugeicons/react';
import { SectionCard } from '@/components/admin/shared/SectionCard';
import { Label } from '@/components/ui/label';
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
      <div className="divide-y divide-app-border">{children}</div>
    </SectionCard>
  );
}

/**
 * Un reglage: libelle et description a gauche, controle a droite a la taille de son contenu.
 * Cote a cote seulement a partir de lg: entre sm et lg, une barre laterale depliee sur tablette
 * retrecit la carte et le libelle se retrouvait ecrase mot par mot. Pas de requete de conteneur
 * ici (interdite en admin par la regle attabl/no-container-query-in-admin-layout).
 */
export function SettingRow({
  label,
  description,
  htmlFor,
  hint,
  className,
  children,
}: {
  label: ReactNode;
  description?: ReactNode;
  /** Id du controle, pour relier le libelle quand ce n'est pas un `Switch` nomme par `aria-label`. */
  htmlFor?: string;
  /** Ligne d'aide ou d'erreur sous la description. */
  hint?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        'flex flex-col gap-2 py-3 first:pt-1 last:pb-1 lg:flex-row lg:items-center lg:justify-between lg:gap-6',
        className,
      )}
    >
      <div className="min-w-0">
        {htmlFor ? (
          <Label htmlFor={htmlFor} className="text-sm font-medium text-app-text">
            {label}
          </Label>
        ) : (
          <p className="text-sm font-medium text-app-text">{label}</p>
        )}
        {description ? <p className="mt-0.5 text-xs text-app-text-muted">{description}</p> : null}
        {hint}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}
