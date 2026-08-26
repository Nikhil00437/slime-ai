/**
 * Text-to-speech (TTS) — the read-aloud counterpart to `VoiceInput`
 * (speech-to-text). Lets the assistant speak its replies via the Web
 * Speech API (`speechSynthesis`), zero dependencies.
 *
 * The module is pure where it can be (ADR-0002): `stripMarkdown` turns
 * a markdown reply into clean prose, `chunkForSpeech` splits long
 * replies at sentence boundaries (browsers truncate very long
 * utterances), and `speakText` takes an injected `SpeechSynthesisLike`
 * seam so tests never touch the browser speech API. The React side
 * (ChatPanel's Listen button) is a read-only consumer.
 */

export interface TtsVoice {
  name: string;
  lang: string;
  default: boolean;
}

export interface TtsUtterance {
  text: string;
  rate: number;
  pitch: number;
  lang: string;
  voice?: TtsVoice;
}

/** The minimal speech-synthesis surface the module drives. */
export interface SpeechSynthesisLike {
  speak(utterance: TtsUtterance, handlers: { onstart?: () => void; onend: () => void; onerror: () => void }): void;
  cancel(): void;
  pause?(): void;
  resume?(): void;
  isPaused?(): boolean;
  getVoices(): TtsVoice[];
}

export interface TtsDeps {
  synthesis: SpeechSynthesisLike;
}

export interface SpeakOptions {
  /** Speaking rate, 0.1–10. Default 1. */
  rate?: number;
  /** Pitch, 0–2. Default 1. */
  pitch?: number;
  /** BCP-47 language tag used for voice selection. Default 'en-US'. */
  lang?: string;
  /** Specific voice name or URI identifier to match. */
  voiceName?: string;
  /** Max characters per utterance. Default 240. */
  maxChunkChars?: number;
  /** Fired once before each chunk starts playing. */
  onChunkStart?: (chunkIndex: number, totalChunks: number) => void;
  /** Fired once after the final chunk finishes (not after cancel). */
  onDone?: () => void;
}

export interface SpeakHandle {
  /** False when the browser lacks speechSynthesis. */
  supported: boolean;
  /** Number of utterances queued (0 = nothing to say). */
  chunks: number;
  /** Pause ongoing speech synthesis. */
  pause(): void;
  /** Resume paused speech synthesis. */
  resume(): void;
  /** Whether speech synthesis is currently paused. */
  isPaused(): boolean;
  /** Stop speaking and suppress `onDone`. */
  cancel(): void;
}

const DEFAULT_RATE = 1;
const DEFAULT_PITCH = 1;
const DEFAULT_LANG = 'en-US';
const DEFAULT_MAX_CHUNK_CHARS = 240;

/**
 * Turn markdown into plain speakable prose: code fences, inline code,
 * headings, emphasis, links/images (kept as label/alt), list markers,
 * blockquotes, rules, and HTML tags are removed; whitespace collapses.
 */
