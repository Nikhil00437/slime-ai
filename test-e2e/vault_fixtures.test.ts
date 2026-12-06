import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  markdownToConversation,
  conversationToMarkdown,
  conversationToObsidian,
  conversationFileName,
} from '../src/api/conversation/serializer';
import {
  assertConversationValid,
  assertRoundTripEqual,
  assertFrontmatterHasKey,
} from './harness/vaultAssertions';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FIXTURES_DIR = path.resolve(__dirname, 'fixtures/vault');

function loadFixture(name: string): string {
  return fs.readFileSync(path.join(FIXTURES_DIR, name), 'utf-8').replace(/\r\n/g, '\n');
}

describe('Vault Fixtures & Serializer Suite', () => {
  describe('Clean & Realistic Fixtures', () => {
    it('parses standard_chat.md and round-trips with full parity', () => {
      const content = loadFixture('standard_chat.md');
      const conv = markdownToConversation(content, 'standard_chat.md');
      expect(conv).not.toBeNull();
      assertConversationValid(conv);

      expect(conv!.id).toBe('conv-std-001');
      expect(conv!.title).toBe('Standard Chat Verification');
      expect(conv!.modelId).toBe('llama3:latest');
      expect(conv!.messages.length).toBe(2);
      expect(conv!.messages[0].role).toBe('user');
      expect(conv!.messages[1].role).toBe('assistant');

      const serialized = conversationToMarkdown(conv!);
      assertFrontmatterHasKey(serialized, 'id');
      assertFrontmatterHasKey(serialized, 'title');
      assertFrontmatterHasKey(serialized, 'formatVersion');

      const reParsed = markdownToConversation(serialized, 'standard_chat.md');
      expect(reParsed).not.toBeNull();
      assertRoundTripEqual(conv!, reParsed!);
    });

    it('parses multi_turn_chat.md with model lineage and turn order', () => {
      const content = loadFixture('multi_turn_chat.md');
      const conv = markdownToConversation(content, 'multi_turn_chat.md');
      expect(conv).not.toBeNull();
      assertConversationValid(conv);

      expect(conv!.id).toBe('conv-multi-002');
      expect(conv!.messages.length).toBe(6);
      expect(conv!.modelIds).toEqual(['gpt-4o', 'claude-3-5-sonnet', 'o1']);

      const serialized = conversationToMarkdown(conv!);
      const reParsed = markdownToConversation(serialized, 'multi_turn_chat.md');
      assertRoundTripEqual(conv!, reParsed!);
    });

    it('parses code_and_formatting.md preserving fenced blocks and language tags', () => {
      const content = loadFixture('code_and_formatting.md');
      const conv = markdownToConversation(content, 'code_and_formatting.md');
      expect(conv).not.toBeNull();
      assertConversationValid(conv);

      const assistantMsg = conv!.messages.find((m) => m.role === 'assistant');
      expect(assistantMsg).toBeDefined();
      expect(assistantMsg!.content).toContain('```cpp');
      expect(assistantMsg!.content).toContain('JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE');

      const serialized = conversationToMarkdown(conv!);
      const reParsed = markdownToConversation(serialized, 'code_and_formatting.md');
      assertRoundTripEqual(conv!, reParsed!);
    });

    it('parses tools_and_reasoning.md extracting inline toolCalls, toolCallId, and thinking sidebar', () => {
      const content = loadFixture('tools_and_reasoning.md');
      const conv = markdownToConversation(content, 'tools_and_reasoning.md');
      expect(conv).not.toBeNull();
      assertConversationValid(conv);

      // Verify toolCalls
      const userAssistMsg = conv!.messages[1];
      expect(userAssistMsg.assistantSidebar?.activeBlock).toBe('thinking');
      expect(userAssistMsg.assistantSidebar?.thinking?.content).toContain('User requested information');
      expect(userAssistMsg.toolCalls).toBeDefined();
      expect(userAssistMsg.toolCalls![0].function.name).toBe('search');

      // Verify Tool message
      const toolMsg = conv!.messages[2];
      expect(toolMsg.role).toBe('tool');
      expect(toolMsg.toolCallId).toBe('call_search_88');

      // Verify coding sidebar & compareResponses on 4th message
      const finalMsg = conv!.messages[3];
      expect(finalMsg.assistantSidebar?.activeBlock).toBe('coding');
      expect(finalMsg.assistantSidebar?.coding?.language).toBe('cpp');
      expect(finalMsg.compareResponses).toBeDefined();

      const serialized = conversationToMarkdown(conv!);
      expect(serialized).toContain('[toolCalls:');
      expect(serialized).toContain('[sidebar:');
      expect(serialized).toContain('[thinking:');
      expect(serialized).toContain('[coding:');
      expect(serialized).toContain('[compareResponses:');

      // Verify Obsidian export strips internal markers cleanly
      const obsidian = conversationToObsidian(conv!);
      expect(obsidian).not.toContain('[toolCalls:');
      expect(obsidian).not.toContain('[sidebar:');
      expect(obsidian).not.toContain('[thinking:');
    });

    it('parses attachments_chat.md with images and file references', () => {
      const content = loadFixture('attachments_chat.md');
      const conv = markdownToConversation(content, 'attachments_chat.md');
      expect(conv).not.toBeNull();
      assertConversationValid(conv);

      const userMsg = conv!.messages[0];
      expect(userMsg.attachments).toBeDefined();
      expect(userMsg.attachments!.length).toBe(2);
      expect(userMsg.attachments![0].type).toBe('image');
      expect(userMsg.attachments![1].type).toBe('file');

      const serialized = conversationToMarkdown(conv!);
      const reParsed = markdownToConversation(serialized, 'attachments_chat.md');
      assertRoundTripEqual(conv!, reParsed!);
    });

    it('parses fork_lineage_chat.md preserving branch lineage metadata', () => {
      const content = loadFixture('fork_lineage_chat.md');
      const conv = markdownToConversation(content, 'fork_lineage_chat.md');
      expect(conv).not.toBeNull();
      assertConversationValid(conv);

      expect(conv!.parentId).toBe('conv-root-000');
      expect(conv!.forkPointMessageId).toBe('msg-root-turn-3');
      expect(conv!.branchDepth).toBe(2);
      expect(conv!.memoryEnabled).toBe(true);
      expect(conv!.ragKnowledgeBaseId).toBe('kb_ai_kernel_2026');
      expect(conv!.agentSteps).toBeDefined();

      const serialized = conversationToMarkdown(conv!);
      assertFrontmatterHasKey(serialized, 'parentId');
      assertFrontmatterHasKey(serialized, 'forkPointMessageId');
      assertFrontmatterHasKey(serialized, 'branchDepth');
    });

    it('parses unicode_stress.md preserving international glyphs and emoji without corruption', () => {
      const content = loadFixture('unicode_stress.md');
      const conv = markdownToConversation(content, 'unicode_stress.md');
      expect(conv).not.toBeNull();
      assertConversationValid(conv);

      expect(conv!.title).toContain('🚀');
      expect(conv!.title).toContain('🌍');
      const userMsg = conv!.messages[0];
      expect(userMsg.content).toContain('日本語');
      expect(userMsg.content).toContain('العربية');
      expect(userMsg.content).toContain('עברית');

      const serialized = conversationToMarkdown(conv!);
      const reParsed = markdownToConversation(serialized, 'unicode_stress.md');
      assertRoundTripEqual(conv!, reParsed!);
    });
  });

  describe('Corrupted & Edge Case Fixtures', () => {
    it('safely returns null or gracefully parses corrupted_yaml.md without crashing', () => {
      const content = loadFixture('corrupted_yaml.md');
      expect(() => {
        const conv = markdownToConversation(content, 'corrupted_yaml.md');
        // If it parses or returns null, it must not throw
      }).not.toThrow();
    });

    it('returns null for missing_frontmatter.md', () => {
      const content = loadFixture('missing_frontmatter.md');
      const conv = markdownToConversation(content, 'missing_frontmatter.md');
      expect(conv).toBeNull();
    });

    it('handles missing_messages.md returning conversation with 0 messages without throwing', () => {
      const content = loadFixture('missing_messages.md');
      const conv = markdownToConversation(content, 'missing_messages.md');
      expect(conv).not.toBeNull();
      expect(conv!.messages.length).toBe(0);
    });

    it('handles unclosed_markers.md without crashing JSON parser or regex', () => {
      const content = loadFixture('unclosed_markers.md');
      expect(() => {
        const conv = markdownToConversation(content, 'unclosed_markers.md');
        expect(conv).not.toBeNull();
      }).not.toThrow();
    });

    it('parses path_traversal_id.md but rejects its id when used as a vault filename', () => {
      const content = loadFixture('path_traversal_id.md');
      const conv = markdownToConversation(content, 'path_traversal_id.md');
      expect(conv).not.toBeNull();
      expect(conv!.id).toBe('../../../etc/passwd');
      // The parser is a low-level format reader; the vault filename guard is
      // what must fail closed so the id cannot escape the chats/ directory.
      expect(() => conversationFileName(conv!)).toThrow(/Invalid conversation id/);
    });
  });
});
