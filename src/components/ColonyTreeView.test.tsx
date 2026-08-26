import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ColonyTreeView } from './ColonyTreeView';
import type { Conversation } from '../types';

function conv(id: string, overrides: Partial<Conversation> = {}): Conversation {
  return {
    id,
    title: `Conv ${id}`,
    messages: [{ id: `${id}-m1`, role: 'user', content: 'hi', model: 'm', provider: 'openai', timestamp: 1 }],
    createdAt: 1000,
    updatedAt: 1000,
    modelId: 'm',
    provider: 'openai',
    ...overrides,
  };
}

describe('ColonyTreeView', () => {
  const parent = conv('a', { title: 'Root Colony' });
  const fork = conv('f1', { title: 'Fork Bud', parentId: 'a', branchDepth: 1 });

  it('renders lineage stats and conversation titles', () => {
    render(
      <ColonyTreeView conversations={[parent, fork]} onSelect={vi.fn()} onClose={vi.fn()} />,
    );
    expect(screen.getByText(/1 lineage/i)).toBeInTheDocument();
    expect(screen.getByText(/1 fork/i)).toBeInTheDocument();
    expect(screen.getByText('Root Colony')).toBeInTheDocument();
    expect(screen.getByText('Fork Bud')).toBeInTheDocument();
  });

  it('selects a conversation and closes on click', () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(
      <ColonyTreeView
        conversations={[parent, fork]}
        activeConversationId="a"
        onSelect={onSelect}
        onClose={onClose}
      />,
    );
    fireEvent.click(screen.getByText('Fork Bud'));
    expect(onSelect).toHaveBeenCalledWith('f1');

    fireEvent.click(screen.getByTitle('Close'));
    expect(onClose).toHaveBeenCalled();
  });

  it('shows an explanatory empty state when no forks exist', () => {
    render(<ColonyTreeView conversations={[parent]} onSelect={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText(/No forks yet/i)).toBeInTheDocument();
  });
});
