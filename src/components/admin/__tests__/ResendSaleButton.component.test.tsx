// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fr from '@/messages/fr-FR.json';
import type { OutboxEntry } from '@/lib/offline/outbox';
import { canResend } from '@/lib/offline/resend-sale';

const h = vi.hoisted(() => ({
  clearRejected: vi.fn(async () => {}),
  updateRejected: vi.fn(async () => {}),
  toast: { success: vi.fn(), warning: vi.fn() },
}));
vi.mock('@/lib/offline/outbox-idb', () => ({
  getOrderOutbox: () => ({ clearRejected: h.clearRejected, updateRejected: h.updateRejected }),
}));
vi.mock('sonner', () => ({ toast: h.toast }));

import { ResendSaleButton } from '../ResendSaleButton';
import { setOutboxIdentity } from '@/lib/offline/outbox-identity';

const sale = (over: Partial<OutboxEntry> = {}): OutboxEntry => ({
  id: 'k1',
  endpoint: '/api/orders/pos',
  body: {
    items: [{ quantity: 1 }],
    payment_method: 'cash',
    collected_minor: 5000,
    client_request_id: 'k1',
  },
  createdAt: Date.UTC(2026, 11, 24, 20, 15),
  attempts: 0,
  siteSlug: 'blutable',
  detail: { lines: [], amount: '5 000 FCFA', amountMinor: 5000, currency: 'XAF' },
  ...over,
});

const fetchMock = vi.fn();
const answer = (status: number, body: object) =>
  fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));

const send = async (untick = false, over: Partial<OutboxEntry> = {}) => {
  render(
    <NextIntlClientProvider locale="fr-FR" messages={fr} timeZone="UTC">
      <ResendSaleButton entry={sale(over)} title="Vente - Table 5" />
    </NextIntlClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Renvoyer : Vente - Table 5' }));
  const box = await screen.findByRole('checkbox');
  expect(box).toBeChecked();
  const colleague = screen.queryByText(/Vente faite par un collègue/) !== null;
  if (untick) fireEvent.click(box);
  fireEvent.click(screen.getByRole('button', { name: 'Renvoyer' }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  return { ...JSON.parse(fetchMock.mock.calls[0][1].body), colleague };
};

describe('renvoyer une vente non envoyee', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('garde la cle, la somme recue, l heure et le restaurant ; sort de la liste une fois confirmee', async () => {
    answer(200, { success: true, orderNumber: 'CMD-1', paid: true });
    const body = await send();
    expect(body).toMatchObject({
      client_request_id: 'k1',
      collected_minor: 5000,
      deferred: { sold_at: Date.UTC(2026, 11, 24, 20, 15), served: true },
    });
    expect(fetchMock.mock.calls[0][1].referrer).toBe('/sites/blutable/');
    await waitFor(() => expect(h.clearRejected).toHaveBeenCalledWith(['k1']));
    expect(h.toast.success).toHaveBeenCalledWith('Vente envoyée CMD-1', undefined);
  });

  it('pas encore servie : la case decochee part au serveur', async () => {
    answer(200, { success: true, paid: true });
    expect((await send(true)).deferred.served).toBe(false);
  });

  it('vente d un collegue : le dit avant l envoi et transmet son auteur', async () => {
    setOutboxIdentity({ userId: 'moi', tenantId: 't1' });
    answer(200, { success: true, paid: true });
    const body = await send(false, { ownerUserId: 'awa' });
    expect(body.colleague).toBe(true);
    expect(body.deferred.sold_by).toBe('awa');
  });

  it('ma propre vente : rien a signaler', async () => {
    setOutboxIdentity({ userId: 'moi', tenantId: 't1' });
    answer(200, { success: true, paid: true });
    expect((await send(false, { ownerUserId: 'moi' })).colleague).toBe(false);
  });

  it('prix monte : le reste a encaisser est dit et reste dans la liste', async () => {
    answer(200, { success: true, paid: false, due: 500 });
    await send();
    await waitFor(() => expect(h.toast.warning).toHaveBeenCalled());
    const [, options] = h.toast.warning.mock.calls[0];
    expect(options.description).toMatch(/il reste 500 FCFA à encaisser/);
    // L'ecart reste dans la liste, meme apres un rechargement.
    await waitFor(() =>
      expect(h.updateRejected).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'k1', notice: expect.objectContaining({ due: 500 }) }),
      ),
    );
    expect(h.clearRejected).not.toHaveBeenCalled();
  });

  it('prix baisse : le trop-percu est dit', async () => {
    answer(200, { success: true, paid: true, excess: 500 });
    await send();
    await waitFor(() =>
      expect(h.toast.warning.mock.calls[0][1].description).toMatch(/500 FCFA de trop/),
    );
  });

  it('deja enregistree : le dit au lieu d annoncer une seconde vente', async () => {
    answer(200, { success: true, deduplicated: true, paid: true });
    await send();
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenCalledWith(
        "Vente déjà enregistrée, rien n'a été ajouté",
        undefined,
      ),
    );
  });

  it('article retire du menu : raison affichee, la vente reste dans la liste', async () => {
    answer(400, {
      error: 'Certains articles ne sont plus disponibles',
      details: ['Poulet braisé', '11111111-1111-4111-a111-111111111111'],
    });
    await send();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Certains articles ne sont plus disponibles (Poulet braisé). Elle reste',
    );
    expect(h.clearRejected).not.toHaveBeenCalled();
  });

  it.each([
    ['coupure', () => fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))],
    ['serveur en panne', () => answer(503, { error: 'x' })],
    ['portail wifi qui repond 200', () => answer(200, {})],
  ])('%s : la vente reste dans la liste', async (_name, prepare) => {
    prepare();
    await send();
    expect(await screen.findByRole('alert')).toHaveTextContent('Pas de réponse');
    expect(h.clearRejected).not.toHaveBeenCalled();
  });

  it('pas de bouton quand la somme recue est inconnue, ni pour un paiement seul', () => {
    expect(canResend(sale())).toBe(true);
    expect(canResend(sale({ body: { items: [], payment_method: 'cash' } }))).toBe(false);
    expect(canResend(sale({ body: { items: [] } }))).toBe(true);
    expect(canResend(sale({ endpoint: '/api/orders/mutations', body: { type: 'pay' } }))).toBe(
      false,
    );
  });
});
