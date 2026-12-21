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
    render(<AdminThumb {...props} src={null} />);
    expect(screen.queryByAltText('Burger')).not.toBeInTheDocument();
  });

  it('quand la photo echoue, remplace l image par le carre neutre', () => {
    render(<AdminThumb {...props} src="https://exemple.test/absent.jpg" />);
    fireEvent.error(screen.getByAltText('Burger'));
    expect(screen.queryByAltText('Burger')).not.toBeInTheDocument();
  });
});
