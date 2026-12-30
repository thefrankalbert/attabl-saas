import { useMemo, useState } from 'react';
import type { PlatformTenantRow, PlatformUserRow } from '@/types/platform-admin.types';

/** Les listes de la console : vivants filtres par la recherche, corbeille, comptes. */
export function useTenantViews(tenants: PlatformTenantRow[], users: PlatformUserRow[]) {
  const [query, setQuery] = useState('');
  /** "Voir son equipe" : ce restaurant seul, pas les homonymes partiels. */
  const [onlyId, setOnlyId] = useState<string | null>(null);

  const usersByTenant = useMemo(() => {
    const map = new Map<string, PlatformUserRow[]>();
    for (const u of users) {
      const list = map.get(u.tenant_id) ?? [];
      list.push(u);
      map.set(u.tenant_id, list);
    }
    return map;
  }, [users]);

  const liveTenants = useMemo(() => tenants.filter((x) => !x.deleted_at), [tenants]);
  const deletedTenants = useMemo(() => tenants.filter((x) => x.deleted_at), [tenants]);

  const visible = useMemo(() => {
    if (onlyId) return liveTenants.filter((x) => x.id === onlyId);
    const q = query.trim().toLowerCase();
    if (!q) return liveTenants;
    return liveTenants.filter(
      (x) => x.name.toLowerCase().includes(q) || x.slug.toLowerCase().includes(q),
    );
  }, [liveTenants, query, onlyId]);

  function search(value: string) {
    setQuery(value);
    setOnlyId(null);
  }

  function showOnly(tn: { id: string; name: string }) {
    setQuery(tn.name);
    setOnlyId(tn.id);
  }

  return { query, search, showOnly, visible, deletedTenants, usersByTenant };
}
