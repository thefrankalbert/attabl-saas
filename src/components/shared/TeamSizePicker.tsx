'use client';

import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { TEAM_SIZES, type TeamSize } from '@/lib/establishment-types';

interface TeamSizePickerProps {
  value: TeamSize | null | undefined;
  onChange: (size: TeamSize) => void;
  /** Id du libelle qui nomme le groupe. */
  labelledBy: string;
  label: (size: TeamSize) => string;
}

/**
 * Choix de la taille de l'equipe, partage par l'onboarding et Reglages.
 *
 * Chaque tranche est un bouton autonome (bordure et coins propres, ecart de
 * 8 px). Le choix actif prend les couleurs de PaymentMethodPicker : le jeton
 * `accent` est presque noir en clair et presque blanc en sombre, et son texte
 * par defaut le rendait illisible. Le survol de la tranche choisie garde les
 * memes couleurs.
 */
export function TeamSizePicker({ value, onChange, labelledBy, label }: TeamSizePickerProps) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      value={value ?? ''}
      onValueChange={(next) => {
        // Radix renvoie '' quand on reclique le choix actif: on garde le choix.
        const picked = TEAM_SIZES.find((size) => size === next);
        if (picked) onChange(picked);
      }}
      aria-labelledby={labelledBy}
      className="w-full gap-2 data-[variant=outline]:shadow-none"
    >
      {TEAM_SIZES.map((size) => (
        <ToggleGroupItem
          key={size}
          value={size}
          className="min-h-[44px] flex-1 rounded-md border-app-border first:rounded-md last:rounded-md hover:bg-app-hover hover:text-app-text data-[variant=outline]:border-l data-[state=on]:border-app-text data-[state=on]:bg-app-text data-[state=on]:text-app-bg data-[state=on]:hover:bg-app-text data-[state=on]:hover:text-app-bg"
        >
          {label(size)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
