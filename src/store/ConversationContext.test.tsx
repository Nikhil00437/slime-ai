import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConversationProvider, useConversations } from '../store/ConversationContext';
import { Conversation } from '../types';
import {
  deleteConversationFromVault,
  loadConversationsFromVault,
  saveConversationToVault,
  isVaultConnected,
} from '../api/vault';

vi.mock('../api/vault', () => ({
  loadConversationsFromVault: vi.fn(async () => []),
  saveConversationToVault: vi.fn(async () => true),
  deleteConversationFromVault: vi.fn(async () => true),
  isVaultConnected: vi.fn(() => true),
}));

function TestComponent() {
  const {
    conversations,
    createConversation,
    deleteConversation,
    clearAllConversations,
    clearConversationMessages,
    togglePinConversation,
    duplicateConversation,
    renameConversation,
    branchConversation,
    searchConversation,
    activeConversationId,
    activeConversation,
    exportConversationMarkdown,
    exportConversationsAsJson,
    importConversationsFromJson,
    toggleMemoryEnabled,
    copyMessageToClipboard,
  } = useConversations();

  return (
    <div>
      <span data-testid="count">{conversations.length}</span>
      <span data-testid="active">{activeConversationId || 'none'}</span>
      <span data-testid="activeTitle">{activeConversation?.title || 'none'}</span>
      {conversations.map(c => (
        <div key={c.id} data-testid={`conv-${c.id}`}>
          <span>{c.title}</span>
          <span data-testid={`pinned-${c.id}`}>{c.isPinned ? 'true' : 'false'}</span>
          <span data-testid={`memory-${c.id}`}>{c.memoryEnabled ? 'true' : 'false'}</span>
        </div>
      ))}
      <button onClick={() => createConversation()}>Create</button>
      <button onClick={() => createConversation('gpt-4', 'openai')}>Create with Model</button>
      <button onClick={() => deleteConversation(conversations[0]?.id || '')}>Delete First</button>
      <button onClick={() => clearAllConversations()}>Clear All</button>
      <button onClick={() => clearConversationMessages(conversations[0]?.id || '')}>Clear Messages</button>
      <button onClick={() => togglePinConversation(conversations[0]?.id || '')}>Toggle Pin</button>
      <button onClick={() => duplicateConversation(conversations[0]?.id || '')}>Duplicate</button>
      <button onClick={() => renameConversation(conversations[0]?.id || '', 'Renamed')}>Rename</button>
      <button onClick={() => branchConversation('msg-1')}>Branch</button>
      <button onClick={() => toggleMemoryEnabled(conversations[0]?.id || '')}>Toggle Memory</button>
      <button onClick={() => copyMessageToClipboard('hello clipboard')}>Copy</button>
      <button onClick={() => {
        const results = searchConversation('test');
        return results;
      }}>Search</button>
      <button onClick={() => {
        const id = conversations[0]?.id;
        if (!id) return;
        // Seed a message so the markdown has content
        const markdown = exportConversationMarkdown(id);
        const out = document.createElement('div');
        out.dataset.markdown = markdown ?? 'NULL';
        document.body.appendChild(out);
      }}>Export MD</button>
      <button onClick={() => {
        const json = exportConversationsAsJson();
        const out = document.createElement('div');
        out.dataset.json = JSON.stringify(json);
        document.body.appendChild(out);
      }}>Export JSON</button>
      <button onClick={() => {
        importConversationsFromJson([
          {
            id: 'imported-1',
            title: 'Imported Chat',
            messages: [],
            createdAt: 1,
            updatedAt: 1,
            modelId: '',
            provider: 'ollama',
            isPinned: false,
          },
        ]);
      }}>Import Conversations</button>
    </div>
  );
}

function TestComponentWithInitial() {
  const { conversations, activeConversationId } = useConversations();
  return (
    <div>
      <span data-testid="count">{conversations.length}</span>
      <span data-testid="active">{activeConversationId || 'none'}</span>
    </div>
  );
}

