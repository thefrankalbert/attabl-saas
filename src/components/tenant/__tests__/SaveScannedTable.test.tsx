// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { readScannedTable, readScannedTableToken, saveScannedTable } from '@/hooks/useScannedTable';
import { SCANNED_TABLE_TTL_MS } from '@/lib/qr/table-param';
import { SaveScannedTable } from '../SaveScannedTable';

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-csp-nonce': 'nonce-test' }),
}));

const KEY = 'attabl_resto_table';
const TOKEN_A = 'A'.repeat(22);
const TOKEN_B = 'B'.repeat(22);

async function html(scannedTable?: string, knownTable?: string) {
  const element = await SaveScannedTable({ tenantSlug: 'resto', scannedTable, knownTable });
  return element ? renderToStaticMarkup(element) : '';
}

/** Lit le HTML envoye et execute son script, comme le navigateur a la reception. */
async function arrive(search: string, scannedTable?: string, knownTable?: string) {
  window.history.replaceState(null, '', `/${search}`);
  const script = new DOMParser()
    .parseFromString(await html(scannedTable, knownTable), 'text/html')
    .querySelector('script');
  if (!script) return;
  const current = vi.spyOn(document, 'currentScript', 'get').mockReturnValue(script);
  new Function(script.textContent ?? '')();
  current.mockRestore();
}

/** Stockage plein : lire et retirer marchent, ecrire leve. Rend le vrai stockage.
 * (Espionner Storage.prototype ne prend plus apres une premiere ecriture.) */
function fillStorage() {
  const real = window.localStorage;
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => real.getItem(key),
    removeItem: (key: string) => real.removeItem(key),
    setItem: () => {
      throw new DOMException('full', 'QuotaExceededError');
    },
  });
  return real;
}

describe('SaveScannedTable', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  beforeEach(() => {
    localStorage.clear();
    document.cookie = `${KEY}=; Path=/; Max-Age=0`;
    vi.restoreAllMocks();
  });

  it('enregistre la table et sa preuve sans React', async () => {
    await arrive(`?table=T1&k=${TOKEN_A}`, 'T1', 'T1');
    expect(readScannedTable('resto')).toBe('T1');
    expect(readScannedTableToken('resto')).toBe(TOKEN_A);
    expect(document.cookie).toContain(`${KEY}=T1`);
  });

  it('ecrit exactement la meme valeur que saveScannedTable', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    saveScannedTable('resto', 'Terrasse 1', TOKEN_A);
    const expected = localStorage.getItem(KEY);
    const expectedCookie = document.cookie;
    localStorage.clear();
    document.cookie = `${KEY}=; Path=/; Max-Age=0`;
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    await arrive(`?table=Terrasse+1&k=${TOKEN_A}`, 'Terrasse 1', 'Terrasse 1');
    expect(localStorage.getItem(KEY)).toBe(expected);
    expect(document.cookie).toBe(expectedCookie);
  });

  it('un nouveau QR remplace la table et la preuve precedentes', async () => {
    saveScannedTable('resto', 'T9', TOKEN_B);
    await arrive(`?table=T1&k=${TOKEN_A}`, 'T1', 'T1');
    expect(readScannedTable('resto')).toBe('T1');
    expect(readScannedTableToken('resto')).toBe(TOKEN_A);
  });

  it("sans preuve dans l'adresse, garde celle de la meme table, jamais celle d'une autre", async () => {
    saveScannedTable('resto', 'T1', TOKEN_A);
    await arrive('?table=T1', 'T1', 'T1');
    expect(readScannedTableToken('resto')).toBe(TOKEN_A);

    await arrive('?table=T2', 'T2', 'T2');
    expect(readScannedTable('resto')).toBe('T2');
    expect(readScannedTableToken('resto')).toBeNull();
  });

  it('ne reprend pas une preuve de plus de six heures', async () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ table: 'T1', at: Date.now() - SCANNED_TABLE_TTL_MS - 1000, token: TOKEN_A }),
    );
    await arrive('?table=T1', 'T1', 'T1');
    expect(readScannedTableToken('resto')).toBeNull();
  });

  it('ecarte une preuve mal formee', async () => {
    await arrive('?table=T1&k=trop-court', 'T1', 'T1');
    expect(readScannedTable('resto')).toBe('T1');
    expect(readScannedTableToken('resto')).toBeNull();
  });

  it("une table inconnue n'est pas retenue, et la precedente est oubliee", async () => {
    saveScannedTable('resto', 'T9', TOKEN_B);
    await arrive(`?table=TAB-99&k=${TOKEN_A}`, 'TAB-99', undefined);
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(document.cookie).not.toContain('T9');
  });

  it('liste des tables illisible : le client garde la table ou il est deja assis', async () => {
    saveScannedTable('resto', 'T1', TOKEN_A);
    await arrive(`?table=T1&k=${TOKEN_A}`, 'T1', undefined);
    expect(readScannedTable('resto')).toBe('T1');
    expect(readScannedTableToken('resto')).toBe(TOKEN_A);
    expect(document.cookie).toContain(`${KEY}=T1`);
  });

  it("sans table dans l'adresse, ne rend rien et garde la table retenue", async () => {
    saveScannedTable('resto', 'T9', TOKEN_B);
    await arrive('');
    expect(await html()).toBe('');
    expect(readScannedTable('resto')).toBe('T9');
  });

  it('stockage bloque : aucune erreur', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    await expect(arrive(`?table=T1&k=${TOKEN_A}`, 'T1', 'T1')).resolves.toBeUndefined();
  });

  it("stockage plein : l'ancienne table et son cookie ne reviennent pas", async () => {
    saveScannedTable('resto', 'T9', TOKEN_B);
    const real = fillStorage();
    await arrive(`?table=T1&k=${TOKEN_A}`, 'T1', 'T1');
    expect(real.getItem(KEY)).toBeNull();
    expect(document.cookie).not.toContain('T9');
  });

  it("stockage plein et cookie refuse : l'ancienne table part quand meme du stockage", async () => {
    saveScannedTable('resto', 'T9', TOKEN_B);
    const real = fillStorage();
    vi.spyOn(document, 'cookie', 'set').mockImplementation(() => {
      throw new DOMException('refused', 'SecurityError');
    });
    await arrive(`?table=T1&k=${TOKEN_A}`, 'T1', 'T1');
    expect(real.getItem(KEY)).toBeNull();
  });

  it("aucun texte du QR ne sort de l'attribut ni n'entre dans le script", async () => {
    const hostile = `</script><img src=x onerror=alert(1)>"' onload="alert(2)`;
    const markup = await html(hostile, hostile);
    const doc = new DOMParser().parseFromString(markup, 'text/html');
    expect(doc.querySelectorAll('script')).toHaveLength(1);
    expect(doc.querySelector('img')).toBeNull();
    const script = doc.querySelector('script');
    expect(script?.dataset.table).toBe(hostile);
    expect(script?.hasAttribute('onload')).toBe(false);
    expect(script?.textContent).not.toContain('alert');
    // Le texte du script est le meme quelle que soit la table.
    const plain = new DOMParser().parseFromString(await html('T1', 'T1'), 'text/html');
    expect(script?.textContent).toBe(plain.querySelector('script')?.textContent);
    expect(script?.getAttribute('nonce')).toBe('nonce-test');
  });
});
