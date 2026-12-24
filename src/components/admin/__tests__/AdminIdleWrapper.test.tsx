// @vitest-environment happy-dom
/**
 * Verrouillage de l'ecran (constat A3 du 23/12/2026) : recharger la page ou
 * ouvrir un nouvel onglet ne doit pas retirer le verrou. Le verrou est lie a la
 * session : une nouvelle connexion (autre session) n'est pas bloquee.
 */
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const lock = vi.fn();
let sortie: (() => void) | undefined;
vi.mock('next/dynamic', () => ({
  default: () => (props: { isLocked: boolean; onSignedOut?: () => void }) => {
    lock(props.isLocked);
    sortie = props.onSignedOut;
    return null;
  },
}));
const recharger = vi.fn();

let changementSession: (evenement?: string) => void = () => undefined;
let abonnements = 0;
let lireClaims: () => Promise<unknown> = async () => ({
  data: { claims: { session_id: 'session-a' } },
  error: null,
});
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: {
      getClaims: () => lireClaims(),
      onAuthStateChange: (rappel: (evenement?: string) => void) => {
        abonnements += 1;
        changementSession = rappel;
        return { data: { subscription: { unsubscribe: () => undefined } } };
      },
    },
  }),
}));

// Le module garde une copie du verrou en memoire : un module neuf par test.
let AdminIdleWrapper: typeof import('../AdminIdleWrapper').AdminIdleWrapper;
beforeEach(async () => {
  // Serveur joignable par defaut (sonde /api/health du mode mot de passe).
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}', { status: 200 })),
  );
  lireClaims = async () => ({ data: { claims: { session_id: 'session-a' } }, error: null });
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...window.location, reload: recharger },
  });
  recharger.mockClear();
  abonnements = 0;
  vi.resetModules();
  ({ AdminIdleWrapper } = await import('../AdminIdleWrapper'));
});

const CLE = 'attabl-ecran-verrouille';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
  lock.mockClear();
});

// Le temps avance seconde par seconde : la sonde du serveur se resout entre deux tics.
async function avancer(secondes: number) {
  for (let i = 0; i < secondes; i++) {
    await act(async () => {
      vi.advanceTimersByTime(1_000);
    });
  }
}

async function rendre(idleTimeoutMinutes: number | null) {
  render(
    <AdminIdleWrapper
      idleTimeoutMinutes={idleTimeoutMinutes}
      screenLockMode="password"
      tenantName="Test"
    >
      <p>contenu</p>
    </AdminIdleWrapper>,
  );
  // Laisse la lecture de la session se terminer.
  await act(async () => {});
}

