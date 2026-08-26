import { describe, it, expect, vi } from 'vitest';
import {
  stripMarkdown,
  chunkForSpeech,
  speakText,
  type SpeechSynthesisLike,
  type TtsDeps,
  type TtsUtterance,
  type TtsVoice,
} from './tts';

function createMockSynthesis(voices: TtsVoice[] = []): {
  synthesis: SpeechSynthesisLike;
  spoken: Array<{
    utterance: TtsUtterance;
    handlers: { onstart?: () => void; onend: () => void; onerror: () => void };
  }>;
  cancelMock: ReturnType<typeof vi.fn>;
  pauseMock: ReturnType<typeof vi.fn>;
  resumeMock: ReturnType<typeof vi.fn>;
} {
  const spoken: Array<{
    utterance: TtsUtterance;
    handlers: { onstart?: () => void; onend: () => void; onerror: () => void };
  }> = [];
  const cancelMock = vi.fn();
  const pauseMock = vi.fn();
  const resumeMock = vi.fn();
  let pausedState = false;

  const synthesis: SpeechSynthesisLike = {
    speak: (utterance, handlers) => {
      spoken.push({ utterance, handlers });
    },
    cancel: () => {
      pausedState = false;
      cancelMock();
    },
    pause: () => {
      pausedState = true;
      pauseMock();
    },
    resume: () => {
      pausedState = false;
      resumeMock();
    },
    isPaused: () => pausedState,
    getVoices: () => voices,
  };

  return { synthesis, spoken, cancelMock, pauseMock, resumeMock };
}

