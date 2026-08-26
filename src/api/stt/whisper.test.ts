import { describe, it, expect, vi } from 'vitest';
import {
  DEFAULT_WHISPER_ENDPOINT,
  resolveSttEndpoint,
  transcribeAudioBlob,
  getBrowserSpeechRecognition,
  startBrowserDictation,
  type SpeechRecognitionLike,
} from './whisper';

describe('resolveSttEndpoint', () => {
  it('falls back to the whisper.cpp default when unset', () => {
    expect(resolveSttEndpoint(undefined)).toBe(DEFAULT_WHISPER_ENDPOINT);
    expect(resolveSttEndpoint('')).toBe(DEFAULT_WHISPER_ENDPOINT);
    expect(resolveSttEndpoint('   ')).toBe(DEFAULT_WHISPER_ENDPOINT);
  });

  it('uses the configured endpoint when set', () => {
    expect(resolveSttEndpoint('http://localhost:9000/stt')).toBe('http://localhost:9000/stt');
  });
});

describe('transcribeAudioBlob', () => {
  it('POSTs multipart audio and returns the JSON transcript', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ text: '  hello slime  ' }), { status: 200 }),
    );
    const blob = new Blob(['audio-bytes'], { type: 'audio/webm' });

    const text = await transcribeAudioBlob(blob, 'http://x/inference', { fetch: fetchMock as unknown as typeof fetch });

    expect(text).toBe('hello slime');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]! as unknown as [string, RequestInit];
    expect(url).toBe('http://x/inference');
    expect(init.method).toBe('POST');
    expect(init.body).toBeInstanceOf(FormData);
  });

  it('accepts a plain-text response body', async () => {
    const fetchMock = vi.fn(async () => new Response('raw transcript', { status: 200 }));
    const text = await transcribeAudioBlob(new Blob(['x']), 'http://x', {
      fetch: fetchMock as unknown as typeof fetch,
    });
    expect(text).toBe('raw transcript');
  });

  it('throws with the status on a non-OK response', async () => {
    const fetchMock = vi.fn(async () => new Response('nope', { status: 500 }));
    await expect(
      transcribeAudioBlob(new Blob(['x']), 'http://x', { fetch: fetchMock as unknown as typeof fetch }),
    ).rejects.toThrow('Whisper server responded 500');
  });
});

function makeFakeRecognition(): SpeechRecognitionLike {
  return {
    lang: '',
    continuous: false,
    interimResults: false,
    start: vi.fn(),
    stop: vi.fn(),
    onresult: null,
    onerror: null,
    onend: null,
  };
}

describe('getBrowserSpeechRecognition', () => {
  it('finds the standard and webkit constructors', () => {
    const Ctor = class {} as unknown as new () => SpeechRecognitionLike;
    expect(getBrowserSpeechRecognition({ SpeechRecognition: Ctor } as never)).toBe(Ctor);
    expect(getBrowserSpeechRecognition({ webkitSpeechRecognition: Ctor } as never)).toBe(Ctor);
    expect(getBrowserSpeechRecognition({})).toBeNull();
    expect(getBrowserSpeechRecognition(undefined)).toBeNull();
  });
});

describe('startBrowserDictation', () => {
  it('configures and starts the recognition engine', () => {
    const rec = makeFakeRecognition();
    const handle = startBrowserDictation({ recognition: rec, onResult: vi.fn() });
    expect(rec.lang).toBe('en-US');
    expect(rec.continuous).toBe(true);
    expect(rec.interimResults).toBe(true);
    expect(rec.start).toHaveBeenCalled();
    handle.stop();
    expect(rec.stop).toHaveBeenCalled();
  });

  it('streams interim results and emits the final text on end', () => {
    const rec = makeFakeRecognition();
    const results: Array<{ text: string; isFinal: boolean }> = [];
    startBrowserDictation({
      recognition: rec,
      onResult: (text, isFinal) => results.push({ text, isFinal }),
    });

    // Interim pass: both results still unstable.
    rec.onresult!({
      resultIndex: 0,
      results: [
        { 0: { transcript: 'hello' }, isFinal: false, length: 1 },
        { 0: { transcript: ' slime' }, isFinal: false, length: 1 },
      ] as never,
    });
    // Final pass: the engine stabilizes both results, then ends.
    rec.onresult!({
      resultIndex: 0,
      results: [
        { 0: { transcript: 'hello' }, isFinal: true, length: 1 },
        { 0: { transcript: ' slime' }, isFinal: true, length: 1 },
      ] as never,
    });
    rec.onend!();

    expect(results.some((r) => r.text === 'hello slime' && !r.isFinal)).toBe(true);
    expect(results.some((r) => r.text === 'hello slime' && r.isFinal)).toBe(true);
  });

  it('reports engine errors through onError', () => {
    const rec = makeFakeRecognition();
    const onError = vi.fn();
    startBrowserDictation({ recognition: rec, onResult: vi.fn(), onError });
    rec.onerror!({ error: 'not-allowed' });
    expect(onError).toHaveBeenCalledWith('not-allowed');
  });

  it('surfaces start() failures instead of throwing', () => {
    const rec = makeFakeRecognition();
    rec.start = vi.fn(() => {
      throw new Error('already started');
    });
    const onError = vi.fn();
    startBrowserDictation({ recognition: rec, onResult: vi.fn(), onError });
    expect(onError).toHaveBeenCalledWith('already started');
  });
});
