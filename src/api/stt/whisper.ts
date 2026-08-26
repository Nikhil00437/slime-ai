/**
 * Speech-to-text — local-first push-to-talk (mirrors the TTS module's
 * dependency-injected shape, ADR-0002).
 *
 * Two engines:
 *   1. A local Whisper server (whisper.cpp's `server` by default): we record
 *      with MediaRecorder and POST the audio blob for transcription.
 *      Nothing leaves the machine.
 *   2. Browser SpeechRecognition (when the local server isn't configured):
 *      live dictation with interim results during the hold.
 */

export const DEFAULT_WHISPER_ENDPOINT = 'http://127.0.0.1:8080/inference';

/** Resolve the configured endpoint, falling back to the whisper.cpp default. */
export function resolveSttEndpoint(configured?: string): string {
  const trimmed = (configured ?? '').trim();
  return trimmed || DEFAULT_WHISPER_ENDPOINT;
}

export interface WhisperDeps {
  fetch?: typeof fetch;
  /** Force a response shape for tests. */
  language?: string;
  model?: string;
}

/**
 * POST an audio blob to a local Whisper server and return the transcript.
 * Accepts `{ "text": "..." }` JSON or a plain-text body.
 */
export async function transcribeAudioBlob(
  blob: Blob,
  endpoint: string,
  deps: WhisperDeps = {},
): Promise<string> {
  const doFetch = deps.fetch ?? fetch;
  const form = new FormData();
  form.append('file', blob, 'speech.webm');
  form.append('response_format', 'json');
  if (deps.language) form.append('language', deps.language);
  if (deps.model) form.append('model', deps.model);

  const res = await doFetch(endpoint, { method: 'POST', body: form });
  if (!res.ok) {
    throw new Error(`Whisper server responded ${res.status} for ${endpoint}`);
  }
  const raw = await res.text();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && 'text' in parsed) {
      const text = (parsed as { text?: unknown }).text;
      if (typeof text === 'string') return text.trim();
    }
  } catch {
    // Not JSON — treat the body as a plain transcript.
  }
  return raw.trim();
}

// ==================== Browser dictation fallback ====================

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
}

export interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
}

export interface SpeechRecognitionCtor {
  new (): SpeechRecognitionLike;
}

export function getBrowserSpeechRecognition(
  win: { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor } | undefined =
    typeof window !== 'undefined' ? (window as unknown as { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor }) : undefined,
): SpeechRecognitionCtor | null {
  return win?.SpeechRecognition ?? win?.webkitSpeechRecognition ?? null;
}

export interface DictationHandle {
  stop(): void;
}

/**
 * Start continuous dictation. `onResult` receives (text, isFinal).
 * Returns a stop handle; recognition also ends on its own after silence.
 */
export function startBrowserDictation(input: {
  recognition: SpeechRecognitionLike;
  lang?: string;
  onResult: (text: string, isFinal: boolean) => void;
  onError?: (message: string) => void;
  onEnd?: () => void;
}): DictationHandle {
  const rec = input.recognition;
  rec.lang = input.lang ?? 'en-US';
  rec.continuous = true;
  rec.interimResults = true;

  let finalText = '';

  rec.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i]!;
      const transcript = result[0]?.transcript ?? '';
      if (result.isFinal) finalText += transcript;
      else interim += transcript;
    }
    const live = (finalText + interim).trim();
    if (live) input.onResult(live, false);
  };
  rec.onerror = (event) => {
    input.onError?.(event.error ?? 'speech recognition error');
  };
  rec.onend = () => {
    if (finalText.trim()) input.onResult(finalText.trim(), true);
    input.onEnd?.();
  };

  try {
    rec.start();
  } catch (err) {
    input.onError?.(err instanceof Error ? err.message : String(err));
  }

  return {
    stop: () => {
      try {
        rec.stop();
      } catch {
        // already stopped
      }
    },
  };
}
