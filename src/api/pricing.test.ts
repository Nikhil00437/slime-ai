import { describe, it, expect } from 'vitest';
import {
  MODEL_PRICING,
  getModelPricing,
  calculateMessageCost,
  formatCost,
  formatTokenCount,
} from './pricing';
import type { ProviderType } from '../types';

describe('pricing', () => {
  describe('getModelPricing', () => {
    it('returns exact match pricing for known models', () => {
      const gpt4 = getModelPricing('openai', 'gpt-4');
      expect(gpt4).toEqual(MODEL_PRICING['gpt-4']);
      expect(gpt4.input).toBe(0.03);
      expect(gpt4.output).toBe(0.06);

      const sonnet = getModelPricing('anthropic', 'claude-3-5-sonnet');
      expect(sonnet).toEqual(MODEL_PRICING['claude-3-5-sonnet']);
      expect(sonnet.input).toBe(0.003);
      expect(sonnet.output).toBe(0.015);

      const o1 = getModelPricing('openai', 'o1');
      expect(o1).toEqual(MODEL_PRICING['o1']);
    });

    it('matches model prefix or family if exact match is not found', () => {
      const gpt4Custom = getModelPricing('openai', 'gpt-4-custom-fine-tune');
      expect(gpt4Custom).toEqual(MODEL_PRICING['gpt-4']);

      const claudeOpusVariant = getModelPricing('anthropic', 'claude-3-opus-20240229');
      expect(claudeOpusVariant).toEqual(MODEL_PRICING['claude-3-opus']);

      const grok2Variant = getModelPricing('grok', 'grok-2-1212');
      expect(grok2Variant).toEqual(MODEL_PRICING['grok-2']);
    });

    it('returns zero cost for local models (ollama and lmstudio)', () => {
      const ollamaCustom = getModelPricing('ollama', 'llama3:8b-instruct');
      expect(ollamaCustom).toEqual({ input: 0, output: 0 });

      const lmstudioCustom = getModelPricing('lmstudio', 'mistral-7b-instruct-v0.2');
      expect(lmstudioCustom).toEqual({ input: 0, output: 0 });
    });

    it('returns default fallback pricing for unknown cloud models', () => {
      const unknown = getModelPricing('custom' as ProviderType, 'mysterious-model-9000');
      expect(unknown).toEqual({ input: 0.001, output: 0.002 });
    });
  });

  describe('calculateMessageCost', () => {
    it('returns 0 when usage is undefined or null', () => {
      expect(calculateMessageCost('openai', 'gpt-4', undefined)).toBe(0);
    });

    it('calculates accurate costs based on input and output tokens', () => {
      // gpt-4o: input: 0.005/1K ($0.000005/tok), output: 0.015/1K ($0.000015/tok)
      // 1000 in = $0.005, 500 out = $0.0075 -> Total = $0.0125
      const cost = calculateMessageCost('openai', 'gpt-4o', {
        inputTokens: 1000,
        outputTokens: 500,
        totalTokens: 1500,
      });
      expect(cost).toBeCloseTo(0.0125, 6);
    });

    it('returns 0 cost for local providers even with high token counts', () => {
      const cost = calculateMessageCost('ollama', 'deepseek-r1:7b', {
        inputTokens: 50000,
        outputTokens: 25000,
        totalTokens: 75000,
      });
      expect(cost).toBe(0);
    });

    it('handles zero tokens gracefully', () => {
      const cost = calculateMessageCost('openai', 'gpt-4o', {
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
      });
      expect(cost).toBe(0);
    });
  });

  describe('formatCost', () => {
    it('formats 0 as $0.00', () => {
      expect(formatCost(0)).toBe('$0.00');
    });

    it('formats sub-millicent costs as <$0.001', () => {
      expect(formatCost(0.00015)).toBe('<$0.001');
      expect(formatCost(0.00099)).toBe('<$0.001');
    });

    it('formats costs >= 0.001 with 4 decimal places', () => {
      expect(formatCost(0.0125)).toBe('$0.0125');
      expect(formatCost(1.5)).toBe('$1.5000');
    });
  });

  describe('formatTokenCount', () => {
    it('formats small counts without suffix', () => {
      expect(formatTokenCount(42)).toBe('42');
      expect(formatTokenCount(950)).toBe('950');
    });

    it('formats thousands with K suffix', () => {
      expect(formatTokenCount(1000)).toBe('1K');
      expect(formatTokenCount(1500)).toBe('1.5K');
      expect(formatTokenCount(24800)).toBe('24.8K');
    });

    it('formats millions with M suffix', () => {
      expect(formatTokenCount(1000000)).toBe('1M');
      expect(formatTokenCount(2500000)).toBe('2.5M');
    });
  });
});
