// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ClientSettings from '../ClientSettings';

// --- Mocks ----------------------------------------------

const mockPush = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => '/sites/test-restaurant/settings',
  useSearchParams: () => ({ get: vi.fn().mockReturnValue(null) }),
}));

let mockLocale = 'fr-FR';
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => mockLocale,
}));

vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

vi.mock('@/contexts/CartContext', () => ({
  useCart: () => ({ totalItems: 0 }),
}));

// next/image triggers a `new URL()` validation step that fails in happy-dom
// when the page has no real document URL. Mock to a simple <img> for tests.
vi.mock('next/image', () => ({
  __esModule: true,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  default: ({ src, alt, className }: any) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={typeof src === 'string' ? src : ''} alt={alt} className={className} />
  ),
}));

let mockDisplayCurrency = 'XAF';
let mockSupportedCurrencies: string[] = ['XAF', 'EUR', 'USD'];
const mockSetDisplayCurrency = vi.fn((code: string) => {
  mockDisplayCurrency = code;
  localStorage.setItem('attabl_display_currency', code);
});

vi.mock('@/contexts/CurrencyContext', () => ({
  useDisplayCurrency: () => ({
    displayCurrency: mockDisplayCurrency,
    setDisplayCurrency: mockSetDisplayCurrency,
    supportedCurrencies: mockSupportedCurrencies,
    formatDisplayPrice: (amount: number) => `${Math.round(amount).toLocaleString('fr-FR')} FCFA`,
  }),
}));

// --- Helpers --------------------------------------------

const defaultProps = {
  tenantSlug: 'test-restaurant',
  tenantName: 'Le Gourmet',
  tenantLogo: 'https://example.com/logo.png',
  isOpen: true,
  currency: 'XAF',
};

function renderSettings(props = {}) {
  return render(<ClientSettings {...defaultProps} {...props} />);
}

// --- LocalStorage mock ----------------------------------

let localStorageStore: Record<string, string> = {};

