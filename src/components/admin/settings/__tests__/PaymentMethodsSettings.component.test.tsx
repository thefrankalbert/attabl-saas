// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { PaymentMethodsSettings } from '../PaymentMethodsSettings';

const toastError = vi.fn();
vi.mock('sonner', () => ({ toast: { error: (m: string) => toastError(m), success: vi.fn() } }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
const save = vi.fn(async (_methods: string[]) => ({ success: true }));
vi.mock('@/app/actions/payment-methods', () => ({
  actionUpdatePaymentMethods: (methods: string[]) => save(methods),
}));

describe('PaymentMethodsSettings', () => {
  beforeEach(() => toastError.mockReset());

  it('does not submit the surrounding settings form when saved', () => {
    const onSubmit = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <PaymentMethodsSettings initialMethods={['cash', 'card']} />
      </form>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'savePaymentMethods' }));

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('explains why the last payment method cannot be turned off', () => {
    render(<PaymentMethodsSettings initialMethods={['cash']} />);

    const cash = screen.getByRole('switch', { name: 'paymentMethod.cash.label' });
    fireEvent.click(cash);

    expect(toastError).toHaveBeenCalledWith('paymentMethodsAtLeastOne');
    expect(cash).toHaveAttribute('data-state', 'checked');
  });

  it('lists only the methods of the country and keeps the others as stored', () => {
    save.mockClear();
    render(
      <PaymentMethodsSettings
        initialMethods={['cash', 'wave', 'free_money']}
        country="Burkina Faso"
      />,
    );
    const names = screen.getAllByRole('switch').map((el) => el.getAttribute('aria-label'));
    expect(names).toEqual(
      ['cash', 'card', 'wave', 'orange_money', 'moov_money'].map((m) => `paymentMethod.${m}.label`),
    );

    fireEvent.click(screen.getByRole('switch', { name: 'paymentMethod.wave.label' }));
    fireEvent.click(screen.getByRole('button', { name: 'savePaymentMethods' }));
    expect(save).toHaveBeenCalledWith(['cash', 'free_money']);
  });

  it('counts only listed methods for the "at least one" rule', () => {
    render(<PaymentMethodsSettings initialMethods={['cash', 'free_money']} country="Tchad" />);
    fireEvent.click(screen.getByRole('switch', { name: 'paymentMethod.cash.label' }));
    expect(toastError).toHaveBeenCalledWith('paymentMethodsAtLeastOne');
  });
});
