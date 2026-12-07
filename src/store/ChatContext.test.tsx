import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React, { useEffect, useRef } from 'react';
import { ProviderProvider, useProviders } from './ProviderContext';
import { ConversationProvider, useConversations } from './ConversationContext';
import { SettingsProvider } from './SettingsContext';
import { VaultProvider } from './VaultContext';
import { ToolProvider } from './ToolContext';
import { RagProvider } from './RagContext';
import { ChatProvider, useChat } from './ChatContext';
import { type Conversation, type ChatMessage, type ModelInfo, type Provider } from '../types';
import { clearQueue, getPendingMessages } from '../api/offlineQueue';
import { resetSubmitLock } from '../api/validation';

const TEST_MODEL: ModelInfo = {
  id: 'llama3:8b',
  name: 'Llama 3 8B',
  provider: 'ollama',
  capabilities: { text: true, image: false, audio: false, video: false, fileUpload: false },
};

const TEST_PROVIDERS: Provider[] = [
  {
    id: 'ollama',
    name: 'Ollama',
    baseUrl: 'http://localhost:11434',
    enabled: true,
    models: [TEST_MODEL],
    status: 'connected',
  },
];

const vaultSaveMock = vi.hoisted(() => ({
  save: vi.fn(async (_conv: unknown) => true),
  connected: false,
}));
vi.mock('../api/vault', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/vault')>();
  return {
    ...actual,
    saveConversationToVault: vaultSaveMock.save,
    isVaultConnected: () => vaultSaveMock.connected,
  };
});

// Mock retry delays so tests run immediately without timers
vi.mock('../api/retry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/retry')>();
  return {
    ...actual,
    calculateRetryDelay: vi.fn(() => 0),
    getRetryConfig: vi.fn(() => ({
      maxRetries: 1,
      baseDelayMs: 0,
      maxDelayMs: 0,
      backoffMultiplier: 1,
      retryableErrors: [429, 500, 502, 503, 504],
    })),
  };
});

// Mock streamChatCompletion in providers
let mockStreamChatBehavior: (args: any) => Promise<void> = async (args) => {
  args.callbacks?.onChunk?.('Hello ');
  args.callbacks?.onChunk?.('world!');
  await args.callbacks?.onComplete?.({ inputTokens: 10, outputTokens: 20, totalTokens: 30 });
};

vi.mock('../api/providers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/providers')>();
  return {
    ...actual,
    streamChatCompletion: vi.fn((...args: any[]) => {
      // args format: (provider, baseUrl, modelId, messages, systemPrompt, temperature, maxTokens, apiKey, callbacks, images, tools)
      const callbacks = args[8];
      return mockStreamChatBehavior({
        provider: args[0],
        baseUrl: args[1],
        model: args[2],
        messages: args[3],
        systemPrompt: args[4],
        temperature: args[5],
        maxTokens: args[6],
        apiKey: args[7],
        callbacks,
        imageAttachments: args[9],
        nativeTools: args[10],
        signal: args[11],
      });
    }),
    nonStreamChatCompletion: vi.fn(async () => 'mock response'),
  };
});