describe('TTS Boundary & Defensive Tests', () => {
  describe('Long text (>5000 chars) processing', () => {
    it('handles massive 8000+ character markdown documents seamlessly', () => {
      const paragraphs: string[] = [];
      for (let i = 1; i <= 40; i++) {
        paragraphs.push(
          `### Section ${i}: Autonomous Systems & Architecture\n` +
          `Paragraph ${i} describes the operational flow of local-first autonomous agentic loops. ` +
          `It is critical that the **readback engine** processes large inputs without degradation. ` +
          `Here is code snippet: \`\`\`typescript\nconst agentId = ${i};\nconsole.log(agentId);\n\`\`\`\n` +
          `Check out [Documentation ${i}](https://example.com/docs/${i}) for details. ` +
          `1. Step one for iteration ${i}.\n2. Step two with *emphasis*.\n> Important note regarding node ${i}.`
        );
      }
      const massiveText = paragraphs.join('\n\n');
      expect(massiveText.length).toBeGreaterThan(8000);

      // 1. Strip markdown cleanly
      const cleaned = stripMarkdown(massiveText);
      expect(cleaned.length).toBeGreaterThan(2000);
      expect(cleaned).not.toContain('```');
      expect(cleaned).not.toContain('###');
      expect(cleaned).not.toContain('https://example.com');
      expect(cleaned).toContain('Section 1');
      expect(cleaned).toContain('Documentation 1');

      // 2. Chunk for speech with standard 240 char chunks
      const chunks = chunkForSpeech(cleaned, 240);
      expect(chunks.length).toBeGreaterThan(15);
      for (const chunk of chunks) {
        expect(chunk.length).toBeLessThanOrEqual(240);
        expect(chunk.trim().length).toBeGreaterThan(0);
      }

      // 3. Complete speech execution across all chunks
      const mock = createMockSynthesis();
      const onChunkStart = vi.fn();
      const onDone = vi.fn();

      const handle = speakText(
        massiveText,
        { onChunkStart, onDone, maxChunkChars: 240 },
        { synthesis: mock.synthesis }
      );

      expect(handle.supported).toBe(true);
      expect(handle.chunks).toBe(chunks.length);
      expect(mock.spoken.length).toBe(chunks.length);

      // Trigger all chunk callbacks
      mock.spoken.forEach((item, index) => {
        item.handlers.onstart?.();
        expect(onChunkStart).toHaveBeenCalledWith(index + 1, chunks.length);
        item.handlers.onend();
      });

      expect(onDone).toHaveBeenCalledTimes(1);
    });

    it('splits extraordinarily long single words/tokens without sentence boundaries', () => {
      const veryLongWord = 'A'.repeat(600);
      const chunks = chunkForSpeech(veryLongWord, 200);
      expect(chunks.length).toBe(3);
      expect(chunks[0].length).toBe(200);
      expect(chunks[1].length).toBe(200);
      expect(chunks[2].length).toBe(200);
    });
  });

  describe('Markdown stripping edge cases', () => {
    it('strips complex nested formatting and inline markdown', () => {
      const input = '**Bold with *nested italic* and `inline code` inside**';
      expect(stripMarkdown(input)).toBe('Bold with nested italic and inline code inside');
    });

    it('strips deep blockquotes and multi-digit ordered lists', () => {
      const input = `
        >>> Deep nested blockquote
        100. Century item
        101. Next item
        ---
        ***
        ___
      `;
      const cleaned = stripMarkdown(input);
      expect(cleaned).toContain('Deep nested blockquote');
      expect(cleaned).toContain('Century item');
      expect(cleaned).not.toContain('>>>');
      expect(cleaned).not.toContain('100.');
      expect(cleaned).not.toContain('---');
    });

    it('handles URLs with query params, fragments, and autolinks', () => {
      const input = 'Visit <https://github.com/test/repo> or check https://example.com/search?q=test&lang=en#results for updates.';
      const cleaned = stripMarkdown(input);
      expect(cleaned).not.toContain('https://');
      expect(cleaned).toContain('Visit');
      expect(cleaned).toContain('or check');
      expect(cleaned).toContain('for updates.');
    });

    it('removes raw HTML markup while preserving inner text', () => {
      const input = '<div class="alert"><span id="msg">System Alert: <strong>Reboot required</strong></span></div>';
      const cleaned = stripMarkdown(input);
      expect(cleaned).not.toContain('<div');
      expect(cleaned).not.toContain('</span>');
      expect(cleaned).toContain('System Alert:');
      expect(cleaned).toContain('Reboot required');
    });

    it('handles unclosed code fences and tildes safely', () => {
      const input = '```typescript\nconst unclosed = true;\nSome code after fence';
      const cleaned = stripMarkdown(input);
      expect(typeof cleaned).toBe('string');
    });
  });

  describe('Pause / Resume / Cancel State Transitions', () => {
    it('tracks pause and resume state correctly on the speak handle', () => {
      const mock = createMockSynthesis();
      const handle = speakText(
        'Sentence one. Sentence two. Sentence three.',
        {},
        { synthesis: mock.synthesis }
      );

      expect(handle.isPaused()).toBe(false);

      handle.pause();
      expect(mock.pauseMock).toHaveBeenCalledTimes(1);
      expect(handle.isPaused()).toBe(true);

      handle.resume();
      expect(mock.resumeMock).toHaveBeenCalledTimes(1);
      expect(handle.isPaused()).toBe(false);

      handle.cancel();
      expect(mock.cancelMock).toHaveBeenCalledTimes(1);
      expect(handle.isPaused()).toBe(false);
    });

    it('handles synthesis engines that lack optional pause/resume methods', () => {
      const bareSynthesis: SpeechSynthesisLike = {
        speak: vi.fn(),
        cancel: vi.fn(),
        getVoices: () => [],
      };

      const handle = speakText('Hello world', {}, { synthesis: bareSynthesis });
      expect(handle.isPaused()).toBe(false);
      handle.pause();
      expect(handle.isPaused()).toBe(true);
      handle.resume();
      expect(handle.isPaused()).toBe(false);
    });

    it('suppresses onDone if handle.cancel() is called before all chunks finish', () => {
      const mock = createMockSynthesis();
      const onDone = vi.fn();
      const handle = speakText(
        'First sentence. Second sentence. Third sentence.',
        { onDone, maxChunkChars: 20 },
        { synthesis: mock.synthesis }
      );

      expect(mock.spoken.length).toBeGreaterThan(1);
      // Finish first chunk
      mock.spoken[0].handlers.onend();
      expect(onDone).not.toHaveBeenCalled();

      // Cancel playback midway
      handle.cancel();

      // Finish subsequent chunks after cancel
      mock.spoken[1].handlers.onend();
      expect(onDone).not.toHaveBeenCalled();
    });
  });

  describe('Voice Fallback Matching', () => {
    const mockVoices: TtsVoice[] = [
      { name: 'Google US English', lang: 'en-US', default: true },
      { name: 'Google UK English Female', lang: 'en-GB', default: false },
      { name: 'Microsoft David Desktop', lang: 'en-US', default: false },
      { name: 'Google Français', lang: 'fr-FR', default: false },
    ];

    it('matches exact voice name when specified in options', () => {
      const mock = createMockSynthesis(mockVoices);
      speakText('Hello', { voiceName: 'Google UK English Female' }, { synthesis: mock.synthesis });
      expect(mock.spoken[0].utterance.voice?.name).toBe('Google UK English Female');
    });

    it('matches language prefix when exact voice name is not specified or not found', () => {
      const mock = createMockSynthesis(mockVoices);
      speakText('Bonjour', { lang: 'fr-CA' }, { synthesis: mock.synthesis });
      expect(mock.spoken[0].utterance.voice?.name).toBe('Google Français');
    });

    it('falls back gracefully when requested language has no matching voice', () => {
      const mock = createMockSynthesis(mockVoices);
      speakText('Konnichiwa', { lang: 'ja-JP' }, { synthesis: mock.synthesis });
      // voice remains undefined or null fallback
      expect(mock.spoken[0].utterance.voice).toBeUndefined();
    });

    it('handles empty voice list without errors', () => {
      const mock = createMockSynthesis([]);
      expect(() => {
        speakText('Hello', { voiceName: 'NonExistent' }, { synthesis: mock.synthesis });
      }).not.toThrow();
      expect(mock.spoken[0].utterance.voice).toBeUndefined();
    });
  });
});
