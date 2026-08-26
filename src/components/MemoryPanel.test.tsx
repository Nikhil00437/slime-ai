import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { MemoryPanel } from './MemoryPanel';
import { MemoryProvider } from '../store/MemoryContext';

describe('MemoryPanel', () => {
  it('renders header, tabs, and perpetual memory tab initially', () => {
    render(
      <MemoryProvider>
        <MemoryPanel onClose={() => {}} />
      </MemoryProvider>
    );

    expect(screen.getByText(/Memory Workbench/i)).toBeInTheDocument();
    expect(screen.getByText('Perpetual')).toBeInTheDocument();
    expect(screen.getByText('Working')).toBeInTheDocument();
    expect(screen.getByText('Safeguards')).toBeInTheDocument();
  });

  it('switches to Working Memory and Safeguards tabs on click', () => {
    render(
      <MemoryProvider>
        <MemoryPanel onClose={() => {}} />
      </MemoryProvider>
    );

    fireEvent.click(screen.getByText('Working'));
    expect(screen.getByText(/Active Session Token Window/i)).toBeInTheDocument();

    fireEvent.click(screen.getByText('Safeguards'));
    expect(screen.getByText(/Memory Audit & Pruning Safeguard/i)).toBeInTheDocument();
    expect(screen.getByText(/Run Audit Safeguard Now/i)).toBeInTheDocument();
    expect(screen.getByText(/FNV-1a Hash:/i)).toBeInTheDocument();
  });

  it('calls onClose when close button is clicked', () => {
    const handleClose = vi.fn();
    render(
      <MemoryProvider>
        <MemoryPanel onClose={handleClose} />
      </MemoryProvider>
    );

    const closeBtn = screen.getByTitle('Close workbench');
    fireEvent.click(closeBtn);
    expect(handleClose).toHaveBeenCalledTimes(1);
  });

  it('renders in full-width workbench mode when isWorkbench=true', () => {
    render(
      <MemoryProvider>
        <MemoryPanel isWorkbench={true} variant="workbench" />
      </MemoryProvider>
    );

    expect(screen.getByText(/Memory Workbench/i)).toBeInTheDocument();
    expect(screen.getByText(/Total Facts/i)).toBeInTheDocument();
    expect(screen.getByText(/Pinned Facts/i)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Search perpetual memories/i)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Store a durable user fact/i)).toBeInTheDocument();
  });
});

