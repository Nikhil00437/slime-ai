import { describe, it, expect, vi } from 'vitest';

// Capture the module-level mermaid.initialize() config without loading the
// real renderer (which needs a browser DOM and would try to fetch workers).
const { initialize } = vi.hoisted(() => ({ initialize: vi.fn() }));

vi.mock('mermaid', () => ({
  default: { initialize, render: vi.fn() },
}));

// Side-effect import: the component calls mermaid.initialize() at module scope.
import '../components/MermaidDiagram';

describe('MermaidDiagram security config', () => {
  it('keeps sanitization enabled and avoids HTML labels', () => {
    expect(initialize).toHaveBeenCalledWith(
      expect.objectContaining({
        securityLevel: 'strict',
        flowchart: expect.objectContaining({ htmlLabels: false }),
      }),
    );
  });
});