// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/react';

const options = vi.hoisted(() => ({
  derniere: null as null | { buster?: string; maxAge?: number },
}));

vi.mock('@tanstack/react-query-persist-client', () => ({
  PersistQueryClientProvider: (props: {
    persistOptions: { buster?: string; maxAge?: number };
    children: React.ReactNode;
  }) => {
    options.derniere = props.persistOptions;
    return <>{props.children}</>;
  },
}));
vi.mock('@tanstack/query-async-storage-persister', () => ({
  createAsyncStoragePersister: () => ({}),
}));
vi.mock('@/lib/offline/idb-async-storage', () => ({ createIdbAsyncStorage: () => null }));

import { QueryProvider } from '../QueryProvider';

// Lot 2 des roles (C.10): un poste de cuisine gardait 24 heures, dans le cache de
// lecture de l'appareil, des commandes lues AVANT la version qui retire les
// montants. Le `buster` jette ce cache a la premiere charge d'une nouvelle version.
describe('QueryProvider, buster du cache persiste', () => {
  beforeEach(() => {
    options.derniere = null;
  });

  it('transmet appVersion comme buster', () => {
    render(
      <QueryProvider appVersion="abc1234">
        <span>x</span>
      </QueryProvider>,
    );

    expect(options.derniere?.buster).toBe('abc1234');
  });

  it('une autre version donne un autre buster (temoin)', () => {
    render(
      <QueryProvider appVersion="def5678">
        <span>x</span>
      </QueryProvider>,
    );

    expect(options.derniere?.buster).toBe('def5678');
    expect(options.derniere?.buster).not.toBe('abc1234');
  });

  it('sans appVersion, le buster est vide et la duree de vie reste de 24 heures', () => {
    render(
      <QueryProvider>
        <span>x</span>
      </QueryProvider>,
    );

    expect(options.derniere?.buster).toBe('');
    expect(options.derniere?.maxAge).toBe(24 * 60 * 60 * 1000);
  });
});
