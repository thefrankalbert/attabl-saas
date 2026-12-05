'use client';

import { createContext, useContext, type ReactNode } from 'react';

/**
 * Type d'etablissement fourni a l'admin, qui n'a pas de TenantProvider
 * (reserve a la vitrine). Lu par `useSegmentTerms` en repli.
 */
const SegmentFamilyContext = createContext<string | undefined>(undefined);

export function SegmentFamilyProvider({
  establishmentType,
  children,
}: {
  establishmentType?: string;
  children: ReactNode;
}) {
  return (
    <SegmentFamilyContext.Provider value={establishmentType}>
      {children}
    </SegmentFamilyContext.Provider>
  );
}

export function useSegmentEstablishmentType(): string | undefined {
  return useContext(SegmentFamilyContext);
}
