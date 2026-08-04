import { describe, it, expect } from 'vitest';
import { routeModel, RoutableModel } from './routeModel';

function model(partial: Partial<RoutableModel>): RoutableModel {
  return {
    id: 'm1',
    name: 'Model 1',
    provider: 'ollama',
    ...partial,
  };
}

const VISION = model({
  id: 'vision-model',
  name: 'Vision Pro',
  provider: 'openai',
  capabilities: { text: true, image: true, audio: false, video: false, fileUpload: false },
});
const TEXT_ONLY = model({
  id: 'text-model',
  name: 'Text Basic',
  provider: 'anthropic',
  capabilities: { text: true, image: false, audio: false, video: false, fileUpload: false },
});
const BIG_CONTEXT = model({
  id: 'big-ctx',
  name: 'Big Context',
  provider: 'gemini',
  capabilities: { text: true, image: false, audio: false, video: false, fileUpload: false, maxContextTokens: 2_000_000 },
});
const SMALL_CONTEXT = model({
  id: 'small-ctx',
  name: 'Small Context',
  provider: 'openai',
  capabilities: { text: true, image: false, audio: false, video: false, fileUpload: false, maxContextTokens: 8_000 },
});
const FAST = model({
  id: 'flash-fast',
  name: 'Super Flash Mini',
  provider: 'openai',
  capabilities: { text: true, image: false, audio: false, video: false, fileUpload: false },
});

describe('routeModel — deterministic model routing', () => {
  it('returns null when there are no candidates', () => {
    expect(routeModel({ prompt: 'hi', candidates: [] })).toBeNull();
  });

  it('routes image attachments to the first vision-capable model', () => {
    const routed = routeModel({ prompt: 'what is this?', hasImage: true, candidates: [TEXT_ONLY, VISION, FAST] });
    expect(routed?.id).toBe('vision-model');
  });

  it('falls back to the general rules when no candidate is vision-capable', () => {
    const routed = routeModel({ prompt: 'hi', hasImage: true, candidates: [TEXT_ONLY, FAST] });
    expect(routed).not.toBeNull();
  });

  it('routes long prompts to the largest context window', () => {
    const long = 'x'.repeat(4001);
    const routed = routeModel({ prompt: long, candidates: [SMALL_CONTEXT, BIG_CONTEXT] });
    expect(routed?.id).toBe('big-ctx');
  });

  it('routes short prompts to the fastest-named model', () => {
    const routed = routeModel({ prompt: 'hi', candidates: [BIG_CONTEXT, FAST] });
    expect(routed?.id).toBe('flash-fast');
  });

  it('prefers a favorite model for medium prompts without a fast name', () => {
    const favorite = model({ id: 'fav', name: 'Beloved', provider: 'openai', isFavorite: true });
    const routed = routeModel({ prompt: 'm'.repeat(500), candidates: [BIG_CONTEXT, favorite] });
    expect(routed?.id).toBe('fav');
  });

  it('falls back to the strongest model (largest context) otherwise', () => {
    const routed = routeModel({ prompt: 'm'.repeat(500), candidates: [SMALL_CONTEXT, BIG_CONTEXT] });
    expect(routed?.id).toBe('big-ctx');
  });
});
