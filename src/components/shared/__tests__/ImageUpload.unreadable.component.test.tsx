// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ImgHTMLAttributes } from 'react';

import messages from '@/messages/fr-FR.json';
import ImageUpload from '../ImageUpload';

// A corrupt file named .png opened the cropper and "Appliquer" did nothing.

// The real cropper spreads mediaProps on its <img>.
vi.mock('react-easy-crop', () => ({
  default: ({
    image,
    mediaProps,
  }: {
    image: string;
    mediaProps: ImgHTMLAttributes<HTMLImageElement>;
  }) => (
    // eslint-disable-next-line @next/next/no-img-element -- test double of the cropper's own <img> (2026-12-20)
    <img src={image} alt="crop" {...mediaProps} />
  ),
}));

afterEach(cleanup);

describe('ImageUpload - unreadable file', () => {
  it.each([
    ['empty field', ''],
    ['replacing an image', '/logo.png'],
  ])('%s: closes the cropper and says why', async (_label, value) => {
    render(
      <NextIntlClientProvider locale="fr-FR" messages={messages}>
        <ImageUpload value={value} onChange={() => {}} onRemove={() => {}} />
      </NextIntlClientProvider>,
    );
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error('file input not found');
    fireEvent.change(input, {
      target: { files: [new File(['not an image'], 'logo.png', { type: 'image/png' })] },
    });

    fireEvent.error(await screen.findByAltText('crop'));

    expect(screen.getByText(messages.common.imageNotReadable)).toBeInTheDocument();
    expect(screen.queryByAltText('crop')).not.toBeInTheDocument();
  });
});