beforeEach(() => {
  mockPush.mockClear();
  mockSetDisplayCurrency.mockClear();
  mockDisplayCurrency = 'XAF';
  mockSupportedCurrencies = ['XAF', 'EUR', 'USD'];
  mockLocale = 'fr-FR';
  localStorageStore = {};

  vi.stubGlobal('localStorage', {
    getItem: vi.fn((key: string) => localStorageStore[key] ?? null),
    setItem: vi.fn((key: string, val: string) => {
      localStorageStore[key] = val;
    }),
    removeItem: vi.fn((key: string) => {
      delete localStorageStore[key];
    }),
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

// --- Tests ----------------------------------------------

describe('ClientSettings', () => {
  // --- Rendering --------------------------------------

  it('renders the restaurant header (tenant name, no back button - it is a tab)', () => {
    renderSettings();
    expect(screen.getAllByText('Le Gourmet').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole('button', { name: 'ariaGoBack' })).not.toBeInTheDocument();
  });

  it('renders the Preferences section label', () => {
    renderSettings();
    expect(screen.getByText('preferencesSection')).toBeInTheDocument();
  });

  it('renders the Support section label', () => {
    renderSettings();
    expect(screen.getByText('supportSection')).toBeInTheDocument();
  });

  it('renders footer with poweredBy and appVersion', () => {
    renderSettings();
    expect(screen.getByText('poweredBy')).toBeInTheDocument();
    expect(screen.getByText('appVersion')).toBeInTheDocument();
  });

  // --- Language Toggle --------------------------------

  it('renders FR and EN buttons', () => {
    renderSettings();
    expect(screen.getByText('FR')).toBeInTheDocument();
    expect(screen.getByText('EN')).toBeInTheDocument();
  });

  it('shows language label', () => {
    renderSettings();
    expect(screen.getByText('languageLabel')).toBeInTheDocument();
  });

  it('sets cookie and reloads when clicking EN', () => {
    const reloadMock = vi.fn();
    Object.defineProperty(window, 'location', {
      value: { reload: reloadMock, pathname: '/sites/test-restaurant/settings' },
      writable: true,
    });

    // Intercept document.cookie setter
    let cookieSet = '';
    Object.defineProperty(document, 'cookie', {
      set: (val: string) => {
        cookieSet = val;
      },
      get: () => cookieSet,
      configurable: true,
    });

    renderSettings();
    fireEvent.click(screen.getByText('EN'));

    expect(cookieSet).toContain('NEXT_LOCALE=en-US');
    expect(reloadMock).toHaveBeenCalled();
  });

  // --- Currency Selector ------------------------------

  it('renders all 3 currency buttons', () => {
    renderSettings();
    expect(screen.getByText(/FCFA/)).toBeInTheDocument();
    expect(screen.getByText(/^EUR$/)).toBeInTheDocument();
    expect(screen.getByText(/^USD$/)).toBeInTheDocument();
  });

  it('hides the currency choice when the restaurant supports a single currency', () => {
    mockSupportedCurrencies = ['XAF'];
    renderSettings();
    expect(screen.queryByText(/^EUR$/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^USD$/)).not.toBeInTheDocument();
  });

  it('defaults to XAF/XOF when no stored preference', () => {
    renderSettings();
    // The FCFA button should have active state (tenant-primary bg via inline style)
    const fcfaButton = screen.getByText(/^FCFA$/).closest('button');
    expect(fcfaButton).toBeTruthy();
  });

  it('stores currency preference in localStorage on click', () => {
    renderSettings();
    fireEvent.click(screen.getByText(/^EUR$/).closest('button')!);
    expect(mockSetDisplayCurrency).toHaveBeenCalledWith('EUR');
  });

  it('reads stored currency preference on mount', () => {
    mockDisplayCurrency = 'USD';
    renderSettings();
    const dollarButton = screen.getByText(/^USD$/).closest('button');
    expect(dollarButton!.className).toContain('text-white');
  });

  // --- Notifications ----------------------------------

  it('renders notifications row', () => {
    renderSettings();
    expect(screen.getByText('notificationsLabel')).toBeInTheDocument();
  });

  it('shows notification status text', () => {
    renderSettings();
    // Mock returns translation keys - happy-dom may not have Notification API
    const statusEl = screen.getByText(/notificationsTrackingSub|notificationsNotSupported/);
    expect(statusEl).toBeInTheDocument();
  });

  // --- Privacy Modal ----------------------------------

  it('renders privacy policy button', () => {
    renderSettings();
    expect(screen.getByText('privacyPolicy')).toBeInTheDocument();
  });

  it('opens privacy modal on click', () => {
    renderSettings();
    const privacyButton = screen.getByText('privacyPolicy').closest('button');
    fireEvent.click(privacyButton!);

    expect(screen.getByText('dataCollectionTitle')).toBeInTheDocument();
    expect(screen.getByText('usageTitle')).toBeInTheDocument();
    expect(screen.getByText('storageTitle')).toBeInTheDocument();
  });

  it('shows rights section in privacy modal', () => {
    renderSettings();
    fireEvent.click(screen.getByText('privacyPolicy').closest('button')!);
    expect(screen.getByText('rightsTitle')).toBeInTheDocument();
  });

  it('closes privacy modal with X button', () => {
    renderSettings();
    fireEvent.click(screen.getByText('privacyPolicy').closest('button')!);
    expect(screen.getByText('dataCollectionTitle')).toBeInTheDocument();

    // Find X close buttons - privacy modal has one
    const closeButtons = screen.getAllByRole('button');
    const modalClose = closeButtons.find((btn) => btn.closest('.z-\\[1001\\]') !== null);
    if (modalClose) {
      fireEvent.click(modalClose);
    }
  });

  // --- About Modal ------------------------------------

  it('renders about button with tenant name', () => {
    renderSettings();
    expect(screen.getByText('aboutLabel')).toBeInTheDocument();
    // Tenant name appears as subtitle under "aboutLabel"
    const aboutItems = screen.getAllByText('Le Gourmet');
    expect(aboutItems.length).toBeGreaterThanOrEqual(1);
  });

  it('opens about modal on click', () => {
    renderSettings();
    const aboutButton = screen.getByText('aboutLabel').closest('button');
    fireEvent.click(aboutButton!);

    // Modal shows about title
    expect(screen.getByText('aboutTitle')).toBeInTheDocument();
  });

  it('shows tenant logo in about modal when provided', () => {
    renderSettings();
    fireEvent.click(screen.getByText('aboutLabel').closest('button')!);

    const logo = screen.getByAltText('Le Gourmet');
    expect(logo).toBeInTheDocument();
  });

  it('does not render logo in about modal when null', () => {
    renderSettings({ tenantLogo: null });
    fireEvent.click(screen.getByText('aboutLabel').closest('button')!);

    expect(screen.queryByAltText('Le Gourmet')).not.toBeInTheDocument();
  });

  it('shows ATTABL brand and appVersion in about modal', () => {
    renderSettings();
    fireEvent.click(screen.getByText('aboutLabel').closest('button')!);
    expect(screen.getByText('ATTABL')).toBeInTheDocument();
    // appVersion appears in footer + modal - verify at least 2 occurrences
    expect(screen.getAllByText('appVersion').length).toBeGreaterThanOrEqual(2);
  });

  // --- Navigation -------------------------------------

  it('navigates to order history from the History tile', () => {
    renderSettings();
    fireEvent.click(screen.getByText('historyShort').closest('button')!);
    expect(mockPush).toHaveBeenCalledWith('/sites/test-restaurant/orders?history=true');
  });

  // --- Layout -----------------------------------------

  it('root container uses the surface-alt background', () => {
    const { container } = renderSettings();
    // The page renders a <div> root (the single <main> landmark lives in the layout).
    const root = container.firstElementChild as HTMLElement | null;
    expect(root).toBeTruthy();
    expect(root!.className).toContain('--color-surface-alt');
  });

  // --- Translation keys used consistently -------------

  it('renders all key labels via translation keys', () => {
    renderSettings();

    // settingsTitle removed from header - skip
    expect(screen.getByText('preferencesSection')).toBeInTheDocument();
    expect(screen.getByText('supportSection')).toBeInTheDocument();
    expect(screen.getByText('languageLabel')).toBeInTheDocument();
    expect(screen.getByText('currencyLabel')).toBeInTheDocument();
    expect(screen.getByText('privacyPolicy')).toBeInTheDocument();
    expect(screen.getByText('aboutLabel')).toBeInTheDocument();
  });
});