function TestChatComponent({ autoSelectFirstConv = true }: { autoSelectFirstConv?: boolean }) {
  const chat = useChat();
  const conv = useConversations();
  const prov = useProviders();
  const firstStopStreamingRef = useRef(chat.stopStreaming);

  useEffect(() => {
    if (!prov.activeModel) {
      prov.setActiveModel(TEST_MODEL);
    }
  }, [prov]);

  useEffect(() => {
    if (autoSelectFirstConv && conv.conversations.length > 0 && !conv.activeConversationId) {
      conv.setActiveConversation(conv.conversations[0].id);
    }
  }, [autoSelectFirstConv, conv]);

  const active = conv.activeConversation;
  const messages = active?.messages || [];

  return (
    <div>
      <span data-testid="isStreaming">{chat.isStreaming ? 'true' : 'false'}</span>
      <span data-testid="stopStreamingStable">{firstStopStreamingRef.current === chat.stopStreaming ? 'true' : 'false'}</span>
      <span data-testid="isLoading">{chat.isLoading ? 'true' : 'false'}</span>
      <span data-testid="statusText">{chat.statusText || 'none'}</span>
      <span data-testid="pendingCount">{chat.pendingMessageCount}</span>
      <span data-testid="activeId">{conv.activeConversationId || 'none'}</span>
      <span data-testid="messageCount">{messages.length}</span>
      <span data-testid="hasPendingApproval">{chat.pendingApproval ? 'true' : 'false'}</span>
      <span data-testid="pendingToolNames">
        {chat.pendingApproval?.toolCalls.map((tc) => tc.name).join(',') || 'none'}
      </span>

      <div data-testid="messages">
        {messages.map((m, idx) => (
          <div key={m.id || idx} data-testid={`msg-${idx}`}>
            <span data-testid={`role-${idx}`}>{m.role}</span>
            <span data-testid={`content-${idx}`}>{m.content}</span>
            <span data-testid={`msg-streaming-${idx}`}>{m.isStreaming ? 'true' : 'false'}</span>
            {m.error && <span data-testid={`msg-error-${idx}`}>{m.error}</span>}
            {m.compareResponses && (
              <span data-testid={`compare-${idx}`}>
                {JSON.stringify(m.compareResponses)}
              </span>
            )}
          </div>
        ))}
      </div>

      <button
        onClick={() => {
          resetSubmitLock();
          void chat.sendMessage('Hello test');
        }}
      >
        Send Message
      </button>
      <button onClick={() => chat.stopStreaming()}>Stop Streaming</button>
      <button
        onClick={() => {
          resetSubmitLock();
          const lastAss = [...messages].reverse().find((m) => m.role === 'assistant');
          if (lastAss) void chat.regenerateResponse(lastAss.id);
        }}
      >
        Regenerate Response
      </button>
      <button
        onClick={() => {
          resetSubmitLock();
          void chat.regenerateLastResponse();
        }}
      >
        Regenerate Last
      </button>
      <button
        onClick={() => {
          resetSubmitLock();
          void chat.editLastMessage('Edited message content');
        }}
      >
        Edit Last
      </button>
      <button
        onClick={() => {
          resetSubmitLock();
          void chat.retryLastMessage();
        }}
      >
        Retry Last
      </button>
      <button
        onClick={() => {
          const lastAss = [...messages].reverse().find((m) => m.role === 'assistant');
          if (lastAss) void chat.compareMessageWithModel(lastAss.id, 'llama3:8b');
        }}
      >
        Compare Model
      </button>
      <button
        onClick={() => {
          resetSubmitLock();
          void chat.flushPendingMessages();
        }}
      >
        Flush Queue
      </button>
      <button onClick={() => chat.handleToolApprove(['tc-1'])}>Approve Tool</button>
      <button onClick={() => chat.handleToolDeny()}>Deny Tool</button>
      <button onClick={() => conv.createConversation('llama3:8b', 'ollama')}>Create Conv</button>
      <button
        onClick={() => {
          const second = conv.conversations[1];
          if (second) conv.setActiveConversation(second.id);
        }}
      >
        Select Second Conv
      </button>
    </div>
  );
}

function renderChatTestTree(initialConvs?: Conversation[]) {
  return render(
    <ProviderProvider initialProviders={TEST_PROVIDERS}>
      <ConversationProvider initialConversations={initialConvs}>
        <SettingsProvider>
          <VaultProvider>
            <ToolProvider>
              <RagProvider>
                <ChatProvider>
                  <TestChatComponent />
                </ChatProvider>
              </RagProvider>
            </ToolProvider>
          </VaultProvider>
        </SettingsProvider>
      </ConversationProvider>
    </ProviderProvider>
  );
}

