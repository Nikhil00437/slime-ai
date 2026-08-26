import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SlimeCompanion } from './SlimeCompanion';

describe('SlimeCompanion component', () => {
  it('renders with default accessibility label', () => {
    render(<SlimeCompanion />);
    const mascot = screen.getByLabelText(/Slime AI Companion Mascot/i);
    expect(mascot).toBeInTheDocument();
  });

  it('triggers squish and quote bubble on click', () => {
    render(<SlimeCompanion mood="idle" />);
    const mascot = screen.getByLabelText(/Slime AI Companion Mascot/i);
    fireEvent.click(mascot);
    const bubble = screen.getByTestId('slime-dialogue-bubble');
    expect(bubble).toBeInTheDocument();
  });

  it('renders speech bubble with custom bubble placement', () => {
    render(<SlimeCompanion mood="idle" bubblePlacement="bottom" />);
    const mascot = screen.getByLabelText(/Slime AI Companion Mascot/i);
    fireEvent.click(mascot);
    const bubble = screen.getByTestId('slime-dialogue-bubble');
    expect(bubble).toBeInTheDocument();
    expect(bubble.className).toContain('top-full');
  });

  it('renders status card when showStatusCard is true', () => {
    const onSkinChange = vi.fn();
    render(
      <SlimeCompanion
        showStatusCard
        activeSkin="emerald"
        onSkinChange={onSkinChange}
        xpLevel={4}
      />
    );
    expect(screen.getByText(/Lv.4/i)).toBeInTheDocument();
    expect(screen.getByTitle('Bio-Emerald')).toBeInTheDocument();
  });
});
