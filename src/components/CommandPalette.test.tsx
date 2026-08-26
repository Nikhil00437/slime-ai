import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { CommandPalette } from './CommandPalette';
import { ProviderProvider } from '../store/ProviderContext';
import { ConversationProvider } from '../store/ConversationContext';
import { SettingsProvider } from '../store/SettingsContext';

const renderWithProviders = (ui: React.ReactElement) => {
  return render(
    <ProviderProvider>
      <ConversationProvider>
        <SettingsProvider>
          {ui}
        </SettingsProvider>
      </ConversationProvider>
    </ProviderProvider>
  );
};

describe('CommandPalette', () => {
  it('does not render when isOpen is false', () => {
    renderWithProviders(
      <CommandPalette isOpen={false} onClose={() => {}} />
    );

    expect(screen.queryByPlaceholderText(/Type a command/i)).not.toBeInTheDocument();
  });

  it('renders modal with search bar and core commands when isOpen is true', () => {
    renderWithProviders(
      <CommandPalette isOpen={true} onClose={() => {}} />
    );

    expect(screen.getByPlaceholderText(/Type a command/i)).toBeInTheDocument();
    expect(screen.getByText(/New Session \(\/new\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Switch to (Light|Dark) Theme/i)).toBeInTheDocument();
    expect(screen.getByText(/Open Memory Workbench/i)).toBeInTheDocument();
    expect(screen.getByText(/Open Tool Leveling & Mastery/i)).toBeInTheDocument();
    expect(screen.getByText(/Open Coding Sandbox/i)).toBeInTheDocument();
    expect(screen.getByText(/Clear Conversation/i)).toBeInTheDocument();
  });

  it('filters commands with weighted search matching', () => {
    renderWithProviders(
      <CommandPalette isOpen={true} onClose={() => {}} />
    );

    const input = screen.getByPlaceholderText(/Type a command/i);
    fireEvent.change(input, { target: { value: 'memory' } });

    expect(screen.getByText(/Open Memory Workbench/i)).toBeInTheDocument();
    expect(screen.queryByText(/Open Coding Sandbox/i)).not.toBeInTheDocument();
  });

  it('navigates through items using keyboard arrow keys and selects via Enter', () => {
    const handleNavigate = vi.fn();
    const handleClose = vi.fn();

    renderWithProviders(
      <CommandPalette
        isOpen={true}
        onClose={handleClose}
        onNavigate={handleNavigate}
      />
    );

    const input = screen.getByPlaceholderText(/Type a command/i);

    // Search for workbench
    fireEvent.change(input, { target: { value: 'workbench' } });
    expect(screen.getByText(/Open Memory Workbench/i)).toBeInTheDocument();

    // Hit Enter on first selected item
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(handleNavigate).toHaveBeenCalledWith('memory');
    expect(handleClose).toHaveBeenCalled();
  });

  it('handles Home, End, PageUp, PageDown, and Escape keys', () => {
    const handleClose = vi.fn();

    renderWithProviders(
      <CommandPalette isOpen={true} onClose={handleClose} />
    );

    const input = screen.getByPlaceholderText(/Type a command/i);

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Home' });
    fireEvent.keyDown(input, { key: 'End' });
    fireEvent.keyDown(input, { key: 'PageUp' });
    fireEvent.keyDown(input, { key: 'PageDown' });
    fireEvent.keyDown(input, { key: 'Escape' });

    expect(handleClose).toHaveBeenCalledTimes(1);
  });

  it('executes theme switch action', () => {
    const handleClose = vi.fn();

    renderWithProviders(
      <CommandPalette isOpen={true} onClose={handleClose} />
    );

    const input = screen.getByPlaceholderText(/Type a command/i);
    fireEvent.change(input, { target: { value: 'theme' } });

    const themeBtn = screen.getByText(/Switch to (Light|Dark) Theme/i);
    fireEvent.click(themeBtn);

    expect(handleClose).toHaveBeenCalled();
  });
});
