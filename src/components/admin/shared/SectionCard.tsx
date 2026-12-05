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
  children,
  ...rest
}: {
  icon: IconSvgElement;
  title: string;
  action?: React.ReactNode;
  className?: string;
  contentClassName?: string;
  /** Marges serrees, pour une colonne etroite (panneau d'actions de la fiche commande). */
  compact?: boolean;
  'data-testid'?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className={cn('min-w-0', className)} {...rest}>
      <CardHeader
        className={cn(
          'flex-row flex-wrap items-center gap-2 space-y-0 pb-0',
          compact && 'p-3 pb-0',
        )}
      >
        <CardTitle className="flex items-center gap-2 text-base">
          <HugeiconsIcon
            icon={icon}
            size={16}
            strokeWidth={1.5}
            className="text-muted-foreground"
          />
          {title}
        </CardTitle>
        {action ? <div className="ml-auto flex items-center gap-2">{action}</div> : null}
      </CardHeader>
      <CardContent className={cn('pt-4', compact && 'p-3 pt-3', contentClassName)}>
        {children}
      </CardContent>
    </Card>
  );
}
