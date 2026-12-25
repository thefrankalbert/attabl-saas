// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { ComponentProps } from 'react';
import KDSTicketItem from '../KDSTicketItem';

afterEach(cleanup);

describe('KDSTicketItem : options', () => {
  it.each([1, 2, 3])('%i plats : autant d options a preparer', (quantity) => {
    const item = {
      id: 'l1',
      name: 'Poulet',
      quantity,
      price: 2000,
      modifiers: [{ name: 'Alloco' }],
    } as ComponentProps<typeof KDSTicketItem>['item'];
    const { container } = render(
      <KDSTicketItem item={item} orderId="o1" expanded items={[item]} />,
    );
    expect(container.textContent).toBe(`${quantity}Poulet${quantity}Alloco`);
  });
});