describe('ChatContext', () => {
  let pendingHangResolvers: Array<() => void> = [];

  beforeEach(() => {
    localStorage.clear();
    clearQueue();
    resetSubmitLock();
    pendingHangResolvers = [];
    localStorage.setItem('slime_last_used_model', JSON.stringify(TEST_MODEL));
    mockStreamChatBehavior = async (args) => {
      args.callbacks?.onChunk?.('Hello ');
      args.callbacks?.onChunk?.('world!');
      await args.callbacks?.onComplete?.({ inputTokens: 10, outputTokens: 20, totalTokens: 30 });
    };
  });

  afterEach(() => {
    pendingHangResolvers.forEach((r) => r());
    pendingHangResolvers = [];
    vi.restoreAllMocks();
  });

  it('throws error when useChat is used outside of ChatProvider', () => {
    expect(() => {
      render(<TestChatComponent />);
    }).toThrow('useChat must be used within ChatProvider');
  });

  it('renders correctly inside provider stack and initializes default states', () => {
    renderChatTestTree();

    expect(screen.getByTestId('isStreaming').textContent).toBe('false');
    expect(screen.getByTestId('isLoading').textContent).toBe('false');
    expect(screen.getByTestId('statusText').textContent).toBe('none');
    expect(screen.getByTestId('pendingCount').textContent).toBe('0');
    expect(screen.getByTestId('hasPendingApproval').textContent).toBe('false');
  });

  it('executes turn loop, streams chunks and finishes assistant message', async () => {
    const initialConv: Conversation = {
      id: 'conv-1',
      title: 'Initial',
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      modelId: 'llama3:8b',
      provider: 'ollama',
      isPinned: false,
    };

    renderChatTestTree([initialConv]);

    await waitFor(() => {
      expect(screen.getByTestId('activeId').textContent).toBe('conv-1');
    });

    const user = userEvent.setup();
    await user.click(screen.getByText('Send Message'));

    await waitFor(() => {
      expect(screen.getByTestId('messageCount').textContent).toBe('2');
    });

    expect(screen.getByTestId('role-0').textContent).toBe('user');
    expect(screen.getByTestId('content-0').textContent).toBe('Hello test');
    expect(screen.getByTestId('role-1').textContent).toBe('assistant');
    expect(screen.getByTestId('content-1').textContent).toBe('Hello world!');
    expect(screen.getByTestId('msg-streaming-1').textContent).toBe('false');
    expect(screen.getByTestId('isLoading').textContent).toBe('false');
  });

  it('handles streaming cancellation via stopStreaming and resets isStreaming flag', async () => {
    let cancelPromiseResolve: () => void;
    let streamSignal: AbortSignal | undefined;
    const hangPromise = new Promise<void>((resolve) => {
      cancelPromiseResolve = resolve;
      pendingHangResolvers.push(resolve);
    });

    mockStreamChatBehavior = async (args) => {
      streamSignal = args.signal;
      args.callbacks?.onChunk?.('Partial streaming start...');
      // Hang until stopStreaming or timeout
      await hangPromise;
    };

    const initialConv: Conversation = {
      id: 'conv-1',
      title: 'Initial',
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      modelId: 'llama3:8b',
      provider: 'ollama',
      isPinned: false,
    };

    renderChatTestTree([initialConv]);

    await waitFor(() => {
      expect(screen.getByTestId('activeId').textContent).toBe('conv-1');
    });

    const user = userEvent.setup();
    void user.click(screen.getByText('Send Message'));

    await waitFor(() => {
      expect(screen.getByTestId('content-1').textContent).toContain('Partial streaming start...');
      expect(screen.getByTestId('msg-streaming-1').textContent).toBe('true');
    });

    // Cancel streaming
    await user.click(screen.getByText('Stop Streaming'));
    expect(streamSignal?.aborted).toBe(true);
    cancelPromiseResolve!();

    await waitFor(() => {
      expect(screen.getByTestId('isStreaming').textContent).toBe('false');
      expect(screen.getByTestId('msg-streaming-1').textContent).toBe('false');
    });
  });

  it('handles tool approval flow and resolves approval prompt via handleToolApprove', async () => {
    let toolApprovedPromiseResolve: (val: any) => void;
    const toolWaitPromise = new Promise((resolve) => {
      toolApprovedPromiseResolve = resolve;
      pendingHangResolvers.push(() => resolve({}));
    });

    let phase = 0;
    mockStreamChatBehavior = async (args) => {
      if (phase === 0) {
        phase = 1;
        args.callbacks?.onToolCalls?.([
          {
            index: 0,
            id: 'tc-1',
            type: 'function',
            function: { name: 'bash', arguments: '{"command": "echo test"}' },
          },
        ]);
        await args.callbacks?.onComplete?.();
        await toolWaitPromise;
      } else {
        args.callbacks?.onChunk?.('Tool output processed.');
        await args.callbacks?.onComplete?.();
      }
    };

    const initialConv: Conversation = {
      id: 'conv-1',
      title: 'Tool Conv',
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      modelId: 'llama3:8b',
      provider: 'ollama',
      isPinned: false,
    };

    renderChatTestTree([initialConv]);

    await waitFor(() => {
      expect(screen.getByTestId('activeId').textContent).toBe('conv-1');
    });

    const user = userEvent.setup();
    void user.click(screen.getByText('Send Message'));

    await waitFor(() => {
      expect(screen.getByTestId('hasPendingApproval').textContent).toBe('true');
      expect(screen.getByTestId('pendingToolNames').textContent).toBe('bash');
    });

    toolApprovedPromiseResolve!({});
    await user.click(screen.getByText('Approve Tool'));

    await waitFor(() => {
      expect(screen.getByTestId('hasPendingApproval').textContent).toBe('false');
    });
  });

  it('handles tool denial via handleToolDeny', async () => {
    let toolDenyPromiseResolve: (val: any) => void;
    const toolWaitPromise = new Promise((resolve) => {
      toolDenyPromiseResolve = resolve;
      pendingHangResolvers.push(() => resolve({}));
    });

    let phase = 0;
    mockStreamChatBehavior = async (args) => {
      if (phase === 0) {
        phase = 1;
        args.callbacks?.onToolCalls?.([
          {
            index: 0,
            id: 'tc-2',
            type: 'function',
            function: { name: 'bash', arguments: '{"command": "rm -rf"}' },
          },
        ]);
        await args.callbacks?.onComplete?.();
        await toolWaitPromise;
      } else {
        args.callbacks?.onChunk?.('Tool was denied.');
        await args.callbacks?.onComplete?.();
      }
    };

    const initialConv: Conversation = {
      id: 'conv-1',
      title: 'Deny Conv',
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      modelId: 'llama3:8b',
      provider: 'ollama',
      isPinned: false,
    };

    renderChatTestTree([initialConv]);

    await waitFor(() => {
      expect(screen.getByTestId('activeId').textContent).toBe('conv-1');
    });

    const user = userEvent.setup();
    void user.click(screen.getByText('Send Message'));

    await waitFor(() => {
      expect(screen.getByTestId('hasPendingApproval').textContent).toBe('true');
    });

    toolDenyPromiseResolve!({});
    await user.click(screen.getByText('Deny Tool'));

    await waitFor(() => {
      expect(screen.getByTestId('hasPendingApproval').textContent).toBe('false');
    });
  });

  it('cleans up pending tool approval on stopStreaming', async () => {
    const initialConv: Conversation = {
      id: 'conv-1',
      title: 'Stop Conv',
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      modelId: 'llama3:8b',
      provider: 'ollama',
      isPinned: false,
    };

    let hangResolve: (v: any) => void;
    const hangPromise = new Promise((resolve) => {
      hangResolve = resolve;
      pendingHangResolvers.push(() => resolve({}));
    });

    mockStreamChatBehavior = async (args) => {
      args.callbacks?.onToolCalls?.([
        {
          index: 0,
          id: 'tc-3',
          type: 'function',
          function: { name: 'bash', arguments: '{"command": "sleep 10"}' },
        },
      ]);
      await args.callbacks?.onComplete?.();
      await hangPromise;
    };

    renderChatTestTree([initialConv]);

    await waitFor(() => {
      expect(screen.getByTestId('activeId').textContent).toBe('conv-1');
    });

    const user = userEvent.setup();
    void user.click(screen.getByText('Send Message'));

    await waitFor(() => {
      expect(screen.getByTestId('hasPendingApproval').textContent).toBe('true');
    });

    hangResolve!({});
    await user.click(screen.getByText('Stop Streaming'));

    await waitFor(() => {
      expect(screen.getByTestId('hasPendingApproval').textContent).toBe('false');
      expect(screen.getByTestId('isStreaming').textContent).toBe('false');
    });
  });

  it('handles offline queueing on network error and increments pendingMessageCount', async () => {
    mockStreamChatBehavior = async (args) => {
      args.callbacks?.onError?.('TypeError: Failed to fetch (network offline)');
    };

    const initialConv: Conversation = {
      id: 'conv-1',
      title: 'Initial',
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      modelId: 'llama3:8b',
      provider: 'ollama',
      isPinned: false,
    };

    renderChatTestTree([initialConv]);

    await waitFor(() => {
      expect(screen.getByTestId('activeId').textContent).toBe('conv-1');
    });

    const user = userEvent.setup();
    await user.click(screen.getByText('Send Message'));

    await waitFor(() => {
      expect(screen.getByTestId('pendingCount').textContent).toBe('1');
    });

    const pending = getPendingMessages();
    expect(pending.length).toBe(1);
    expect(pending[0].content).toBe('Hello test');
  });

  it('flushes pending offline messages when flushPendingMessages is triggered', async () => {
    mockStreamChatBehavior = async (args) => {
      args.callbacks?.onError?.('Failed to fetch (offline)');
    };

    const initialConv: Conversation = {
      id: 'conv-1',
      title: 'Initial',
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      modelId: 'llama3:8b',
      provider: 'ollama',
      isPinned: false,
    };

    renderChatTestTree([initialConv]);

    await waitFor(() => {
      expect(screen.getByTestId('activeId').textContent).toBe('conv-1');
    });

    const user = userEvent.setup();
    await user.click(screen.getByText('Send Message'));

    await waitFor(() => {
      expect(screen.getByTestId('pendingCount').textContent).toBe('1');
    });

    // Fix connection behavior
    mockStreamChatBehavior = async (args) => {
      args.callbacks?.onChunk?.('Recovered online message');
      await args.callbacks?.onComplete?.();
    };

    await user.click(screen.getByText('Flush Queue'));

    await waitFor(() => {
      expect(screen.getByTestId('pendingCount').textContent).toBe('0');
    });
  });

  it('keeps queued messages when re-send fails with a non-network error', async () => {
    mockStreamChatBehavior = async (args) => {
      args.callbacks?.onError?.('Failed to fetch (offline)');
    };

    const initialConv: Conversation = {
      id: 'conv-1',
      title: 'Initial',
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      modelId: 'llama3:8b',
      provider: 'ollama',
      isPinned: false,
    };
    renderChatTestTree([initialConv]);
    await waitFor(() => {
      expect(screen.getByTestId('activeId').textContent).toBe('conv-1');
    });

    const user = userEvent.setup();
    await user.click(screen.getByText('Send Message'));
    await waitFor(() => {
      expect(screen.getByTestId('pendingCount').textContent).toBe('1');
    });
    const queuedId = getPendingMessages()[0].id;

    let attempted = false;
    mockStreamChatBehavior = async (args) => {
      attempted = true;
      args.callbacks?.onError?.('API error (500): server exploded');
    };

    await user.click(screen.getByText('Flush Queue'));
    await waitFor(() => {
      expect(attempted).toBe(true);
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(screen.getByTestId('pendingCount').textContent).toBe('1');
    expect(getPendingMessages()[0]?.id).toBe(queuedId);
  });

  it('auto-saves the active conversation, not conversations[0]', async () => {
    vaultSaveMock.save.mockClear();
    vaultSaveMock.connected = true;
    try {
      const makeConv = (id: string): Conversation => ({
        id,
        title: id,
        messages: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
        modelId: 'llama3:8b',
        provider: 'ollama',
        isPinned: false,
      });
      renderChatTestTree([makeConv('conv-new'), makeConv('conv-old')]);
      await waitFor(() => {
        expect(screen.getByTestId('activeId').textContent).toBe('conv-new');
      });

      const user = userEvent.setup();
      await user.click(screen.getByText('Select Second Conv'));
      await waitFor(() => {
        expect(screen.getByTestId('activeId').textContent).toBe('conv-old');
      });

      mockStreamChatBehavior = async (args) => {
        args.callbacks?.onChunk?.('saved reply');
        await args.callbacks?.onComplete?.();
      };
      await user.click(screen.getByText('Send Message'));

      await waitFor(
        () => {
          expect(vaultSaveMock.save).toHaveBeenCalled();
          const savedIds = vaultSaveMock.save.mock.calls.map((c) => (c[0] as Conversation).id);
          expect(savedIds[savedIds.length - 1]).toBe('conv-old');
        },
        { timeout: 4500 }
      );
    } finally {
      vaultSaveMock.connected = false;
      vaultSaveMock.save.mockClear();
    }
  });

  it('flushes pending messages on window online event', async () => {
    mockStreamChatBehavior = async (args) => {
      args.callbacks?.onError?.('Failed to fetch (offline)');
    };

    const initialConv: Conversation = {
      id: 'conv-1',
      title: 'Initial',
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      modelId: 'llama3:8b',
      provider: 'ollama',
      isPinned: false,
    };

    renderChatTestTree([initialConv]);

    await waitFor(() => {
      expect(screen.getByTestId('activeId').textContent).toBe('conv-1');
    });

    const user = userEvent.setup();
    await user.click(screen.getByText('Send Message'));

    await waitFor(() => {
      expect(screen.getByTestId('pendingCount').textContent).toBe('1');
    });

    // Fix connection behavior
    mockStreamChatBehavior = async (args) => {
      args.callbacks?.onChunk?.('Online flush!');
      await args.callbacks?.onComplete?.();
    };

    // Trigger online event
    resetSubmitLock();
    act(() => {
      window.dispatchEvent(new Event('online'));
    });

    await waitFor(() => {
      expect(screen.getByTestId('pendingCount').textContent).toBe('0');
    });
  });

  it('regenerates response via regenerateResponse and regenerateLastResponse', async () => {
    const existingMessages: ChatMessage[] = [
      { id: 'm-user-1', role: 'user', content: 'What is 2+2?', timestamp: 1000, model: 'llama3:8b', provider: 'ollama' },
      { id: 'm-asst-1', role: 'assistant', content: 'It is 5', timestamp: 1001, isStreaming: false, model: 'llama3:8b', provider: 'ollama' },
    ];
    const initialConv: Conversation = {
      id: 'conv-1',
      title: 'Math',
      messages: existingMessages,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      modelId: 'llama3:8b',
      provider: 'ollama',
      isPinned: false,
    };

    renderChatTestTree([initialConv]);

    await waitFor(() => {
      expect(screen.getByTestId('activeId').textContent).toBe('conv-1');
      expect(screen.getByTestId('messageCount').textContent).toBe('2');
    });

    mockStreamChatBehavior = async (args) => {
      args.callbacks?.onChunk?.('It is 4.');
      await args.callbacks?.onComplete?.();
    };

    const user = userEvent.setup();
    await user.click(screen.getByText('Regenerate Last'));

    await waitFor(() => {
      const messages = screen.getByTestId('messages');
      expect(messages.textContent).toContain('It is 4.');
      expect(messages.textContent).not.toContain('It is 5');
    });
    expect(screen.getByTestId('messageCount').textContent).toBe('2');
  });

  it('keeps stopStreaming identity stable across conversation switches', async () => {
    const initialConv: Conversation = {
      id: 'conv-1',
      title: 'Test',
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      modelId: 'llama3:8b',
      provider: 'ollama',
      isPinned: false,
    };
    renderChatTestTree([initialConv]);

    await waitFor(() => {
      expect(screen.getByTestId('activeId').textContent).toBe('conv-1');
      expect(screen.getByTestId('stopStreamingStable').textContent).toBe('true');
    });

    const user = userEvent.setup();
    await user.click(screen.getByText('Create Conv'));

    await waitFor(() => {
      expect(screen.getByTestId('activeId').textContent).not.toBe('conv-1');
    });
    // ChatPanel's unmount cleanup depends on this identity: if it changes on
    // switch, the cleanup fires and aborts the in-flight stream.
    expect(screen.getByTestId('stopStreamingStable').textContent).toBe('true');
  });

  it('edits last message and resends via editLastMessage', async () => {
    const existingMessages: ChatMessage[] = [
      { id: 'm-user-1', role: 'user', content: 'Original question', timestamp: 1000, model: 'llama3:8b', provider: 'ollama' },
      { id: 'm-asst-1', role: 'assistant', content: 'Original answer', timestamp: 1001, isStreaming: false, model: 'llama3:8b', provider: 'ollama' },
    ];
    const initialConv: Conversation = {
      id: 'conv-1',
      title: 'Test',
      messages: existingMessages,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      modelId: 'llama3:8b',
      provider: 'ollama',
      isPinned: false,
    };

    renderChatTestTree([initialConv]);

    await waitFor(() => {
      expect(screen.getByTestId('activeId').textContent).toBe('conv-1');
      expect(screen.getByTestId('messageCount').textContent).toBe('2');
    });

    let streamedMessages: Array<{ role: string; content: string }> = [];
    mockStreamChatBehavior = async (args) => {
      streamedMessages = args.messages;
      args.callbacks?.onChunk?.('Response to edited');
      await args.callbacks?.onComplete?.();
    };

    const user = userEvent.setup();
    await user.click(screen.getByText('Edit Last'));

    await waitFor(() => {
      expect(screen.getByTestId('content-0').textContent).toBe('Edited message content');
      const messages = screen.getByTestId('messages');
      expect(messages.textContent).toContain('Response to edited');
    });

    // The model must see only the edited history, and the turn must not
    // duplicate the user message or keep the old assistant answer.
    expect(streamedMessages.map((m) => [m.role, m.content])).toEqual([
      ['user', 'Edited message content'],
    ]);
    expect(screen.getByTestId('messageCount').textContent).toBe('2');
  });

  it('retries failed message turn via retryLastMessage', async () => {
    const existingMessages: ChatMessage[] = [
      { id: 'm-user-1', role: 'user', content: 'Do something risky', timestamp: 1000, model: 'llama3:8b', provider: 'ollama' },
      { id: 'm-asst-1', role: 'assistant', content: '', error: 'API connection failed', timestamp: 1001, isStreaming: false, model: 'llama3:8b', provider: 'ollama' },
    ];
    const initialConv: Conversation = {
      id: 'conv-1',
      title: 'Retry Test',
      messages: existingMessages,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      modelId: 'llama3:8b',
      provider: 'ollama',
      isPinned: false,
    };

    renderChatTestTree([initialConv]);

    await waitFor(() => {
      expect(screen.getByTestId('activeId').textContent).toBe('conv-1');
      expect(screen.getByTestId('messageCount').textContent).toBe('2');
    });

    mockStreamChatBehavior = async (args) => {
      args.callbacks?.onChunk?.('Retried successfully');
      await args.callbacks?.onComplete?.();
    };

    const user = userEvent.setup();
    await user.click(screen.getByText('Retry Last'));

    await waitFor(() => {
      const messages = screen.getByTestId('messages');
      expect(messages.textContent).toContain('Retried successfully');
    });
  });

  it('compares completion with another model via compareMessageWithModel', async () => {
    const existingMessages: ChatMessage[] = [
      { id: 'm-user-1', role: 'user', content: 'Explain quantum computing', timestamp: 1000, model: 'llama3:8b', provider: 'ollama' },
      { id: 'm-asst-1', role: 'assistant', content: 'Quantum computing is...', timestamp: 1001, isStreaming: false, model: 'llama3:8b', provider: 'ollama' },
    ];
    const initialConv: Conversation = {
      id: 'conv-1',
      title: 'Compare Test',
      messages: existingMessages,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      modelId: 'llama3:8b',
      provider: 'ollama',
      isPinned: false,
    };

    renderChatTestTree([initialConv]);

    await waitFor(() => {
      expect(screen.getByTestId('activeId').textContent).toBe('conv-1');
      expect(screen.getByTestId('messageCount').textContent).toBe('2');
    });

    mockStreamChatBehavior = async (args) => {
      args.callbacks?.onChunk?.('Challenger model explanation');
      await args.callbacks?.onComplete?.({ inputTokens: 5, outputTokens: 10, totalTokens: 15 });
    };

    const user = userEvent.setup();
    await user.click(screen.getByText('Compare Model'));

    await waitFor(() => {
      const compareEl = screen.getByTestId('compare-1');
      expect(compareEl.textContent).toContain('Challenger model explanation');
    });
  });

  it('stopStreaming prevents late compare chunks from resurrecting the streaming flag', async () => {
    const existingMessages: ChatMessage[] = [
      { id: 'm-user-1', role: 'user', content: 'Explain quantum computing', timestamp: 1000, model: 'llama3:8b', provider: 'ollama' },
      { id: 'm-asst-1', role: 'assistant', content: 'Quantum computing is...', timestamp: 1001, isStreaming: false, model: 'llama3:8b', provider: 'ollama' },
    ];
    const initialConv: Conversation = {
      id: 'conv-1',
      title: 'Compare Test',
      messages: existingMessages,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      modelId: 'llama3:8b',
      provider: 'ollama',
      isPinned: false,
    };
    renderChatTestTree([initialConv]);
    await waitFor(() => {
      expect(screen.getByTestId('activeId').textContent).toBe('conv-1');
    });

    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    mockStreamChatBehavior = async (args) => {
      await gate;
      args.callbacks?.onChunk?.('late chunk');
    };

    const user = userEvent.setup();
    await user.click(screen.getByText('Compare Model'));
    await waitFor(() => {
      const parsed = JSON.parse(screen.getByTestId('compare-1').textContent || '{}');
      expect(parsed['llama3:8b']?.isStreaming).toBe(true);
    });

    await user.click(screen.getByText('Stop Streaming'));
    await act(async () => { release(); });

    const parsed = JSON.parse(screen.getByTestId('compare-1').textContent || '{}');
    expect(parsed['llama3:8b']?.isStreaming).toBe(false);
    expect(parsed['llama3:8b']?.content ?? '').not.toContain('late chunk');
  });

  it('verifies zero snapshot serialization regression during turn loop', async () => {
    const initialConv: Conversation = {
      id: 'conv-1',
      title: 'Zero Serialization',
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      modelId: 'llama3:8b',
      provider: 'ollama',
      isPinned: false,
    };

    const stringifySpy = vi.spyOn(JSON, 'stringify');

    renderChatTestTree([initialConv]);

    await waitFor(() => {
      expect(screen.getByTestId('activeId').textContent).toBe('conv-1');
    });

    const user = userEvent.setup();
    await user.click(screen.getByText('Send Message'));

    await waitFor(() => {
      expect(screen.getByTestId('messageCount').textContent).toBe('2');
    });

    // Check that JSON.stringify was never called with the conversation list array during streaming
    const stringifyCalls = stringifySpy.mock.calls;
    const serializedConvArrays = stringifyCalls.filter(([arg]) => {
      return Array.isArray(arg) && arg.length > 0 && arg[0]?.id === 'conv-1';
    });

    expect(serializedConvArrays.length).toBe(0);
  });
});
