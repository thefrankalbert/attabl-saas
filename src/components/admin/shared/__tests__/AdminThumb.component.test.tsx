// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { AdminThumb } from '../AdminThumb';

afterEach(cleanup);

const props = { alt: 'Burger', size: 48, className: 'size-12' };

describe('AdminThumb', () => {
  it('affiche la photo quand une adresse est fournie', () => {
    render(<AdminThumb {...props} src="https://exemple.test/burger.jpg" />);
    expect(screen.getByAltText('Burger')).toBeInTheDocument();
  });

  it('sans adresse, montre le carre neutre et aucune image', () => {
    const { container } = render(<AdminThumb {...props} src={null} />);
    expect(screen.queryByAltText('Burger')).not.toBeInTheDocument();
    expect(container.querySelector('svg')).toBeInTheDocument();
  });

  it('quand la photo echoue, remplace l image par le carre neutre', () => {
    const { container } = render(<AdminThumb {...props} src="https://exemple.test/absent.jpg" />);
    fireEvent.error(screen.getByAltText('Burger'));
    expect(screen.queryByAltText('Burger')).not.toBeInTheDocument();
    expect(container.querySelector('svg')).toBeInTheDocument();
  });

  it('une nouvelle adresse apres un echec reaffiche la photo', () => {
    const { rerender } = render(<AdminThumb {...props} src="https://exemple.test/absent.jpg" />);
    fireEvent.error(screen.getByAltText('Burger'));
    rerender(<AdminThumb {...props} src="https://exemple.test/autre.jpg" />);
    expect(screen.getByAltText('Burger')).toBeInTheDocument();
  });
});
