import { Input } from '@/components/ui/input';

/**
 * Pot de miel : invisible pour un humain, rempli par les robots. Conteneur
 * taille-0 clippe, jamais de position negative (cela cree une zone scrollable).
 */
export function BetaHoneypot({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="h-0 w-0 overflow-hidden opacity-0" aria-hidden="true">
      <Input
        type="text"
        name="siteWeb"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        tabIndex={-1}
        autoComplete="off"
      />
    </div>
  );
}
