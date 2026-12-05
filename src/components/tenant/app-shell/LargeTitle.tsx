import type { ReactNode } from 'react';

/** Titre d'une racine d'onglet: 34 px gras sur iOS, 28 px sur Android (CSS, sans flash). */
export function LargeTitle({ children }: { children: ReactNode }) {
  return (
    <h1 className="text-[34px] font-bold leading-[1.1] tracking-[-0.5px] text-[var(--color-ink)] group-data-[platform=android]/app:text-[28px] group-data-[platform=android]/app:font-normal group-data-[platform=android]/app:leading-9 group-data-[platform=android]/app:tracking-normal">
      {children}
    </h1>
  );
}
