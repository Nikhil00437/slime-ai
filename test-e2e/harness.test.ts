import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { IpcClient, MockLlmManager } from './harness';
import {
  assertConversationValid,
  assertRoundTripEqual,
  VaultAssertionError,
} from './harness/vaultAssertions';

describe('E2E Test Harness & IPC Client Suite', () => {
  let mockLlm: MockLlmManager;

  beforeAll(async () => {
    mockLlm = new MockLlmManager({ port: 11438, type: 'node' });
    await mockLlm.start();
  });

  afterAll(async () => {
    if (mockLlm) await mockLlm.stop();
  });

  describe('IpcClient Core Functionality', () => {
    it('dispatches requests and receives responses via custom transport', async () => {
      const client = new IpcClient(async (req) => {
        if (req.channel === 'vault:status') {
          return {
            id: req.id,
            success: true,
            result: { initialized: true, path: '/vault/test', storageType: 'native-fs' },
          };
        }
        return { id: req.id, success: false, error: 'Unknown channel' };
      });

      const status = await client.vaultStatus();
      expect(status.initialized).toBe(true);
      expect(status.storageType).toBe('native-fs');
    });

    it('rejects on transport error with descriptive message', async () => {
      const client = new IpcClient(async (req) => {
        return { id: req.id, success: false, error: 'Storage permission denied' };
      });

      await expect(client.vaultListConversations()).rejects.toThrow('Storage permission denied');
    });

    it('handles event emission and listeners', async () => {
      const client = new IpcClient();
      const events: any[] = [];

      client.on('window:maximized-changed', (val) => {
        events.push(val);
      });

      client.handleIncomingEvent({
        event: 'window:maximized-changed',
        payload: { isMaximized: true },
      });

      expect(events.length).toBe(1);
      expect(events[0].isMaximized).toBe(true);
    });

    it('collects streaming chat chunks and done signal using collectChatStream', async () => {
      const client = new IpcClient(async (req) => {
        if (req.channel === 'chat:send') {
          // Simulate background stream chunks
          setTimeout(() => {
            client.handleIncomingEvent({ event: 'chat:chunk', payload: { id: req.payload.id, text: '<think>Planning...' } });
            client.handleIncomingEvent({ event: 'chat:chunk', payload: { id: req.payload.id, text: '</think>Hello ' } });
            client.handleIncomingEvent({ event: 'chat:chunk', payload: { id: req.payload.id, text: 'World!' } });
            client.handleIncomingEvent({ event: 'chat:done', payload: { id: req.payload.id, usage: { totalTokens: 12 } } });
          }, 20);

          return { id: req.id, success: true, result: { started: true, id: req.payload.id } };
        }
        return { id: req.id, success: false, error: 'Channel not mocked' };
      });

      const result = await client.collectChatStream({
        provider: 'ollama',
        model: 'llama3:latest',
        messages: [{ role: 'user', content: 'Hi' }],
      });

      expect(result.fullText).toBe('<think>Planning...</think>Hello World!');
      expect(result.chunks.length).toBe(3);
      expect(result.thinkingBlocks.length).toBe(1);
      expect(result.thinkingBlocks[0]).toBe('Planning...');
      expect(result.usage?.totalTokens).toBe(12);
    });
  });

  describe('Vault Assertion Utilities', () => {
    it('throws VaultAssertionError for invalid conversation objects', () => {
      expect(() => assertConversationValid(null)).toThrow(VaultAssertionError);
      expect(() => assertConversationValid({ id: '' })).toThrow(VaultAssertionError);
      expect(() => assertConversationValid({ id: '1', title: 'T', messages: 'not-array' })).toThrow(
        VaultAssertionError
      );
    });

    it('asserts round-trip conversation equality accurately', () => {
      const conv1 = {
        id: 'c1',
        title: 'Title',
        modelId: 'm1',
        provider: 'ollama' as const,
        createdAt: 1000,
        updatedAt: 2000,
        messages: [
          { id: 'm1', role: 'user' as const, content: 'Hi', timestamp: 1000 },
          { id: 'm2', role: 'assistant' as const, content: 'Hey', timestamp: 1100 },
        ],
      };

      const conv2 = JSON.parse(JSON.stringify(conv1));
      expect(() => assertRoundTripEqual(conv1, conv2)).not.toThrow();

      conv2.title = 'Different Title';
      expect(() => assertRoundTripEqual(conv1, conv2)).toThrow(VaultAssertionError);
    });
  });
});
