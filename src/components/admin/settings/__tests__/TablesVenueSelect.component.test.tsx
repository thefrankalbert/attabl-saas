// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { TablesVenueSelect } from '../TablesVenueSelect';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn() }),
  usePathname: () => '/sites/x/admin/settings/tables',
}));

const three = [
  { id: 'v1', name: 'Restaurant' },
  { id: 'v2', name: 'Bar' },
  { id: 'v3', name: 'Piscine' },
];

describe('TablesVenueSelect', () => {
  it('is hidden with a single venue', () => {
    const { container } = render(<TablesVenueSelect venues={[three[0]]} venueId="v1" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('is shown with several venues (negative witness of the test above)', () => {
    render(<TablesVenueSelect venues={three} venueId="v2" />);
    expect(screen.getByRole('combobox', { name: 'venueSelectLabel' })).toBeInTheDocument();
  });
});
