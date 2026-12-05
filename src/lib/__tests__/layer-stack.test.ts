import { describe, it, expect, vi } from 'vitest';
import { createLayerStack } from '../layer-stack';

function setup() {
  const push = vi.fn();
  const back = vi.fn();
  const stack = createLayerStack({ push, back });
  return { stack, push, back };
}

describe('createLayerStack', () => {
  it('ajoute une entree par couche ouverte, avec sa profondeur', () => {
    const { stack, push } = setup();
    stack.open('a', vi.fn());
    stack.open('b', vi.fn());
    expect(push.mock.calls).toEqual([[1], [2]]);
  });

  it('ne pousse rien pour une couche ouverte sans geste', () => {
    const { stack, push, back } = setup();
    stack.open('a', vi.fn(), false);
    stack.release('a');
    expect(push).not.toHaveBeenCalled();
    expect(back).not.toHaveBeenCalled();
    expect(stack.openCount()).toBe(0);
  });

  it('la fermeture par l interface retire son entree avec un back()', () => {
    const { stack, back } = setup();
    stack.open('a', vi.fn());
    stack.release('a');
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('un popstate ferme les couches plus profondes, la plus haute d abord', () => {
    const { stack } = setup();
    const order: string[] = [];
    stack.open('a', () => order.push('a'));
    stack.open('b', () => order.push('b'));
    stack.popstate(0);
    expect(order).toEqual(['b', 'a']);
    expect(stack.openCount()).toBe(0);
  });

  it('un popstate vers la profondeur 1 ne ferme que la couche du dessus', () => {
    const { stack } = setup();
    const a = vi.fn();
    const b = vi.fn();
    stack.open('a', a);
    stack.open('b', b);
    stack.popstate(1);
    expect(b).toHaveBeenCalledTimes(1);
    expect(a).not.toHaveBeenCalled();
  });

  it('un push demande pendant un back() en vol attend son popstate', () => {
    const { stack, push, back } = setup();
    stack.open('a', vi.fn());
    stack.release('a');
    expect(back).toHaveBeenCalledTimes(1);
    stack.open('b', vi.fn());
    expect(push).toHaveBeenCalledTimes(1); // seulement celui de 'a'
    stack.popstate(0);
    expect(push).toHaveBeenCalledTimes(2);
    expect(push).toHaveBeenLastCalledWith(1);
  });

  it('une couche fermee avant son push differe ne pousse et ne revient jamais', () => {
    const { stack, push, back } = setup();
    stack.open('a', vi.fn());
    stack.release('a');
    stack.open('b', vi.fn());
    stack.release('b');
    stack.popstate(0);
    expect(push).toHaveBeenCalledTimes(1);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('saute une entree fantome atteinte sans couche ouverte', () => {
    const { stack, back } = setup();
    stack.open('a', vi.fn());
    stack.abandon('a'); // la couche se demonte avec sa navigation
    stack.popstate(1); // le retour tombe sur l entree de la couche
    expect(back).toHaveBeenCalledTimes(1);
    stack.popstate(0);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('un popstate vers une profondeur inconnue (avance) saute l entree', () => {
    const { stack, back } = setup();
    stack.popstate(2);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('abandon ne fait jamais de back()', () => {
    const { stack, back } = setup();
    stack.open('a', vi.fn());
    stack.abandon('a');
    expect(back).not.toHaveBeenCalled();
  });

  it('une couche fermee sous une autre reste fantome puis est depassee', () => {
    const { stack, back } = setup();
    const b = vi.fn();
    stack.open('a', vi.fn());
    stack.open('b', b);
    stack.release('a'); // fermee par l interface sous 'b'
    expect(back).not.toHaveBeenCalled();
    stack.release('b'); // sommet: back
    expect(back).toHaveBeenCalledTimes(1);
    stack.popstate(1); // tombe sur le fantome de 'a'
    expect(back).toHaveBeenCalledTimes(2);
    stack.popstate(0);
    expect(back).toHaveBeenCalledTimes(2);
  });

  describe('closeAndNavigate', () => {
    it('remplace l entree du sommet, sans back()', () => {
      const { stack, back } = setup();
      stack.open('a', vi.fn());
      expect(stack.closeAndNavigate('a')).toBe('replace');
      expect(back).not.toHaveBeenCalled();
      expect(stack.openCount()).toBe(0);
      // la transition open -> false qui suit ne revient pas en arriere
      stack.release('a');
      expect(back).not.toHaveBeenCalled();
    });

    it('pousse quand la couche n a pas d entree', () => {
      const { stack, back } = setup();
      stack.open('a', vi.fn(), false);
      expect(stack.closeAndNavigate('a')).toBe('push');
      expect(back).not.toHaveBeenCalled();
    });

    it('pousse quand la couche n est pas au sommet', () => {
      const { stack } = setup();
      stack.open('a', vi.fn());
      stack.open('b', vi.fn());
      expect(stack.closeAndNavigate('a')).toBe('push');
    });

    it('pousse quand un back() est en vol', () => {
      const { stack } = setup();
      stack.open('a', vi.fn());
      stack.release('a');
      stack.open('b', vi.fn());
      expect(stack.closeAndNavigate('b')).toBe('push');
    });
  });
});
