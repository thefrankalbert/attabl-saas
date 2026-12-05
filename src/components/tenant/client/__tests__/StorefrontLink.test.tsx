// @vitest-environment happy-dom
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const linkProps = vi.fn();
vi.mock('next/link', () => ({
  default: (props: Record<string, unknown>) => {
    linkProps(props);
    return null;
  },
}));

import StorefrontLink, { StorefrontPreviewContext } from '../StorefrontLink';

function lastProps(): Record<string, unknown> {
  return linkProps.mock.calls[linkProps.mock.calls.length - 1][0];
}

describe('StorefrontLink', () => {
  it('desactive le prechargement dans l apercu, meme si la page le demande', () => {
    render(
      <StorefrontPreviewContext.Provider value>
        <StorefrontLink href="/sites/apercu/menu" prefetch />
      </StorefrontPreviewContext.Provider>,
    );
    expect(lastProps().prefetch).toBe(false);
  });

  it('temoin negatif : hors apercu, prefetch est transmis tel quel', () => {
    render(<StorefrontLink href="/menu" prefetch />);
    expect(lastProps().prefetch).toBe(true);
    render(<StorefrontLink href="/menu" prefetch={false} />);
    expect(lastProps().prefetch).toBe(false);
  });

  it('temoin negatif : hors apercu, prefetch absent reste undefined', () => {
    render(<StorefrontLink href="/menu" />);
    expect(lastProps().prefetch).toBeUndefined();
    expect(lastProps().href).toBe('/menu');
  });
});