describe('ConversationContext', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('provides initial empty state', () => {
    render(
      <ConversationProvider>
        <TestComponent />
      </ConversationProvider>
    );
    expect(screen.getByTestId('count').textContent).toBe('0');
    expect(screen.getByTestId('active').textContent).toBe('none');
  });

  it('creates new conversation', async () => {
    const user = userEvent.setup();
    render(
      <ConversationProvider>
        <TestComponent />
      </ConversationProvider>
    );
    await user.click(screen.getByRole('button', { name: 'Create' }));
    expect(screen.getByTestId('count').textContent).toBe('1');
    expect(screen.getByTestId('active')).toBeTruthy();
  });

  it('creates conversation with model and provider', async () => {
    const user = userEvent.setup();
    render(
      <ConversationProvider>
        <TestComponent />
      </ConversationProvider>
    );
    await user.click(screen.getByRole('button', { name: /Create with Model/i }));
    expect(screen.getByTestId('count').textContent).toBe('1');
  });

  it('deletes a conversation', async () => {
    const user = userEvent.setup();
    render(
      <ConversationProvider>
        <TestComponent />
      </ConversationProvider>
    );
    await user.click(screen.getByRole('button', { name: 'Create' }));
    await user.click(screen.getByRole('button', { name: 'Create' }));
    expect(screen.getByTestId('count').textContent).toBe('2');

    await user.click(screen.getByRole('button', { name: 'Delete First' }));
    expect(screen.getByTestId('count').textContent).toBe('1');
    expect(vi.mocked(deleteConversationFromVault)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(deleteConversationFromVault)).toHaveBeenCalledWith(
      expect.objectContaining({ id: expect.any(String) }),
    );
  });

  it('clears all conversations', async () => {
    const user = userEvent.setup();
    render(
      <ConversationProvider>
        <TestComponent />
      </ConversationProvider>
    );
    await user.click(screen.getByRole('button', { name: 'Create' }));
    await user.click(screen.getByRole('button', { name: 'Create' }));
    expect(screen.getByTestId('count').textContent).toBe('2');

    await user.click(screen.getByRole('button', { name: 'Clear All' }));
    expect(screen.getByTestId('count').textContent).toBe('0');
    expect(screen.getByTestId('active').textContent).toBe('none');
    expect(vi.mocked(deleteConversationFromVault)).toHaveBeenCalledTimes(2);
  });

  it('toggles conversation pin', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <ConversationProvider>
        <TestComponent />
      </ConversationProvider>
    );
    await user.click(screen.getByRole('button', { name: 'Create' }));

    // Find the pinned span by querying the container directly
    const getPinnedEl = () => container.querySelector<HTMLSpanElement>('[data-testid^="pinned-"]');
    expect(getPinnedEl()?.textContent).toBe('false');

    await user.click(screen.getByRole('button', { name: 'Toggle Pin' }));
    expect(getPinnedEl()?.textContent).toBe('true');
  });

  it('renames a conversation', async () => {
    const user = userEvent.setup();
    render(
      <ConversationProvider>
        <TestComponent />
      </ConversationProvider>
    );
    await user.click(screen.getByRole('button', { name: 'Create' }));
    await user.click(screen.getByRole('button', { name: 'Rename' }));
    expect(screen.getByTestId('activeTitle').textContent).toBe('Renamed');
  });

  it('duplicates a conversation', async () => {
    const user = userEvent.setup();
    render(
      <ConversationProvider>
        <TestComponent />
      </ConversationProvider>
    );
    await user.click(screen.getByRole('button', { name: 'Create' }));
    await user.click(screen.getByRole('button', { name: 'Duplicate' }));
    expect(screen.getByTestId('count').textContent).toBe('2');
  });

  it('initializes with provided conversations', () => {
    const initialConvs: Conversation[] = [
      {
        id: 'existing-1',
        title: 'Existing Chat',
        messages: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
        modelId: 'gpt-4',
        provider: 'openai',
        isPinned: true,
      },
    ];

    render(
      <ConversationProvider initialConversations={initialConvs}>
        <TestComponentWithInitial />
      </ConversationProvider>
    );

    expect(screen.getByTestId('count').textContent).toBe('1');
  });

  it('throws when useConversations is used outside provider', () => {
    expect(() => {
      render(<TestComponent />);
    }).toThrow('useConversations must be used within ConversationProvider');
  });

  describe('exportConversationMarkdown', () => {
    it('returns null when the conversation id is unknown', () => {
      const Harness = () => {
        const { exportConversationMarkdown } = useConversations();
        const value = exportConversationMarkdown('does-not-exist');
        return <span data-testid="md">{value ?? 'NULL'}</span>;
      };
      render(
        <ConversationProvider>
          <Harness />
        </ConversationProvider>
      );
      expect(screen.getByTestId('md').textContent).toBe('NULL');
    });

    it('returns a markdown string with title and messages for a known id', () => {
      const initial: Conversation = {
        id: 'c-1',
        title: 'My Chat',
        messages: [
          { id: 'm1', role: 'user', content: 'hello', model: '', provider: 'ollama', timestamp: 1 },
          { id: 'm2', role: 'assistant', content: 'world', model: '', provider: 'ollama', timestamp: 2 },
        ],
        createdAt: 1,
        updatedAt: 2,
        modelId: '',
        provider: 'ollama',
        isPinned: false,
      };
      const Harness = () => {
        const { exportConversationMarkdown } = useConversations();
        return <pre data-testid="md">{exportConversationMarkdown('c-1') ?? 'NULL'}</pre>;
      };
      render(
        <ConversationProvider initialConversations={[initial]}>
          <Harness />
        </ConversationProvider>
      );
      const md = screen.getByTestId('md').textContent ?? '';
      expect(md).toContain('# My Chat');
      expect(md).toContain('**You**');
      expect(md).toContain('**Assistant**');
      expect(md).toContain('hello');
      expect(md).toContain('world');
    });
  });

  describe('exportConversationsAsJson', () => {
    it('returns the conversations list with streaming flags cleared', () => {
      const initial: Conversation[] = [
        {
          id: 'c-1',
          title: 'Chat 1',
          messages: [
            { id: 'm1', role: 'user', content: 'hi', model: '', provider: 'ollama', timestamp: 1, isStreaming: true },
          ],
          createdAt: 1,
          updatedAt: 1,
          modelId: '',
          provider: 'ollama',
          isPinned: false,
        },
      ];
      const Harness = () => {
        const { exportConversationsAsJson } = useConversations();
        return <pre data-testid="json">{JSON.stringify(exportConversationsAsJson())}</pre>;
      };
      render(
        <ConversationProvider initialConversations={initial}>
          <Harness />
        </ConversationProvider>
      );
      const parsed = JSON.parse(screen.getByTestId('json').textContent ?? '{}') as {
        conversations: Array<{ messages: Array<{ isStreaming: boolean }> }>;
      };
      expect(parsed.conversations).toHaveLength(1);
      expect(parsed.conversations[0]?.messages[0]?.isStreaming).toBe(false);
    });
  });

  describe('importConversationsFromJson', () => {
    it('appends only conversations with new ids', async () => {
      const user = userEvent.setup();
      const initial: Conversation = {
        id: 'existing-1',
        title: 'Existing',
        messages: [],
        createdAt: 1,
        updatedAt: 1,
        modelId: '',
        provider: 'ollama',
        isPinned: false,
      };
      render(
        <ConversationProvider initialConversations={[initial]}>
          <TestComponent />
        </ConversationProvider>
      );
      expect(screen.getByTestId('count').textContent).toBe('1');

      await user.click(screen.getByRole('button', { name: 'Import Conversations' }));
      expect(screen.getByTestId('count').textContent).toBe('2');
    });

    it('does not duplicate conversations whose id already exists', async () => {
      const user = userEvent.setup();
      const initial: Conversation = {
        id: 'imported-1',
        title: 'Already There',
        messages: [],
        createdAt: 1,
        updatedAt: 1,
        modelId: '',
        provider: 'ollama',
        isPinned: false,
      };
      render(
        <ConversationProvider initialConversations={[initial]}>
          <TestComponent />
        </ConversationProvider>
      );
      expect(screen.getByTestId('count').textContent).toBe('1');

      await user.click(screen.getByRole('button', { name: 'Import Conversations' }));
      // Same id → not appended again
      expect(screen.getByTestId('count').textContent).toBe('1');
    });
  });

  describe('toggleMemoryEnabled', () => {
    it('flips memoryEnabled on the targeted conversation and bumps updatedAt', async () => {
      const user = userEvent.setup();
      const Harness = () => {
        const { conversations, createConversation, toggleMemoryEnabled } = useConversations();
        const id = conversations[0]?.id;
        return (
          <div>
            <span data-testid="count">{conversations.length}</span>
            <span data-testid="memory">{conversations[0]?.memoryEnabled ? 'true' : 'false'}</span>
            <span data-testid="updatedAt">{conversations[0]?.updatedAt || 0}</span>
            <button onClick={() => createConversation()}>Create</button>
            <button onClick={() => id && toggleMemoryEnabled(id)}>Toggle</button>
          </div>
        );
      };
      render(
        <ConversationProvider>
          <Harness />
        </ConversationProvider>
      );
      await user.click(screen.getByRole('button', { name: 'Create' }));
      expect(screen.getByTestId('memory').textContent).toBe('false');
      const before = Number(screen.getByTestId('updatedAt').textContent);
      // Wait a millisecond so updatedAt changes.
      await new Promise(r => setTimeout(r, 5));
      await user.click(screen.getByRole('button', { name: 'Toggle' }));
      expect(screen.getByTestId('memory').textContent).toBe('true');
      const after = Number(screen.getByTestId('updatedAt').textContent);
      expect(after).toBeGreaterThan(before);
    });
  });

  describe('copyMessageToClipboard', () => {
    it('writes the supplied text to navigator.clipboard', async () => {
      const user = userEvent.setup();
      const writeText = vi.fn(async (_s: string) => undefined);
      const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText },
      });
      const Harness = () => {
        const { copyMessageToClipboard } = useConversations();
        return <button onClick={() => copyMessageToClipboard('hi there')}>Copy</button>;
      };
      render(
        <ConversationProvider>
          <Harness />
        </ConversationProvider>
      );
      try {
        await user.click(screen.getByRole('button', { name: 'Copy' }));
        expect(writeText).toHaveBeenCalledWith('hi there');
      } finally {
        if (clipboardDescriptor) {
          Object.defineProperty(navigator, 'clipboard', clipboardDescriptor);
        }
      }
    });
  });
});
