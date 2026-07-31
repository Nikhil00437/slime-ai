/**
 * Tests for ToolLevelCard — Phase 4: Tool Leveling UI
 *
 * Asserts that the card surfaces the tool's rank, level, success
 * rate, and progress, and that the thumbs-up/thumbs-down handlers
 * are delegated upward so the parent (which owns the focused
 * `useTools()` state) can apply mastery updates.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ToolLevelCard } from './ToolLevelCard';
import { ToolLevel } from '../types';

const baseLevel: ToolLevel = {
  toolId: 'web_search',
  rank: 'basic',
  level: 1,
  totalCalls: 0,
  successfulCalls: 0,
  failedCalls: 0,
  thumbsUp: 0,
  thumbsDown: 0,
  masteryPoints: 0,
};

describe('ToolLevelCard', () => {
  it('renders the tool name and current level', () => {
    render(
      <ToolLevelCard
        toolId="web_search"
        toolName="Web Search"
        level={baseLevel}
      />,
    );
    expect(screen.getByText('Web Search')).toBeInTheDocument();
    expect(screen.getByText(/Level 1/i)).toBeInTheDocument();
  });

  it('renders success rate based on successfulCalls / totalCalls', () => {
    const level: ToolLevel = {
      ...baseLevel,
      totalCalls: 4,
      successfulCalls: 3,
    };
    render(<ToolLevelCard toolId="t" toolName="T" level={level} />);
    // 3 / 4 = 75%
    expect(screen.getByText('75%')).toBeInTheDocument();
    expect(screen.getByText('success')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
  });

  it('invokes onThumbsUp and onThumbsDown when the buttons are clicked', () => {
    const onUp = vi.fn();
    const onDown = vi.fn();
    const level: ToolLevel = { ...baseLevel, thumbsUp: 2, thumbsDown: 1 };
    render(
      <ToolLevelCard
        toolId="t"
        toolName="T"
        level={level}
        onThumbsUp={onUp}
        onThumbsDown={onDown}
      />,
    );
    fireEvent.click(screen.getByText('2'));
    fireEvent.click(screen.getByText('1'));
    expect(onUp).toHaveBeenCalledTimes(1);
    expect(onDown).toHaveBeenCalledTimes(1);
  });

  it('renders a compact card with just the name and level when compact=true', () => {
    render(
      <ToolLevelCard
        toolId="t"
        toolName="Compact Tool"
        level={baseLevel}
        compact
      />,
    );
    expect(screen.getByText('Compact Tool')).toBeInTheDocument();
    expect(screen.getByText('Lv.1')).toBeInTheDocument();
    // In compact mode the success rate is hidden.
    expect(screen.queryByText('success')).toBeNull();
  });
});
