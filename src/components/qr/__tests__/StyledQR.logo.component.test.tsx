// @vitest-environment happy-dom
import { render, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { StyledQR } from '@/components/qr/StyledQR';

const created = vi.hoisted(() => [] as Array<{ imageOptions?: { saveAsBlob?: boolean } }>);

vi.mock('qr-code-styling', () => ({
  default: class {
    constructor(options: { imageOptions?: { saveAsBlob?: boolean } }) {
      created.push(options);
    }
    append() {}
    update() {}
  },
}));

describe('StyledQR with a logo', () => {
  // With saveAsBlob (the library default) the logo is re-read with XHR, which
  // the CSP blocks for data: URLs, and the whole QR code disappears.
  it('never asks the library to re-read the logo over XHR', async () => {
    render(
      <StyledQR
        value="https://example.test"
        size={100}
        fgColor="#000000"
        bgColor="#ffffff"
        dotStyle="square"
        cornerStyle="square"
        errorCorrection="M"
        logoSrc="data:image/png;base64,AAAA"
      />,
    );
    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0].imageOptions?.saveAsBlob).toBe(false);
  });
});
