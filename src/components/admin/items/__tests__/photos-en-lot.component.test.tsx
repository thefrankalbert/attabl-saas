// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, act, cleanup, fireEvent } from '@testing-library/react';

// Defaut 18 (Le Restaurant, 18/12) : 35 photos = 35 fois le meme parcours.
// Photos choisies d'un coup, rapprochees par leur nom, revues, puis envoyees
// par le meme chemin qu'une photo seule.

const { toast, update } = vi.hoisted(() => ({
  toast: vi.fn(),
  update: vi.fn(async () => ({ success: true })),
}));
vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));
vi.mock('@/app/actions/menu-items', () => ({ actionUpdateMenuItem: update }));
vi.mock('@/lib/image-compress', () => ({ compressImage: vi.fn(async (f: Blob) => f) }));
const articles = vi.hoisted(() => ({
  data: [
    { id: 'a', name: 'Poulet yassa' },
    { id: 'b', name: 'Riz gras' },
  ] as { id: string; name: string; category?: { name: string } }[] | undefined,
}));
vi.mock('@/hooks/queries/useCategories', () => ({ useCategories: () => ({ data: [] }) }));
vi.mock('@/hooks/queries/useMenus', () => ({ useMenus: () => ({ data: [] }) }));
vi.mock('@/hooks/queries/useMenuItems', () => ({
  useMenuItems: () => ({ data: articles.data }),
}));

import { BatchPhotoDialog } from '../BatchPhotoDialog';

let fetchMock: ReturnType<typeof vi.fn>;
let revoke: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(
    async () => new Response(JSON.stringify({ url: 'https://x/photo.jpg' }), { status: 200 }),
  );
  vi.stubGlobal('fetch', fetchMock);
  // Une URL d'apercu distincte par photo : on verifie lesquelles sont liberees.
  let n = 0;
  revoke = vi.fn();
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: () => `blob:${(n += 1)}`, revokeObjectURL: revoke }),
  );
});
afterEach(() => {
  cleanup();
  toast.mockClear();
  update.mockClear();
  vi.unstubAllGlobals();
});

function ouvrir() {
  const onClose = vi.fn();
  const onDone = vi.fn();
  render(<BatchPhotoDialog isOpen onClose={onClose} tenantId="t1" onDone={onDone} />);
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error('champ introuvable');
  const img = (n: string) => new File(['x'], n, { type: 'image/jpeg' });
  fireEvent.change(input, {
    target: { files: [img('poulet-yassa.jpg'), img('IMG_0042.jpg'), img('Riz gras.png')] },
  });
  return { onClose, onDone };
}

describe('photos en lot', () => {
  it('seules les photos rapprochees partent, chacune sur son article, puis la fenetre se ferme', async () => {
    const { onClose, onDone } = ouvrir();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'send' }));
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenCalledWith('t1', 'a', { image_url: 'https://x/photo.jpg' });
    expect(update).toHaveBeenCalledWith('t1', 'b', { image_url: 'https://x/photo.jpg' });
    expect(onDone).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('un echec d envoi : message, fenetre ouverte (temoin)', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }));
    const { onClose } = ouvrir();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'send' }));
    });
    expect(update).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith({ title: 'partial', variant: 'destructive' });
  });

  it('echec partiel puis nouvel envoi : seule la photo en echec repart', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }));
    ouvrir();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'send' }));
    });
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenLastCalledWith('t1', 'b', { image_url: 'https://x/photo.jpg' });
    // Seul l'apercu de la photo envoyee (Riz gras, 3e fichier) est libere ; les autres restent affiches.
    expect(revoke.mock.calls.map((c) => c[0])).toEqual(['blob:3']);
    update.mockClear();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'send' }));
    });
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith('t1', 'a', { image_url: 'https://x/photo.jpg' });
  });

  it('articles pas encore charges : choix des photos desactive', () => {
    const avant = articles.data;
    articles.data = undefined;
    render(<BatchPhotoDialog isOpen onClose={vi.fn()} tenantId="t1" onDone={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'choose' })).toBeDisabled();
    articles.data = avant;
  });
});
