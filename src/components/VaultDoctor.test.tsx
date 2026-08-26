import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  analyzeVaultHealth,
  VaultDoctor,
} from './VaultDoctor';
import type { MemoryEntry } from '../types';

function entry(id: string, content: string, overrides: Partial<MemoryEntry> = {}): MemoryEntry {
  return {
    id,
    content,
    category: 'perpetually',
    createdAt: 1_000_000,
    lastAccessed: 1_000_000,
    ...overrides,
  };
}

const NOW = 10_000_000;

describe('analyzeVaultHealth', () => {
  it('reports healthy for an empty vault', () => {
    const health = analyzeVaultHealth([], { now: NOW });
    expect(health.status).toBe('healthy');
    expect(health.issues).toHaveLength(0);
  });

  it('reports healthy for a clean vault', () => {
    const health = analyzeVaultHealth([entry('a', 'User prefers TypeScript'), entry('b', 'Works on Slime-AI')], { now: NOW });
    expect(health.status).toBe('healthy');
  });

  it('flags exact duplicates as attention', () => {
    const health = analyzeVaultHealth(
      [
        entry('a', 'Likes pizza'),
        entry('b', 'likes PIZZA '),
        entry('c', 'Uses Ollama'),
        entry('d', 'Prefers local models'),
        entry('e', 'Builds with React'),
      ],
      { now: NOW },
    );
    expect(health.duplicateCount).toBe(1);
    expect(health.status).toBe('attention');
    expect(health.issues[0]).toMatch(/1 duplicate/);
  });

  it('flags junk-length entries', () => {
    const health = analyzeVaultHealth(
      [
        entry('a', 'ok memory'),
        entry('b', 'x'),
        entry('c', 'another fine memory'),
        entry('d', 'more context here'),
        entry('e', 'healthy entry'),
      ],
      { now: NOW },
    );
    expect(health.junkCount).toBe(1);
    expect(health.status).toBe('attention');
  });

  it('flags stale ephemeral notes after 7 days', () => {
    const stale = entry('e', 'temporary note', {
      category: 'ephemerally',
      createdAt: NOW - 8 * 24 * 60 * 60 * 1000,
    });
    const fresh = entry('f', 'recent note', {
      category: 'ephemerally',
      createdAt: NOW - 1000,
    });
    const health = analyzeVaultHealth([stale, fresh], { now: NOW });
    expect(health.staleCount).toBe(1);
    expect(health.status).toBe('attention');
  });

  it('reports corrupted when duplicates+junk exceed a quarter of the vault', () => {
    const health = analyzeVaultHealth(
      [entry('a', 'dup'), entry('b', 'dup'), entry('c', 'x'), entry('d', 'fine memory')],
      { now: NOW },
    );
    expect(health.status).toBe('corrupted');
  });

  it('flags crowding above the threshold', () => {
    const many = Array.from({ length: 151 }, (_, i) => entry(`m${i}`, `memory number ${i}`));
    const health = analyzeVaultHealth(many, { now: NOW, crowdedAbove: 150 });
    expect(health.issues.some((i) => i.includes('crowded'))).toBe(true);
    expect(health.status).toBe('attention');
  });
});

describe('VaultDoctor component', () => {
  it('renders the healthy state with entry count', () => {
    render(<VaultDoctor entries={[entry('a', 'A real memory')]} />);
    expect(screen.getByText(/Vault Stable/i)).toBeInTheDocument();
    expect(screen.getByText(/1 entry/i)).toBeInTheDocument();
  });

  it('expands to show issues when attention is needed', () => {
    render(
      <VaultDoctor
        entries={[
          entry('a', 'dup'),
          entry('b', 'dup'),
          entry('c', 'unique one'),
          entry('d', 'unique two'),
          entry('e', 'unique three'),
        ]}
      />,
    );
    expect(screen.getByText(/Vault Needs Attention/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByText(/1 duplicate entry/i)).toBeInTheDocument();
  });
});
