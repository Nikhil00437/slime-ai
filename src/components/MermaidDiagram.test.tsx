import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import mermaid from 'mermaid';

// Capture the module-level mermaid.initialize() config without loading the
// real renderer (which needs a browser DOM and would try to fetch workers).
const { initialize } = vi.hoisted(() => ({ initialize: vi.fn() }));

vi.mock('mermaid', () => ({
  default: { initialize, render: vi.fn() },
}));

// Side-effect import: the component calls mermaid.initialize() at module scope.
import { MermaidDiagram } from '../components/MermaidDiagram';

const renderMock = (mermaid as unknown as { render: ReturnType<typeof vi.fn> }).render;

afterEach(() => {
  vi.useRealTimers();
  renderMock.mockReset();
});

describe('MermaidDiagram security config', () => {
  it('keeps sanitization enabled and avoids HTML labels', () => {
    expect(initialize).toHaveBeenCalledWith(
      expect.objectContaining({
        securityLevel: 'strict',
        flowchart: expect.objectContaining({ htmlLabels: false }),
      }),
    );
  });

  it('uses a unique render id per mermaid.render call', () => {
    renderMock.mockImplementation(() => new Promise(() => {}));

    const { rerender } = render(<MermaidDiagram code="graph TD; A-->B" />);
    rerender(<MermaidDiagram code="graph TD; C-->D" />);

    const ids = renderMock.mock.calls.map((c) => c[0] as string);
    expect(ids.length).toBeGreaterThanOrEqual(2);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('clears the copy-reset timer on unmount', async () => {
    vi.useFakeTimers();
    renderMock.mockResolvedValue({ svg: '<svg/>' });
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn(async () => {}) },
    });

    const { unmount } = render(<MermaidDiagram code="graph TD; A-->B" />);
    await act(async () => {
      fireEvent.click(screen.getByTitle('Copy code'));
    });
    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });
});