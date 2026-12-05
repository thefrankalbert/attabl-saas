// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { ClearInviteIntent } from '../ClearInviteIntent';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('page d inscription : le cookie d invitation par lien est efface a l ouverture', () => {
  it('appelle DELETE /api/invitations/intent une fois, sans rien rendre', () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);
    const { container } = render(<ClearInviteIntent />);
    expect(container.innerHTML).toBe('');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/invitations/intent');
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'DELETE' });
  });
});
