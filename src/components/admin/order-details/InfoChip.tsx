import { Badge } from '@/components/ui/badge';

/* -- Pastille de propriete (table, serveur, heure...) ---- */
export function InfoChip({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label?: string;
  value: string;
}) {
  return (
    <Badge variant="outline" className="min-w-0 max-w-full gap-1.5 bg-app-bg py-0.5 font-normal">
      {icon}
      {label && <span className="shrink-0 text-app-text-muted">{label}:</span>}
      <span className="truncate font-medium" title={value}>
        {value}
      </span>
    </Badge>
  );
}
