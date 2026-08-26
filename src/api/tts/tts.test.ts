/**
 * Tests for the text-to-speech module (src/api/tts/tts.ts).
 * The pure parts (stripMarkdown, chunkForSpeech) are tested directly;
 * speak() is tested against a fake SpeechSynthesisLike so no browser
 * speech API is ever touched.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  stripMarkdown,
  chunkForSpeech,
  speakText,
  type SpeechSynthesisLike,
  type TtsUtterance,
} from './tts';

describe('stripMarkdown', () => {
  it('removes code fences and inline code', () => {
    expect(stripMarkdown('Here is code:\n```js\nconst x = 1;\n```\nDone.'))
      .toBe('Here is code: Done.');
    expect(stripMarkdown('Use `npm install` to begin')).toBe('Use npm install to begin');
  });

  it('removes heading markers, bold, italic, and strikethrough', () => {
    expect(stripMarkdown('# Big Title\n\nSome **bold** and *italic* and ~~struck~~ text'))
      .toBe('Big Title Some bold and italic and struck text');
  });

  it('keeps link labels and image alt text', () => {
    expect(stripMarkdown('See [the docs](https://example.com) and ![diagram](img.png)'))
      .toBe('See the docs and diagram');
  });

  it('strips list markers, blockquotes, and horizontal rules', () => {
    expect(stripMarkdown('- item one\n- item two\n\n> quoted\n\n---\nend'))
      .toBe('item one item two quoted end');
  });

  it('collapses whitespace and returns empty for empty input', () => {
    expect(stripMarkdown('   \n\n  ')).toBe('');
    expect(stripMarkdown('')).toBe('');
  });
});

describe('chunkForSpeech', () => {
  it('returns a single chunk for short text', () => {
    expect(chunkForSpeech('Hello world.')).toEqual(['Hello world.']);
  });

  it('splits long text at sentence boundaries', () => {
    const text = 'First sentence here. Second sentence there. Third sentence everywhere.';
    const chunks = chunkForSpeech(text, 25);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => c.length <= 25 + 15)).toBe(true); // tolerance for word overhang
  });

  it('hard-splits a single over-long sentence', () => {
    const long = 'word '.repeat(50).trim();
    const chunks = chunkForSpeech(long, 40);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join(' ')).toBe(long);
  });

  it('returns [] for empty input', () => {
    expect(chunkForSpeech('', 100)).toEqual([]);
  });
});

describe('speakText', () => {
  interface FakeSynth extends SpeechSynthesisLike {
    spoken: TtsUtterance[];
    endAll(): void;
  }

  function makeSynth(voices: Array<{ name: string; lang: string; default: boolean }> = []): FakeSynth {
    const spoken: TtsUtterance[] = [];
    const handlers: Array<{ onend: () => void; onerror: () => void }> = [];
    return {
      spoken,
      speak: (utterance, h) => {
        spoken.push(utterance);
        handlers.push(h);
      },
      cancel: vi.fn(),
      getVoices: () => voices,
      endAll: () => handlers.forEach((h) => h.onend()),
    };
  }

  it('queues one utterance per chunk with clean text', () => {
    const synth = makeSynth();
    const handle = speakText('Hello **world**!', {}, { synthesis: synth });
    expect(handle.chunks).toBe(1);
    expect(synth.spoken[0]?.text).toBe('Hello world!');
  });

  it('applies rate, pitch, and lang to every utterance', () => {
    const synth = makeSynth();
    speakText('Hi there.', { rate: 1.2, pitch: 0.8, lang: 'en-GB' }, { synthesis: synth });
    expect(synth.spoken[0]).toMatchObject({ rate: 1.2, pitch: 0.8, lang: 'en-GB' });
  });

  it('prefers a voice matching the requested language', () => {
    const synth = makeSynth([
      { name: 'French Voice', lang: 'fr-FR', default: false },
      { name: 'English Voice', lang: 'en-US', default: false },
    ]);
    speakText('Bonjour? Non, hello.', { lang: 'en-US' }, { synthesis: synth });
    expect(synth.spoken[0]?.voice?.name).toBe('English Voice');
  });

  it('does nothing for text that strips to empty', () => {
    const synth = makeSynth();
    const handle = speakText('```\n```', {}, { synthesis: synth });
    expect(handle.chunks).toBe(0);
    expect(synth.spoken.length).toBe(0);
  });

  it('cancels via the handle and reports done after all chunks end', () => {
    const synth = makeSynth();
    const onDone = vi.fn();
    speakText('One. Two. Three.', { onDone }, { synthesis: synth });
    synth.endAll();
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('cancel() calls through to the synthesis engine and suppresses onDone', () => {
    const synth = makeSynth();
    const onDone = vi.fn();
    const handle = speakText('One. Two. Three.', { onDone }, { synthesis: synth });
    handle.cancel();
    synth.endAll();
    expect(synth.cancel).toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('supports pause(), resume(), and isPaused() on the handle', () => {
    const pauseSpy = vi.fn();
    const resumeSpy = vi.fn();
    const synth: SpeechSynthesisLike = {
      speak: vi.fn(),
      cancel: vi.fn(),
      pause: pauseSpy,
      resume: resumeSpy,
      getVoices: () => [],
    };
    const handle = speakText('Testing audio controls.', {}, { synthesis: synth });
    expect(handle.isPaused()).toBe(false);

    handle.pause();
    expect(pauseSpy).toHaveBeenCalledTimes(1);
    expect(handle.isPaused()).toBe(true);

    handle.resume();
    expect(resumeSpy).toHaveBeenCalledTimes(1);
    expect(handle.isPaused()).toBe(false);
  });

  it('matches voice by explicit voiceName when provided', () => {
    const synth = makeSynth([
      { name: 'Generic Voice', lang: 'en-US', default: true },
      { name: 'Special Neural Voice', lang: 'en-US', default: false },
    ]);
    speakText('Hello with custom voice.', { voiceName: 'Special Neural Voice' }, { synthesis: synth });
    expect(synth.spoken[0]?.voice?.name).toBe('Special Neural Voice');
  });

  it('fires onChunkStart for each chunk played', () => {
    let startHandler: (() => void) | undefined;
    const synth: SpeechSynthesisLike = {
      speak: (_u, h) => {
        startHandler = h.onstart;
      },
      cancel: vi.fn(),
      getVoices: () => [],
    };
    const onChunkStart = vi.fn();
    speakText('First chunk.', { onChunkStart }, { synthesis: synth });
    startHandler?.();
    expect(onChunkStart).toHaveBeenCalledWith(1, 1);
  });
});
