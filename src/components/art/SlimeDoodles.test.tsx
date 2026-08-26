import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { SlimeDoodle, type SlimeDoodleVariant } from './SlimeDoodles';

const VARIANTS: SlimeDoodleVariant[] = ['wave', 'glitch', 'sleep', 'party', 'think', 'vault'];

describe('SlimeDoodle', () => {
  it('renders every variant as an inline SVG', () => {
    for (const variant of VARIANTS) {
      const { container } = render(<SlimeDoodle variant={variant} />);
      expect(container.querySelector('svg')).not.toBeNull();
    }
  });

  it('renders the glitch variant with unique clip-path ids across instances', () => {
    // Multiple failed messages can render error doodles at once; duplicate
    // SVG ids would cross-link their clip paths.
    const { container } = render(
      <>
        <SlimeDoodle variant="glitch" />
        <SlimeDoodle variant="glitch" />
      </>,
    );
    const ids = Array.from(container.querySelectorAll('clipPath')).map((el) => el.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });

  it('exposes a title and img role when titled, aria-hidden otherwise', () => {
    const { getByRole, rerender, container } = render(<SlimeDoodle variant="wave" title="Greeting slime" />);
    expect(getByRole('img')).toBeInTheDocument();
    rerender(<SlimeDoodle variant="wave" />);
    expect(container.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });
});
