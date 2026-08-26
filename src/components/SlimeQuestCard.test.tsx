import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { SlimeQuestCard } from './SlimeQuestCard';
import {
  resetSlimeProgressForTests,
  recordSlimeEvent,
  SLIME_XP_STORAGE_KEY,
  SLIME_SKIN_STORAGE_KEY,
} from '../utils/slimeProgress';

describe('SlimeQuestCard component', () => {
  beforeEach(() => {
    resetSlimeProgressForTests();
  });

  it('starts a fresh install at Lv.1 with 0 XP (regression: used to hardcode Lv.3)', () => {
    render(<SlimeQuestCard compact />);
    expect(screen.getByText('Lv.1')).toBeInTheDocument();
    expect(screen.getByText(/0 \/ 150 XP/i)).toBeInTheDocument();
    expect(screen.getByText(/Bio-Blob Hatchling/i)).toBeInTheDocument();
  });

  it('renders compact mode with evolution rank and progress bar', () => {
    render(<SlimeQuestCard compact />);
    expect(screen.getByText(/Cyber-Slime Adept|Bio-Blob|Gelatinous/i)).toBeInTheDocument();
    expect(screen.getByText(/XP/i)).toBeInTheDocument();
  });

  it('renders full mode with event-driven quests and no fake pre-completion', () => {
    render(<SlimeQuestCard />);
    expect(screen.getByText(/Bio-Quests/i)).toBeInTheDocument();
    expect(screen.getByText(/Initialize Neural Link/i)).toBeInTheDocument();
    // Fresh install: nothing completed, so no claim buttons and 0/1 progress.
    expect(screen.queryAllByRole('button', { name: /\+.*XP/i })).toHaveLength(0);
    expect(screen.getAllByText('0/1').length).toBeGreaterThan(0);
  });

  it('unlocks claim buttons when real events complete a quest', () => {
    render(<SlimeQuestCard />);
    expect(screen.queryByRole('button', { name: /\+100 XP/i })).not.toBeInTheDocument();

    act(() => {
      recordSlimeEvent('memory_saved');
      recordSlimeEvent('memory_saved');
      recordSlimeEvent('memory_saved');
    });

    const claim = screen.getByRole('button', { name: /\+100 XP/i });
    fireEvent.click(claim);

    // After claiming, the quest transitions to Claimed and XP persists.
    expect(screen.getAllByText(/Claimed/i).length).toBeGreaterThan(0);
    expect(localStorage.getItem(SLIME_XP_STORAGE_KEY)).toBe('100');
  });

  it('persists claimed XP so progress survives reloads', () => {
    recordSlimeEvent('memory_saved');
    recordSlimeEvent('memory_saved');
    recordSlimeEvent('memory_saved');
    const { unmount } = render(<SlimeQuestCard />);
    fireEvent.click(screen.getByRole('button', { name: /\+100 XP/i }));
    unmount();

    // Remount reads persisted XP instead of resetting to a hardcoded value.
    render(<SlimeQuestCard compact />);
    expect(localStorage.getItem(SLIME_XP_STORAGE_KEY)).toBe('100');
    expect(screen.getByText(/100 \/ 150 XP/i)).toBeInTheDocument();
  });

  it('locks evolution skins above the current rank and selects unlocked ones', () => {
    render(<SlimeQuestCard />);

    // Lv.1: cyan (Lv.2) is locked, emerald (Lv.1) selectable.
    const cyanChip = screen.getByTitle(/Cyber-Cyan — unlocks at Lv.2/i);
    expect((cyanChip as HTMLButtonElement).disabled).toBe(true);

    const emeraldChip = screen.getByTitle('Bio-Emerald');
    fireEvent.click(emeraldChip);
    expect(localStorage.getItem(SLIME_SKIN_STORAGE_KEY)).toBe('emerald');
  });
});
