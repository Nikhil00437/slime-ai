import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import type { MemorySettings } from '../api/memory';
import type { Conversation } from '../types';
import { useMemoryProcessor } from './useMemoryProcessor';

const mocks = vi.hoisted(() => {
  const settings = {
    enabled: true,
    intervalMinutes: 60,
    modelId: 'test-model',
    provider: 'openai' as const,
    baseUrl: '',
    apiKey: '',
  } as unknown as MemorySettings;

  return {
    start: vi.fn(),
    stop: vi.fn(),
    settings,
  };
});

vi.mock('../api/memory', () => ({
  startMemoryProcessor: mocks.start,
  stopMemoryProcessor: mocks.stop,
  loadMemorySettings: () => mocks.settings,
}));

function makeConversation(id: string): Conversation {
  return {
    id,
    title: id,
    messages: [],
    createdAt: 0,
    updatedAt: 0,
    modelId: 'test-model',
    provider: 'openai',
  };
}

function Probe({
  getConversations,
  settings,
}: {
  getConversations: () => Conversation[];
  settings?: MemorySettings;
}) {
  useMemoryProcessor(getConversations, settings);
  return null;
}

describe('useMemoryProcessor', () => {
  beforeEach(() => {
    mocks.start.mockClear();
    mocks.stop.mockClear();
  });

  it('starts once on mount, stops on unmount, and uses the latest conversations getter', () => {
    const first = [makeConversation('c1')];
    const second = [makeConversation('c2')];

    const { rerender, unmount } = render(<Probe getConversations={() => first} />);

    expect(mocks.start).toHaveBeenCalledTimes(1);
    const [getter, settings] = mocks.start.mock.calls[0];
    expect(settings).toBe(mocks.settings);
    expect(getter()).toBe(first);

    rerender(<Probe getConversations={() => second} />);
    expect(mocks.start).toHaveBeenCalledTimes(1);
    expect(getter()).toBe(second);

    unmount();
    expect(mocks.stop).toHaveBeenCalledTimes(1);
  });

  it('restarts the processor when the settings change', () => {
    const settingsA = { ...mocks.settings, intervalMinutes: 5 };
    const settingsB = { ...mocks.settings, intervalMinutes: 10 };

    const { rerender } = render(<Probe getConversations={() => []} settings={settingsA} />);
    expect(mocks.start).toHaveBeenCalledTimes(1);
    expect(mocks.start.mock.calls[0][1]).toBe(settingsA);

    rerender(<Probe getConversations={() => []} settings={settingsB} />);
    expect(mocks.start).toHaveBeenCalledTimes(2);
    expect(mocks.start.mock.calls[1][1]).toBe(settingsB);
    expect(mocks.stop).toHaveBeenCalledTimes(1);
  });
});