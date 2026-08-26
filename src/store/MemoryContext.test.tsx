import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { MemoryProvider, useMemory } from './MemoryContext';
import { MemoryEntry } from '../types';

// Mock IndexedDB persistence
let memoryStoreMock: MemoryEntry[] = [];
vi.mock('../api/memory', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/memory')>();
  return {
    ...actual,
    loadMemory: vi.fn(async (category?: string) => {
      if (category && category !== 'all') {
        return memoryStoreMock.filter((m) => m.category === category);
      }
      return [...memoryStoreMock];
    }),
    saveMemoryEntry: vi.fn(async (entry: MemoryEntry) => {
      const idx = memoryStoreMock.findIndex((m) => m.id === entry.id);
      if (idx >= 0) {
        memoryStoreMock[idx] = entry;
      } else {
        memoryStoreMock.unshift(entry);
      }
    }),
    deleteMemoryEntry: vi.fn(async (id: string) => {
      memoryStoreMock = memoryStoreMock.filter((m) => m.id !== id);
    }),
    searchMemory: vi.fn(async (query: string) => {
      return memoryStoreMock.filter((m) => m.content.toLowerCase().includes(query.toLowerCase()));
    }),
  };
});

function TestMemoryComponent() {
  const {
    durableMemories,
    workingMemory,
    addMemory,
    updateMemory,
    deleteMemory,
    clearMemories,
    setSearchQuery,
    searchResults,
    triggerMemoryExtraction,
    triggerMemoryAudit,
    runAuditSafeguard,
    addWorkingMemoryItem,
    markWorkingMemoryImportant,
    removeWorkingMemoryItem,
    clearWorkingMemoryState,
  } = useMemory();

  return (
    <div>
      <span data-testid="durable-count">{durableMemories.length}</span>
      <span data-testid="working-count">{workingMemory.items.length}</span>
      <span data-testid="search-count">{searchResults.length}</span>

      <button
        onClick={() => addMemory('User prefers dark mode', 'periodically')}
      >
        Add Memory
      </button>
      <button
        onClick={() => addMemory('User name is Alice', 'perpetually')}
      >
        Add Perpetual
      </button>
      <button
        onClick={() => {
          if (durableMemories[0]) {
            updateMemory(durableMemories[0].id, { content: 'User prefers cyberpunk theme' });
          }
        }}
      >
        Update Memory
      </button>
      <button
        onClick={() => {
          if (durableMemories[0]) {
            deleteMemory(durableMemories[0].id);
          }
        }}
      >
        Delete Memory
      </button>
      <button onClick={() => clearMemories()}>Clear Memories</button>

      <button onClick={() => setSearchQuery('Alice')}>Search Alice</button>
      <button
        onClick={() =>
          triggerMemoryExtraction(
            [
              { role: 'user', content: 'I prefer TypeScript and dark mode' },
              { role: 'assistant', content: 'Noted!' },
            ],
            async () => JSON.stringify([{ text: 'User prefers TypeScript', category: 'preference' }])
          )
        }
      >
        Extract Memory
      </button>
      <button onClick={() => triggerMemoryAudit(async () => '[]', true)}>
        Audit Memory
      </button>
      <button onClick={() => runAuditSafeguard(async () => '[]')}>
        Safeguard Audit
      </button>

      {/* Working memory buttons */}
      <button onClick={() => addWorkingMemoryItem('Working task 1')}>
        Add Working Item
      </button>
      <button
        onClick={() => {
          if (workingMemory.items[0]) {
            markWorkingMemoryImportant(workingMemory.items[0].id);
          }
        }}
      >
        Mark Important
      </button>
      <button
        onClick={() => {
          if (workingMemory.items[0]) {
            removeWorkingMemoryItem(workingMemory.items[0].id);
          }
        }}
      >
        Remove Working Item
      </button>
      <button onClick={() => clearWorkingMemoryState()}>
        Clear Working Memory
      </button>
    </div>
  );
}

describe('MemoryContext', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    memoryStoreMock = [];
  });

  it('initializes with empty memories and working memory', async () => {
    render(
      <MemoryProvider>
        <TestMemoryComponent />
      </MemoryProvider>
    );

    expect(screen.getByTestId('durable-count').textContent).toBe('0');
    expect(screen.getByTestId('working-count').textContent).toBe('0');
  });

  it('performs CRUD on durable memories', async () => {
    const user = userEvent.setup();
    render(
      <MemoryProvider>
        <TestMemoryComponent />
      </MemoryProvider>
    );

    await user.click(screen.getByRole('button', { name: 'Add Memory' }));
    expect(screen.getByTestId('durable-count').textContent).toBe('1');

    await user.click(screen.getByRole('button', { name: 'Add Perpetual' }));
    expect(screen.getByTestId('durable-count').textContent).toBe('2');

    await user.click(screen.getByRole('button', { name: 'Update Memory' }));
    expect(screen.getByTestId('durable-count').textContent).toBe('2');

    await user.click(screen.getByRole('button', { name: 'Delete Memory' }));
    expect(screen.getByTestId('durable-count').textContent).toBe('1');

    await user.click(screen.getByRole('button', { name: 'Clear Memories' }));
    expect(screen.getByTestId('durable-count').textContent).toBe('0');
  });

  it('updates working memory reactively without polling', async () => {
    const user = userEvent.setup();
    render(
      <MemoryProvider>
        <TestMemoryComponent />
      </MemoryProvider>
    );

    await user.click(screen.getByRole('button', { name: 'Add Working Item' }));
    expect(screen.getByTestId('working-count').textContent).toBe('1');

    await user.click(screen.getByRole('button', { name: 'Mark Important' }));
    expect(screen.getByTestId('working-count').textContent).toBe('1');

    await user.click(screen.getByRole('button', { name: 'Remove Working Item' }));
    expect(screen.getByTestId('working-count').textContent).toBe('0');
  });

  it('triggers automated memory extraction', async () => {
    const user = userEvent.setup();
    render(
      <MemoryProvider>
        <TestMemoryComponent />
      </MemoryProvider>
    );

    await user.click(screen.getByRole('button', { name: 'Extract Memory' }));
    await waitFor(() => {
      expect(Number(screen.getByTestId('durable-count').textContent)).toBeGreaterThanOrEqual(1);
    });
  });

  it('triggers audit safeguard', async () => {
    const user = userEvent.setup();
    render(
      <MemoryProvider>
        <TestMemoryComponent />
      </MemoryProvider>
    );

    await user.click(screen.getByRole('button', { name: 'Safeguard Audit' }));
    expect(screen.getByTestId('durable-count').textContent).toBe('0');
  });

  it('throws when useMemory is used outside MemoryProvider', () => {
    expect(() => {
      render(<TestMemoryComponent />);
    }).toThrow('useMemory must be used within a MemoryProvider');
  });
});
