import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';

/** Carte de section des pages admin (motif valide du tableau de bord): icone grise + titre, action a droite. */
export function SectionCard({
  icon,
  title,
  action,
  className,
  contentClassName,
  compact = false,
  headingLevel,
  children,
  ...rest
}: {
  icon: IconSvgElement;
  title: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  contentClassName?: string;
  /** Marges serrees, pour une colonne etroite (panneau d'actions de la fiche commande). */
  compact?: boolean;
  /** Niveau du titre pour la navigation par titres des lecteurs d'ecran. Sans valeur, le titre reste un simple bloc. */
  headingLevel?: 'h2' | 'h3';
  'data-testid'?: string;
  children: React.ReactNode;
}) {
  const Heading = headingLevel ?? 'div';
  return (
    <Card className={cn('min-w-0', className)} {...rest}>
      <CardHeader
        className={cn(
          'flex-row flex-wrap items-center gap-2 space-y-0 pb-0',
          compact && 'p-3 pb-0',
        )}
      >
        <CardTitle className="text-base leading-snug">
          <Heading className="flex items-center gap-2">
            <HugeiconsIcon
              icon={icon}
              size={16}
              strokeWidth={1.5}
              className="shrink-0 text-app-text-muted"
            />
            {title}
          </Heading>
        </CardTitle>
        {action ? <div className="ml-auto flex items-center gap-2">{action}</div> : null}
      </CardHeader>
      <CardContent className={cn('pt-4', compact && 'p-3 pt-3', contentClassName)}>
        {children}
      </CardContent>
    </Card>
  );
}
