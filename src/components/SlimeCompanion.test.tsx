import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { SlimeCompanion } from './SlimeCompanion';

describe('SlimeCompanion component', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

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

  it('clears pending quote and squish timers on unmount', () => {
    vi.useFakeTimers();
    const { unmount } = render(<SlimeCompanion />);
    fireEvent.click(screen.getByLabelText(/Slime AI Companion Mascot/i));
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('re-clicking extends the squish instead of letting the first timer end it', () => {
    vi.useFakeTimers();
    render(<SlimeCompanion mood="idle" />);
    const mascot = screen.getByLabelText(/Slime AI Companion Mascot/i);

    fireEvent.click(mascot);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    fireEvent.click(mascot);
    act(() => {
      vi.advanceTimersByTime(200);
    });

    // 400ms after the first click but only 200ms after the second: the
    // squish from the second click must still be active. (The class lives
    // on the <svg>, whose className is an SVGAnimatedString — use the
    // attribute instead.)
    const hasSquishClass = () =>
      [...document.querySelectorAll('*')].some((el) =>
        (el.getAttribute('class') ?? '').includes('scale-y-75')
      );
    expect(screen.getByTestId('slime-dialogue-bubble')).toBeInTheDocument();
    expect(hasSquishClass()).toBe(true);

    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(hasSquishClass()).toBe(false);
  });

  it('clears the pending blink timer on unmount', () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { unmount } = render(<SlimeCompanion />);
    act(() => {
      vi.advanceTimersByTime(3600);
    });
    unmount();
    expect(vi.getTimerCount()).toBe(0);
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
