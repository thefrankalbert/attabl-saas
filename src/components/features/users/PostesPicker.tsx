'use client';

import { useTranslations } from 'next-intl';
import { Checkbox } from '@/components/ui/checkbox';
import { Item, ItemContent, ItemDescription, ItemMedia } from '@/components/ui/item';
import { Label } from '@/components/ui/label';
import { buildRoleConfig } from '@/lib/role-config';
import { STAFF_POSTES, type StaffPoste } from '@/types/permission.types';

interface PostesPickerProps {
  /** Prefixe des `id` des cases (deux formulaires peuvent coexister). */
  idPrefix: string;
  value: readonly StaffPoste[];
  onChange: (postes: StaffPoste[]) => void;
  /**
   * Postes que l'acteur a le droit de donner (`canGrantPostes`, meme regle que
   * le serveur). Les autres ne sont pas proposes: les cocher finirait en refus.
   */
  grantable: readonly StaffPoste[];
  /** `id` du libelle visible du groupe (nom accessible). */
  labelledBy: string;
  /**
   * Postes de depart proposes pour cet etablissement (type et taille), dans
   * l'ordre voulu. Passe seulement par les formulaires d'invitation : le
   * dialogue de modification ne le recoit pas et garde la grille unique.
   */
  suggested?: readonly StaffPoste[];
}

/**
 * Cases a cocher des postes attribuables (le proprietaire n'en fait pas
 * partie), limitees a ceux que l'acteur peut donner. Un poste deja porte par la
 * personne reste affiche, pour pouvoir le retirer. Plusieurs postes se
 * cumulent: la personne obtient les droits de chacun. L'ordre rendu est l'ordre
 * canonique, quel que soit l'ordre des clics. Avec `suggested`, les postes de
 * depart passent en premier dans un sous-groupe nomme, les autres suivent.
 */
export default function PostesPicker({
  idPrefix,
  value,
  onChange,
  grantable,
  labelledBy,
  suggested,
}: PostesPickerProps) {
  const t = useTranslations('users');
  const config = buildRoleConfig(t);

  const toggle = (poste: StaffPoste, checked: boolean) => {
    const next = new Set(value);
    if (checked) next.add(poste);
    else next.delete(poste);
    onChange(STAFF_POSTES.filter((p) => next.has(p)));
  };

  const visible = STAFF_POSTES.filter((p) => grantable.includes(p) || value.includes(p));
  const first = (suggested ?? []).filter((p) => visible.includes(p));
  const rest = visible.filter((p) => !first.includes(p));

  const renderPoste = (poste: StaffPoste) => {
    const { label } = config[poste];
    const id = `${idPrefix}-${poste}`;
    return (
      <Item key={poste} variant="outline" size="sm" className="flex-nowrap items-start">
        <ItemMedia>
          <Checkbox
            id={id}
            checked={value.includes(poste)}
            onCheckedChange={(checked) => toggle(poste, checked === true)}
          />
        </ItemMedia>
        <ItemContent className="min-w-0">
          <Label htmlFor={id} className="cursor-pointer">
            {label}
          </Label>
          <ItemDescription className="line-clamp-none">{t(`posteDesc.${poste}`)}</ItemDescription>
        </ItemContent>
      </Item>
    );
  };

  const gridClass = 'grid grid-cols-1 gap-2';

  if (first.length === 0) {
    return (
      <div className={gridClass} role="group" aria-labelledby={labelledBy}>
        {visible.map(renderPoste)}
      </div>
    );
  }

  const suggestedTitleId = `${idPrefix}-suggested-title`;
  const otherTitleId = `${idPrefix}-other-title`;
  return (
    <div className="space-y-4" role="group" aria-labelledby={labelledBy}>
      <div className="space-y-2" role="group" aria-labelledby={suggestedTitleId}>
        <p id={suggestedTitleId} className="text-xs font-medium text-app-text-secondary">
          {t('suggestedPostesTitle')}
        </p>
        <div className={gridClass}>{first.map(renderPoste)}</div>
      </div>
      {rest.length > 0 && (
        <div className="space-y-2" role="group" aria-labelledby={otherTitleId}>
          <p id={otherTitleId} className="text-xs font-medium text-app-text-secondary">
            {t('otherPostesTitle')}
          </p>
          <div className={gridClass}>{rest.map(renderPoste)}</div>
        </div>
      )}
    </div>
  );
}
