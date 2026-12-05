import Link from 'next/link';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

/**
 * Bandeau affiche quand un ajout depasse la limite du plan (espaces, membres
 * d'equipe). Decision du proprietaire du 2026-11-21: ce qui existe deja au-dela
 * de la limite continue de fonctionner, seul l'ajout est refuse (cote serveur),
 * et ce bandeau propose le plan superieur.
 */
export function PlanLimitBanner({
  message,
  ctaLabel,
  href,
}: {
  message: string;
  ctaLabel: string;
  href: string;
}) {
  return (
    <Alert
      role="status"
      className="flex flex-col gap-3 border-status-info/30 bg-status-info-bg sm:flex-row sm:items-center sm:justify-between"
    >
      <AlertDescription className="text-sm text-app-text">{message}</AlertDescription>
      <Button asChild size="sm" className="shrink-0">
        <Link href={href}>{ctaLabel}</Link>
      </Button>
    </Alert>
  );
}