describe('AdminIdleWrapper', () => {
  it('meme session rechargee : reste verrouille', async () => {
    localStorage.setItem(CLE, 'session-a');
    await rendre(5);
    expect(lock).toHaveBeenLastCalledWith(true);
  });

  it('nouvelle connexion (autre session) : le vieux verrou ne bloque pas', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    // Session A se verrouille.
    const premier = render(
      <AdminIdleWrapper idleTimeoutMinutes={1} screenLockMode="password" tenantName="Test">
        <p>contenu</p>
      </AdminIdleWrapper>,
    );
    await act(async () => {});
    await avancer(61);
    expect(lock).toHaveBeenLastCalledWith(true);
    premier.unmount();
    // Deconnexion puis nouvelle connexion : session B sur le meme appareil.
    lireClaims = async () => ({ data: { claims: { session_id: 'session-b' } }, error: null });
    await rendre(1);
    expect(lock).toHaveBeenLastCalledWith(false);
    expect(recharger).not.toHaveBeenCalled();
  });

  it('session lue plus tard (au chargement elle etait illisible) : verrou applique', async () => {
    lireClaims = async () => {
      throw new Error('hors ligne');
    };
    localStorage.setItem(CLE, 'session-b');
    await rendre(5);
    expect(lock).toHaveBeenLastCalledWith(true);
    lireClaims = async () => ({ data: { claims: { session_id: 'session-b' } }, error: null });
    await act(async () => {
      changementSession('TOKEN_REFRESHED');
    });
    expect(lock).toHaveBeenLastCalledWith(true);
    expect(recharger).not.toHaveBeenCalled();
  });

  it('autre compte connecte dans un autre onglet : rechargement, jamais d ouverture', async () => {
    localStorage.setItem(CLE, 'session-a');
    await rendre(5);
    expect(lock).toHaveBeenLastCalledWith(true);
    lireClaims = async () => ({ data: { claims: { session_id: 'session-intrus' } }, error: null });
    await act(async () => {
      changementSession('SIGNED_IN');
    });
    expect(recharger).toHaveBeenCalled();
    expect(lock).toHaveBeenLastCalledWith(true);
  });

  it('deconnexion depuis un autre onglet : un onglet verrouille reste couvert et se recharge', async () => {
    localStorage.setItem(CLE, 'session-a');
    await rendre(5);
    expect(lock).toHaveBeenLastCalledWith(true);
    act(() => {
      localStorage.setItem(CLE, 'deconnecte');
      window.dispatchEvent(new StorageEvent('storage', { key: CLE, newValue: 'deconnecte' }));
    });
    expect(lock).not.toHaveBeenLastCalledWith(false);
    expect(lock).toHaveBeenLastCalledWith(true);
    expect(recharger).toHaveBeenCalled();
  });

  it('session lue en retard et differente du verrou : reste couvert et se recharge', async () => {
    lireClaims = async () => {
      throw new Error('hors ligne');
    };
    localStorage.setItem(CLE, 'session-a');
    await rendre(5);
    expect(lock).toHaveBeenLastCalledWith(true);
    lireClaims = async () => ({ data: { claims: { session_id: 'session-b' } }, error: null });
    await act(async () => {
      changementSession('TOKEN_REFRESHED');
    });
    expect(lock).toHaveBeenLastCalledWith(true);
    expect(recharger).toHaveBeenCalled();
  });

  it('temoin : deverrouillage par mot de passe dans un autre onglet, ouverture sans rechargement', async () => {
    localStorage.setItem(CLE, 'session-a');
    await rendre(5);
    act(() => {
      localStorage.removeItem(CLE);
      window.dispatchEvent(new StorageEvent('storage', { key: CLE, newValue: null }));
    });
    expect(lock).toHaveBeenLastCalledWith(false);
    expect(recharger).not.toHaveBeenCalled();
  });

  it('deconnexion dans un autre onglet : rechargement', async () => {
    await rendre(5);
    await act(async () => {
      changementSession('SIGNED_OUT');
    });
    expect(recharger).toHaveBeenCalled();
  });

  it('sortie par deconnexion sur un verrou sans session : la connexion suivante est libre', async () => {
    localStorage.setItem(CLE, '?');
    await rendre(5);
    expect(lock).toHaveBeenLastCalledWith(true);
    act(() => {
      sortie?.();
    });
    expect(localStorage.getItem(CLE)).toBe('deconnecte');
    lireClaims = async () => ({ data: { claims: { session_id: 'session-b' } }, error: null });
    vi.resetModules();
    ({ AdminIdleWrapper } = await import('../AdminIdleWrapper'));
    await rendre(5);
    expect(lock).toHaveBeenLastCalledWith(false);
  });

  it('apres une nouvelle connexion, une ouverture hors ligne n est pas couverte', async () => {
    localStorage.setItem(CLE, 'deconnecte');
    await rendre(5);
    expect(lock).toHaveBeenLastCalledWith(false);
    expect(localStorage.getItem(CLE)).toBe('libre:session-a');
    // Rechargement hors ligne : session illisible.
    lireClaims = async () => {
      throw new Error('hors ligne');
    };
    vi.resetModules();
    ({ AdminIdleWrapper } = await import('../AdminIdleWrapper'));
    await rendre(5);
    expect(lock).toHaveBeenLastCalledWith(false);
  });

  it('temoin : verrou de la session en cours, ouverture hors ligne couverte', async () => {
    lireClaims = async () => {
      throw new Error('hors ligne');
    };
    localStorage.setItem(CLE, 'session-a');
    await rendre(5);
    expect(lock).toHaveBeenLastCalledWith(true);
  });

  it('un onglet verrouille qui voit le marqueur libre se recharge sans s ouvrir', async () => {
    localStorage.setItem(CLE, 'session-a');
    await rendre(5);
    act(() => {
      localStorage.setItem(CLE, 'libre:session-b');
      window.dispatchEvent(new StorageEvent('storage', { key: CLE, newValue: 'libre:session-b' }));
    });
    expect(lock).toHaveBeenLastCalledWith(true);
    expect(recharger).toHaveBeenCalled();
  });

  it('mode mot de passe hors ligne : pas de verrou pose, pose au retour du reseau', async () => {
    const enLigne = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    await rendre(1);
    act(() => {
      vi.advanceTimersByTime(3 * 60_000);
    });
    expect(lock).toHaveBeenLastCalledWith(false);
    expect(localStorage.getItem(CLE)).toBeNull();
    enLigne.mockReturnValue(true);
    for (let i = 0; i < 3; i++) {
      await act(async () => {
        vi.advanceTimersByTime(1_000);
      });
    }
    expect(lock).toHaveBeenLastCalledWith(true);
    enLigne.mockRestore();
  });

  it('mode mot de passe, wifi allume mais serveur injoignable : pas de verrou, sonde espacee', async () => {
    const sondes = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    vi.stubGlobal('fetch', sondes);
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    await rendre(1);
    for (let i = 0; i < 90; i++) {
      await act(async () => {
        vi.advanceTimersByTime(1_000);
      });
    }
    expect(lock).toHaveBeenLastCalledWith(false);
    // 90 s apres le delai : au plus 3 sondes (une par 30 s), pas une par seconde.
    expect(sondes.mock.calls.length).toBeGreaterThan(0);
    expect(sondes.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it.each([
    [429, true],
    [503, false],
  ])('sonde du serveur : reponse %i, verrou pose = %s', async (statut, verrouille) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: statut })),
    );
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    await rendre(1);
    await avancer(65);
    expect(lock).toHaveBeenLastCalledWith(verrouille);
  });

  it('temoin : serveur joignable, le verrou se pose', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 200 })),
    );
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    await rendre(1);
    for (let i = 0; i < 65; i++) {
      await act(async () => {
        vi.advanceTimersByTime(1_000);
      });
    }
    expect(lock).toHaveBeenLastCalledWith(true);
  });

  it('temoin : verrou deja pose, une coupure ne l ouvre pas', async () => {
    const enLigne = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    localStorage.setItem(CLE, 'session-a');
    await rendre(5);
    expect(lock).toHaveBeenLastCalledWith(true);
    enLigne.mockRestore();
  });

  it('verrou pose sans session connue : vaut pour toutes', async () => {
    localStorage.setItem(CLE, '?');
    await rendre(5);
    expect(lock).toHaveBeenLastCalledWith(true);
  });

  it('session illisible : un verrou stocke s applique', async () => {
    lireClaims = async () => {
      throw new Error('reseau');
    };
    localStorage.setItem(CLE, 'session-ancienne');
    await rendre(5);
    expect(lock).toHaveBeenLastCalledWith(true);
  });

  it('temoin : rien de stocke, ecran ouvert', async () => {
    await rendre(5);
    expect(lock).toHaveBeenLastCalledWith(false);
  });

  it('suit un verrou pose depuis un autre onglet', async () => {
    await rendre(5);
    act(() => {
      localStorage.setItem(CLE, 'session-a');
      window.dispatchEvent(new StorageEvent('storage', { key: CLE, newValue: 'session-a' }));
    });
    expect(lock).toHaveBeenLastCalledWith(true);
  });

  it('le verrou pose porte la session en cours', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    await rendre(1);
    await avancer(61);
    expect(localStorage.getItem(CLE)).toBe('session-a');
    expect(lock).toHaveBeenLastCalledWith(true);
  });

  it('stockage refuse par le navigateur : le verrou tient en memoire', async () => {
    const refuse = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => undefined,
    };
    vi.stubGlobal('localStorage', refuse);
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    await rendre(1);
    await avancer(61);
    expect(lock).toHaveBeenLastCalledWith(true);
  });

  it('verrouillage desactive : aucune lecture de session, aucun abonnement, aucun rechargement', async () => {
    const lecture = vi.fn(lireClaims);
    lireClaims = lecture;
    localStorage.setItem(CLE, 'deconnecte');
    await rendre(null);
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: CLE, newValue: 'session-x' }));
    });
    expect(lecture).not.toHaveBeenCalled();
    expect(abonnements).toBe(0);
    expect(recharger).not.toHaveBeenCalled();
    expect(lock).toHaveBeenLastCalledWith(false);
  });

  it('temoin : verrouillage active, la session est lue et suivie', async () => {
    await rendre(5);
    expect(abonnements).toBe(1);
  });

  it('temoin : verrouillage desactive par le restaurant, un ancien verrou stocke est ignore', async () => {
    localStorage.setItem(CLE, 'session-a');
    await rendre(null);
    expect(lock).toHaveBeenLastCalledWith(false);
  });
});
