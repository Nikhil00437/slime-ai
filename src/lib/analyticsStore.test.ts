import { describe, it, expect } from 'vitest';
import { aggregateAnalytics, filterByTimeRange, exportAnalyticsJson, exportAnalyticsCsv } from './analyticsStore';
import { Conversation } from '../types';

describe('analyticsStore', () => {
  const mockConversations: Conversation[] = [
    {
      id: 'conv-1',
      title: 'Test Conversation 1',
      createdAt: Date.now() - 3600000, // 1 hour ago
      updatedAt: Date.now() - 1800000,
      modelId: 'gpt-4o',
      provider: 'openai',
      messages: [
        {
          id: 'msg-1',
          role: 'user',
          content: 'Hello, help me write code',
          model: 'gpt-4o',
          provider: 'openai',
          timestamp: Date.now() - 3500000,
        },
        {
          id: 'msg-2',
          role: 'assistant',
          content: 'Sure! Here is your code.',
          model: 'gpt-4o',
          provider: 'openai',
          timestamp: Date.now() - 3400000,
          responseTime: 1200,
          usage: {
            inputTokens: 100,
            outputTokens: 200,
            totalTokens: 300,
          },
          toolCalls: [
            {
              id: 'tc-1',
              type: 'function',
              function: { name: 'list_files', arguments: '{}' },
            },
          ],
        },
      ],
    },
  ];

  it('aggregates analytics correctly from conversations', () => {
    const analytics = aggregateAnalytics(mockConversations, 'all');

    expect(analytics.totalTokens).toBe(300);
    expect(analytics.totalInputTokens).toBe(100);
    expect(analytics.totalOutputTokens).toBe(200);
    expect(analytics.totalRequests).toBe(1);
    expect(analytics.totalToolCalls).toBe(1);
    expect(analytics.avgResponseTimeMs).toBe(1200);
    expect(analytics.models.length).toBe(1);
    expect(analytics.models[0].modelId).toBe('gpt-4o');
    expect(analytics.tools.length).toBe(1);
    expect(analytics.tools[0].toolName).toBe('list_files');
  });

  it('filters by time range', () => {
    const oldItems = [
      { id: '1', timestamp: Date.now() - 1000000000 },
      { id: '2', timestamp: Date.now() - 1000 },
    ];
    const filtered24h = filterByTimeRange(oldItems, '24h');
    expect(filtered24h.length).toBe(1);
    expect(filtered24h[0].id).toBe('2');
  });

  it('exports JSON and CSV correctly', () => {
    const analytics = aggregateAnalytics(mockConversations, 'all');
    const json = exportAnalyticsJson(analytics);
    const csv = exportAnalyticsCsv(analytics);

    expect(json).toContain('"totalTokens": 300');
    expect(csv).toContain('Model,openai/gpt-4o,300');
  });
});
