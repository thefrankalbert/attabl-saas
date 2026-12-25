// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, render } from '@testing-library/react';
import { toast } from 'sonner';
import { MEDIA_QUERIES } from '@/lib/layout/breakpoints';
import { AppToaster } from '../AppToaster';

let path = '/sites/demo/admin/pos';
vi.mock('next/navigation', () => ({ usePathname: () => path }));
vi.mock('next-themes', () => ({ useTheme: () => ({ theme: 'light' }) }));

describe('AppToaster', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const run = (pathname: string, phone: boolean) => {
    path = pathname;
    vi.useFakeTimers();
    // Seul le seuil de la caisse repond : celui de sonner (600px) ne doit rien decider.
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) =>
        ({
          matches: phone && query === MEDIA_QUERIES.mobile,
          addEventListener: () => {},
          removeEventListener: () => {},
        }) as unknown as MediaQueryList,
    );
    const dismiss = vi.spyOn(toast, 'dismiss');
    render(<AppToaster />);
    let ids: (number | string)[] = [];
    act(() => {
      ids = [toast.success('ok'), toast.error('non')];
      vi.advanceTimersByTime(100);
    });
    act(() => void vi.advanceTimersByTime(2000));
    return { dismiss, ok: ids[0], error: ids[1] };
  };

  it('caisse au telephone : la confirmation part a 2 s, l erreur reste', () => {
    const { dismiss, ok, error } = run('/sites/demo/admin/pos', true);
    expect(dismiss).toHaveBeenCalledWith(ok);
    expect(dismiss).not.toHaveBeenCalledWith(error);
  });

  it.each([
    ['ailleurs', '/sites/demo/admin/orders', true],
    ['sur grand ecran', '/sites/demo/admin/pos', false],
  ])('temoin negatif %s : duree inchangee', (_, pathname, phone) => {
    const { dismiss, ok } = run(pathname, phone);
    expect(dismiss).not.toHaveBeenCalledWith(ok);
  });
});