export function stripMarkdown(text: string): string {
  let out = text;
  // Fenced code blocks (```...``` or ~~~...~~~).
  out = out.replace(/```[\s\S]*?```/g, ' ').replace(/~~~[\s\S]*?~~~/g, ' ');
  // Inline code.
  out = out.replace(/`([^`]+)`/g, '$1');
  // Images and links → label/alt text.
  out = out.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  out = out.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
  // Autolinks <https://...> and raw URLs.
  out = out.replace(/<[^>]+>/g, ' ').replace(/https?:\/\/\S+/g, ' ');
  // Headings, blockquotes, list markers, rules.
  out = out.replace(/^\s*#{1,6}\s+/gm, '');
  out = out.replace(/^\s*>+\s?/gm, '');
  out = out.replace(/^\s*[-*+]\s+/gm, '');
  out = out.replace(/^\s*\d+[.)]\s+/gm, '');
  out = out.replace(/^\s*[-*_]{3,}\s*$/gm, ' ');
  // Inline emphasis and strikethrough.
  out = out.replace(/(\*\*|__)(.*?)\1/g, '$2');
  out = out.replace(/(\*|_)(.*?)\1/g, '$2');
  out = out.replace(/~~(.*?)~~/g, '$1');
  // Collapse whitespace.
  return out.replace(/\s+/g, ' ').trim();
}

/**
 * Split text into utterance-sized chunks. Prefers sentence boundaries
 * (`.!?` followed by whitespace) and paragraph breaks; over-long
 * sentences are hard-split at the last word boundary under the limit.
 */
export function chunkForSpeech(text: string, maxChars = DEFAULT_MAX_CHUNK_CHARS): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  const sentences = trimmed.match(/[^.!?]+[.!?]*\s*/g) ?? [trimmed];
  const chunks: string[] = [];
  let current = '';

  const push = (part: string): void => {
    const clean = part.trim();
    if (!clean) return;
    chunks.push(clean);
  };

  for (const sentence of sentences) {
    if ((current + sentence).trim().length <= maxChars) {
      current += sentence;
      continue;
    }
    // Flush the accumulated buffer first.
    if (current.trim()) {
      push(current);
      current = '';
    }
    // Hard-split a single over-long sentence at word boundaries.
    if (sentence.trim().length > maxChars) {
      let rest = sentence.trim();
      while (rest.length > maxChars) {
        let cut = rest.lastIndexOf(' ', maxChars);
        if (cut <= 0) cut = maxChars;
        push(rest.slice(0, cut));
        rest = rest.slice(cut).trim();
      }
      if (rest) push(rest);
    } else {
      current = sentence;
    }
  }
  if (current.trim()) push(current);
  return chunks;
}

/** True when the Web Speech synthesis API is available. */
export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

/**
 * Speak `text` (markdown) aloud. Utterances are queued to the
 * synthesis engine, which plays them sequentially. Returns a handle;
 * `cancel()` stops playback and suppresses `onDone`.
 */
export function speakText(
  text: string,
  options: SpeakOptions,
  deps: TtsDeps,
): SpeakHandle {
  const rate = options.rate ?? DEFAULT_RATE;
  const pitch = options.pitch ?? DEFAULT_PITCH;
  const lang = options.lang ?? DEFAULT_LANG;
  const maxChars = options.maxChunkChars ?? DEFAULT_MAX_CHUNK_CHARS;

  const clean = stripMarkdown(text);
  const chunks = chunkForSpeech(clean, maxChars);
  if (chunks.length === 0) {
    return {
      supported: true,
      chunks: 0,
      pause: () => {},
      resume: () => {},
      isPaused: () => false,
      cancel: () => {},
    };
  }

  const voices = deps.synthesis.getVoices();
  const langPrefix = lang.toLowerCase().split('-')[0];
  const preferred =
    (options.voiceName ? voices.find((v) => v.name === options.voiceName) : null) ??
    voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase()) ??
    voices.find((v) => v.lang.toLowerCase().startsWith(lang.toLowerCase()) || lang.toLowerCase().startsWith(v.lang.toLowerCase())) ??
    voices.find((v) => v.lang.toLowerCase().split('-')[0] === langPrefix) ??
    null;

  let remaining = chunks.length;
  let finished = false;
  let localPaused = false;

  const done = (): void => {
    if (finished) return;
    remaining -= 1;
    if (remaining <= 0) {
      finished = true;
      options.onDone?.();
    }
  };

  chunks.forEach((chunk, index) => {
    deps.synthesis.speak(
      { text: chunk, rate, pitch, lang, voice: preferred ?? undefined },
      {
        onstart: () => options.onChunkStart?.(index + 1, chunks.length),
        onend: done,
        onerror: done,
      },
    );
  });

  return {
    supported: true,
    chunks: chunks.length,
    pause: () => {
      localPaused = true;
      deps.synthesis.pause?.();
    },
    resume: () => {
      localPaused = false;
      deps.synthesis.resume?.();
    },
    isPaused: () => {
      if (typeof deps.synthesis.isPaused === 'function') {
        return deps.synthesis.isPaused();
      }
      return localPaused;
    },
    cancel: () => {
      finished = true;
      localPaused = false;
      deps.synthesis.cancel();
    },
  };
}

/** Production deps: the browser's `window.speechSynthesis`. */
export function createBrowserTtsDeps(): TtsDeps {
  return {
    synthesis: {
      speak: (utterance, handlers) => {
        const u = new SpeechSynthesisUtterance(utterance.text);
        u.rate = utterance.rate;
        u.pitch = utterance.pitch;
        u.lang = utterance.lang;
        if (utterance.voice) {
          const match = window.speechSynthesis
            .getVoices()
            .find((v) => v.name === utterance.voice?.name);
          if (match) u.voice = match;
        }
        if (handlers.onstart) u.onstart = handlers.onstart;
        u.onend = handlers.onend;
        u.onerror = handlers.onerror;
        window.speechSynthesis.speak(u);
      },
      cancel: () => window.speechSynthesis.cancel(),
      pause: () => window.speechSynthesis.pause(),
      resume: () => window.speechSynthesis.resume(),
      isPaused: () => window.speechSynthesis.paused,
      getVoices: () =>
        window.speechSynthesis.getVoices().map((v) => ({
          name: v.name,
          lang: v.lang,
          default: v.default,
        })),
    },
  };
}
