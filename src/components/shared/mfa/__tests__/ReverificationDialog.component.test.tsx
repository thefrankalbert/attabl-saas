// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

const { actionVerifyMfaCode } = vi.hoisted(() => ({ actionVerifyMfaCode: vi.fn() }));
vi.mock('@/app/actions/mfa', () => ({ actionVerifyMfaCode }));

import { useReverification } from '../ReverificationDialog';

type Resultat = { error?: string; code?: string; ok?: boolean };

let dernier: Resultat | null = null;

function Harness({ action }: { action: () => Promise<Resultat> }) {
  const { reverifiable, dialog } = useReverification();
  return (
    <>
      <button
        type="button"
        onClick={async () => {
          dernier = await reverifiable(action);
        }}
      >
        lancer
      </button>
      {dialog}
    </>
  );
}

const refus: Resultat = { error: 'Reverification requise', code: 'reverification_requise' };

beforeEach(() => {
  vi.clearAllMocks();
  dernier = null;
});

describe('useReverification', () => {
  it('sans refus de reverification: aucune boite, resultat rendu tel quel', async () => {
    const action = vi.fn(async () => ({ ok: true }));
    render(<Harness action={action} />);
    await userEvent.click(screen.getByRole('button', { name: 'lancer' }));
    await waitFor(() => expect(dernier).toEqual({ ok: true }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('refus puis code accepte: la boite s ouvre et l action est REJOUEE', async () => {
    const action = vi.fn().mockResolvedValueOnce(refus).mockResolvedValueOnce({ ok: true });
    actionVerifyMfaCode.mockResolvedValue({ success: true });
    render(<Harness action={action} />);
    await userEvent.click(screen.getByRole('button', { name: 'lancer' }));

    const champ = await screen.findByRole('textbox');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await userEvent.type(champ, '123456');
    await userEvent.click(screen.getByRole('button', { name: 'reverificationSubmit' }));

    await waitFor(() => expect(dernier).toEqual({ ok: true }));
    expect(actionVerifyMfaCode).toHaveBeenCalledWith({ code: '123456' });
    expect(action).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('reseau coupe pendant le code: dit sous le champ, le code peut se retaper', async () => {
    const action = vi.fn().mockResolvedValueOnce(refus).mockResolvedValueOnce({ ok: true });
    actionVerifyMfaCode
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue({ success: true });
    render(<Harness action={action} />);
    await userEvent.click(screen.getByRole('button', { name: 'lancer' }));
    const envoyer = async () => {
      await userEvent.type(await screen.findByRole('textbox'), '123456');
      await userEvent.click(screen.getByRole('button', { name: 'reverificationSubmit' }));
    };
    await envoyer();
    expect(await screen.findByRole('alert')).toHaveTextContent('errors.failed');
    expect(action).toHaveBeenCalledTimes(1);
    await envoyer();
    await waitFor(() => expect(dernier).toEqual({ ok: true }));
  });

  it('annulation: l action n est PAS rejouee, le refus d origine est rendu', async () => {
    const action = vi.fn().mockResolvedValue(refus);
    render(<Harness action={action} />);
    await userEvent.click(screen.getByRole('button', { name: 'lancer' }));
    await screen.findByRole('dialog');
    await userEvent.click(screen.getByRole('button', { name: 'cancel' }));

    await waitFor(() => expect(dernier).toEqual(refus));
    expect(action).toHaveBeenCalledTimes(1);
    expect(actionVerifyMfaCode).not.toHaveBeenCalled();
  });

  it('mauvais code: la boite reste ouverte avec le message, rien n est rejoue', async () => {
    const action = vi.fn().mockResolvedValue(refus);
    actionVerifyMfaCode.mockResolvedValue({ success: false, error: 'invalidCode' });
    render(<Harness action={action} />);
    await userEvent.click(screen.getByRole('button', { name: 'lancer' }));
    await userEvent.type(await screen.findByRole('textbox'), '000000');
    await userEvent.click(screen.getByRole('button', { name: 'reverificationSubmit' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('errors.invalidCode');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('deux appels simultanes partagent UNE boite et sont tous rejoues', async () => {
    const a = vi.fn().mockResolvedValueOnce(refus).mockResolvedValueOnce({ ok: true });
    const b = vi.fn().mockResolvedValueOnce(refus).mockResolvedValueOnce({ ok: true });
    actionVerifyMfaCode.mockResolvedValue({ success: true });
    const sortie: Resultat[] = [];
    function Double() {
      const { reverifiable, dialog } = useReverification();
      return (
        <>
          <button
            type="button"
            onClick={() => {
              void Promise.all([reverifiable(a), reverifiable(b)]).then((r) => sortie.push(...r));
            }}
          >
            deux
          </button>
          {dialog}
        </>
      );
    }
    render(<Double />);
    await userEvent.click(screen.getByRole('button', { name: 'deux' }));
    await userEvent.type(await screen.findByRole('textbox'), '123456');
    await act(async () => {
      await userEvent.click(screen.getByRole('button', { name: 'reverificationSubmit' }));
    });
    await waitFor(() => expect(sortie).toHaveLength(2));
    expect(sortie).toEqual([{ ok: true }, { ok: true }]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(a).toHaveBeenCalledTimes(2);
    expect(b).toHaveBeenCalledTimes(2);
    // Un seul code a suffi pour les deux.
    expect(actionVerifyMfaCode).toHaveBeenCalledTimes(1);
  });

  it('demontage boite ouverte: la promesse en attente est resolue (rien de retenu), refus rendu', async () => {
    const action = vi.fn().mockResolvedValue(refus);
    const { unmount } = render(<Harness action={action} />);
    await userEvent.click(screen.getByRole('button', { name: 'lancer' }));
    await screen.findByRole('dialog');
    unmount();
    await waitFor(() => expect(dernier).toEqual(refus));
    expect(action).toHaveBeenCalledTimes(1);
  });
});
