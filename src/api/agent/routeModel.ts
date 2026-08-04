/**
 * Deterministic model routing — picks the best candidate for a prompt
 * from the enabled providers' models, with no LLM involvement.
 *
 * Rules (first match wins):
 * 1. Image attachment → first vision-capable model.
 * 2. Long prompt (>4000 chars) → largest context window.
 * 3. Short prompt (<=400 chars) → fastest-named model.
 * 4. Favorite model (user preference).
 * 5. Largest context window (strongest).
 */
import { ModelCapabilities, ProviderType } from '../../types';

export interface RoutableModel {
  id: string;
  name: string;
  provider: ProviderType;
  capabilities?: ModelCapabilities;
  isFavorite?: boolean;
}

export interface RouteInput {
  prompt: string;
  hasImage?: boolean;
  candidates: RoutableModel[];
}

const FAST_NAME_PATTERN = /(flash|mini|haiku|fast|small|lite|tiny|8b|7b|0\.5b|1\.5b|nano)/i;
const LONG_PROMPT_CHARS = 4000;
const SHORT_PROMPT_CHARS = 400;

function contextTokens(m: RoutableModel): number {
  return m.capabilities?.maxContextTokens ?? 0;
}

export function routeModel(input: RouteInput): RoutableModel | null {
  const { prompt, candidates } = input;
  if (candidates.length === 0) return null;

  // 1. Image attachments need a vision-capable model.
  if (input.hasImage) {
    const vision = candidates.find((m) => m.capabilities?.image);
    if (vision) return vision;
  }

  // 2. Long prompts need headroom.
  if (prompt.length > LONG_PROMPT_CHARS) {
    return candidates.reduce((best, m) => (contextTokens(m) > contextTokens(best) ? m : best));
  }

  // 3. Short prompts are cheapest on a fast model.
  if (prompt.length <= SHORT_PROMPT_CHARS) {
    const fast = candidates.find((m) => FAST_NAME_PATTERN.test(m.name));
    if (fast) return fast;
  }

  // 4. User preference beats raw strength.
  const favorite = candidates.find((m) => m.isFavorite);
  if (favorite) return favorite;

  // 5. Strongest model by context size.
  return candidates.reduce((best, m) => (contextTokens(m) > contextTokens(best) ? m : best));
}
