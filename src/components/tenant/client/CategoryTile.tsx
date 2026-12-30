import Image from 'next/image';
import { TenantLink } from './StorefrontLink';
import { Photo } from '@/components/tenant/client/Photo';
import { cn } from '@/lib/utils';
import { CategoryIcon } from './CategoryIcon';
import { getRailIllustrations } from './category-illustration';

export interface ClientCategory {
  id: string;
  label: string;
  /** Nom d'origine de la categorie, cle de `?section=` sur /menu. */
  section: string;
  icon: string;
  bgColor?: string;
  fgColor?: string;
  coverUrl?: string | null;
}

/** Carte: nom en haut a gauche, image en bas a droite. */
function CategoryTile({
  category,
  slug,
  illustration,
}: {
  category: ClientCategory;
  slug: string;
  illustration: string | null;
}) {
  return (
    <TenantLink
      slug={slug}
      path={`/menu?section=${encodeURIComponent(category.section)}`}
      aria-label={category.label}
      className="relative h-[92px] snap-start overflow-hidden rounded-[var(--radius-card)] bg-[var(--color-surface-alt)] transition-transform active:scale-95"
    >
      <span className="absolute top-2.5 left-3 line-clamp-3 max-w-[92px] text-[13px] leading-tight font-semibold break-words text-[var(--color-ink)]">
        {category.label}
      </span>
      <span className="absolute right-0 bottom-0 size-[72px]">
        {illustration ? (
          <Image
            src={illustration}
            alt={category.label}
            fill
            unoptimized
            className="object-contain"
          />
        ) : category.coverUrl ? (
          <span className="absolute inset-1 overflow-hidden rounded-full">
            <Photo src={category.coverUrl} alt={category.label} kind="food" fill sizes="72px" />
          </span>
        ) : (
          <span
            className="flex size-full items-center justify-center"
            style={{ color: category.fgColor }}
          >
            <CategoryIcon name={category.icon} size={34} />
          </span>
        )}
      </span>
    </TenantLink>
  );
}

interface CategoryRailProps {
  categories: ClientCategory[];
  /** Restaurant: chaque carte ouvre /menu?section=<categorie> chez lui. */
  slug: string;
  /** Reglage du restaurant: faux = seulement ses photos et les icones. */
  illustrations?: boolean;
}

/** Deux rangees qui defilent de cote; une seule quand tout tient a l'ecran. */
export function CategoryRail({ categories, slug, illustrations = true }: CategoryRailProps) {
  const images = illustrations ? getRailIllustrations(categories) : [];
  return (
    <div
      data-defilement-voulu
      className={cn(
        'grid snap-x scroll-px-4 auto-cols-[164px] grid-flow-col gap-2.5 overflow-x-auto px-4 [scrollbar-width:none]',
        categories.length > 2 && 'grid-rows-2',
      )}
    >
      {categories.map((category, index) => (
        <CategoryTile
          key={category.id}
          category={category}
          slug={slug}
          illustration={images[index] ?? null}
        />
      ))}
    </div>
  );
}
