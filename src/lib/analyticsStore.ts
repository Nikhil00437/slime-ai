import { ChatMessage, Conversation, PERSONALITY_PRESETS } from '../types';
import { MODEL_PRICING, calculateMessageCost } from '../api/pricing';

export type TimeRange = '24h' | '7d' | '30d' | 'all';

export interface ModelMetric {
  modelId: string;
  provider: string;
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCost: number;
  requestCount: number;
  avgResponseTimeMs: number;
  errorCount: number;
}

export interface ToolMetric {
  toolName: string;
  callCount: number;
  successCount: number;
  errorCount: number;
  avgDurationMs: number;
  lastUsedTimestamp: number;
}

export interface SkillMetric {
  skillName: string;
  triggerCount: number;
  associatedTools: string[];
  lastTriggeredTimestamp: number;
}

export interface SystemPromptMetric {
  personaId: string;
  personaName: string;
  usageCount: number;
  totalTokens: number;
  avgPromptLength: number;
}

export interface TimeSeriesPoint {
  timestamp: number;
  label: string;
  tokens: number;
  cost: number;
  requests: number;
  toolCalls: number;
}

export interface AggregatedAnalytics {
  timeRange: TimeRange;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalTokens: number;
  totalCost: number;
  totalRequests: number;
  totalToolCalls: number;
  avgResponseTimeMs: number;
  avgTokensPerSec: number;
  models: ModelMetric[];
  tools: ToolMetric[];
  skills: SkillMetric[];
  systemPrompts: SystemPromptMetric[];
  timeSeries: TimeSeriesPoint[];
}

/**
 * Filters messages or conversations by selected time range.
 */
export function filterByTimeRange<T extends { timestamp?: number; createdAt?: number; updatedAt?: number }>(
  items: T[],
  range: TimeRange,
  now: number = Date.now()
): T[] {
  if (range === 'all') return items;
  
  const msMap: Record<TimeRange, number> = {
    '24h': 24 * 60 * 60 * 1000,
    '7d': 7 * 24 * 60 * 60 * 1000,
    '30d': 30 * 24 * 60 * 60 * 1000,
    'all': Infinity,
  };

  const cutoff = now - msMap[range];
  return items.filter(item => {
    const ts = item.timestamp || item.createdAt || item.updatedAt || 0;
    return ts >= cutoff;
  });
}

/**
 * Aggregates all analytics metrics from conversations.
 */
export function aggregateAnalytics(
  conversations: Conversation[],
  range: TimeRange = 'all',
  selectedProvider: string = 'all'
): AggregatedAnalytics {
  const now = Date.now();
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalCost = 0;
  let totalRequests = 0;
  let totalToolCalls = 0;
  let totalResponseTimeMs = 0;
  let responseTimeCount = 0;

  const modelMap = new Map<string, ModelMetric>();
  const toolMap = new Map<string, ToolMetric>();
  const skillMap = new Map<string, SkillMetric>();
  const promptMap = new Map<string, SystemPromptMetric>();

  // Filter conversations
  const filteredConvs = filterByTimeRange(conversations, range, now);

  // Time-series bucketing
  const bucketCount = range === '24h' ? 24 : range === '7d' ? 7 : range === '30d' ? 30 : 12;
  const timeSeriesBuckets: TimeSeriesPoint[] = [];

  for (let i = 0; i < bucketCount; i++) {
    timeSeriesBuckets.push({
      timestamp: now - (bucketCount - 1 - i) * (range === '24h' ? 3600000 : 86400000),
      label: range === '24h' ? `${i}:00` : `Day ${i + 1}`,
      tokens: 0,
      cost: 0,
      requests: 0,
      toolCalls: 0,
    });
  }

  filteredConvs.forEach((conv) => {
    if (selectedProvider !== 'all' && conv.provider !== selectedProvider) return;

    // Detect system prompt / persona
    const initialSysMsg = conv.messages.find((m) => m.role === 'system');
    const sysContent = initialSysMsg ? initialSysMsg.content : '';
    let matchedPersona = PERSONALITY_PRESETS.find((p) => p.systemPrompt === sysContent);
    const personaId = matchedPersona ? matchedPersona.id : 'default-assistant';
    const personaName = matchedPersona ? matchedPersona.name : 'Default System Prompt';

    if (!promptMap.has(personaId)) {
      promptMap.set(personaId, {
        personaId,
        personaName,
        usageCount: 0,
        totalTokens: 0,
        avgPromptLength: 0,
      });
    }

    const sysMetric = promptMap.get(personaId)!;
    sysMetric.usageCount += 1;
    sysMetric.avgPromptLength = Math.round(
      (sysMetric.avgPromptLength * (sysMetric.usageCount - 1) + sysContent.length) / sysMetric.usageCount
    );

    conv.messages.forEach((msg) => {
      if (selectedProvider !== 'all' && msg.provider && msg.provider !== selectedProvider) return;

      if (msg.role === 'assistant') {
        totalRequests += 1;

        // Usage & Token calculations
        const inputTok = msg.usage?.inputTokens || 0;
        const outputTok = msg.usage?.outputTokens || 0;
        const msgTokens = msg.usage?.totalTokens || (inputTok + outputTok) || Math.ceil(msg.content.length / 4);
        
        totalInputTokens += inputTok;
        totalOutputTokens += outputTok;
        sysMetric.totalTokens += msgTokens;

        const cost = calculateMessageCost(msg.provider || conv.provider, msg.model || conv.modelId, msg.usage);
        totalCost += cost;

        if (msg.responseTime) {
          totalResponseTimeMs += msg.responseTime;
          responseTimeCount += 1;
        }

        // Model Map updating
        const modelKey = `${msg.provider || conv.provider}:${msg.model || conv.modelId}`;
        if (!modelMap.has(modelKey)) {
          modelMap.set(modelKey, {
            modelId: msg.model || conv.modelId,
            provider: msg.provider || conv.provider,
            totalTokens: 0,
            inputTokens: 0,
            outputTokens: 0,
            estimatedCost: 0,
            requestCount: 0,
            avgResponseTimeMs: 0,
            errorCount: 0,
          });
        }
        const mMetric = modelMap.get(modelKey)!;
        mMetric.totalTokens += msgTokens;
        mMetric.inputTokens += inputTok;
        mMetric.outputTokens += outputTok;
        mMetric.estimatedCost += cost;
        mMetric.requestCount += 1;
        if (msg.error) mMetric.errorCount += 1;
        if (msg.responseTime) {
          mMetric.avgResponseTimeMs = Math.round(
            (mMetric.avgResponseTimeMs * (mMetric.requestCount - 1) + msg.responseTime) / mMetric.requestCount
          );
        }

        // Processing Tool Calls & Assistant Sidebar Steps
        const toolCalls = msg.toolCalls || [];
        const sidebarSteps = msg.assistantSidebar?.processing?.steps || [];

        const totalMsgTools = toolCalls.length + sidebarSteps.length;
        totalToolCalls += totalMsgTools;

        toolCalls.forEach((tc) => {
          const tName = tc.function.name;
          if (!toolMap.has(tName)) {
            toolMap.set(tName, {
              toolName: tName,
              callCount: 0,
              successCount: 0,
              errorCount: 0,
              avgDurationMs: 850,
              lastUsedTimestamp: msg.timestamp,
            });
          }
          const tMetric = toolMap.get(tName)!;
          tMetric.callCount += 1;
          tMetric.successCount += 1;
          tMetric.lastUsedTimestamp = Math.max(tMetric.lastUsedTimestamp, msg.timestamp);
        });

        sidebarSteps.forEach((step) => {
          const tName = step.name;
          if (!toolMap.has(tName)) {
            toolMap.set(tName, {
              toolName: tName,
              callCount: 0,
              successCount: 0,
              errorCount: 0,
              avgDurationMs: 0,
              lastUsedTimestamp: msg.timestamp,
            });
          }
          const tMetric = toolMap.get(tName)!;
          tMetric.callCount += 1;
          if (step.status === 'completed') tMetric.successCount += 1;
          if (step.status === 'error') tMetric.errorCount += 1;
          if (step.startTime && step.endTime) {
            const dur = step.endTime - step.startTime;
            tMetric.avgDurationMs = Math.round(
              (tMetric.avgDurationMs * (tMetric.callCount - 1) + dur) / tMetric.callCount
            );
          }
          tMetric.lastUsedTimestamp = Math.max(tMetric.lastUsedTimestamp, msg.timestamp);
        });

        // Detect Skill triggers in prompt / user messages
        if (conv.messages.length > 0) {
          const userMsgs = conv.messages.filter((m) => m.role === 'user');
          userMsgs.forEach((um) => {
            const contentLower = um.content.toLowerCase();
            if (contentLower.includes('/ponytail') || contentLower.includes('skill')) {
              const skillName = contentLower.includes('ponytail') ? 'ponytail' : 'general-skill';
              if (!skillMap.has(skillName)) {
                skillMap.set(skillName, {
                  skillName,
                  triggerCount: 0,
                  associatedTools: ['toolSelector', 'manage_skills'],
                  lastTriggeredTimestamp: um.timestamp,
                });
              }
              const sk = skillMap.get(skillName)!;
              sk.triggerCount += 1;
              sk.lastTriggeredTimestamp = Math.max(sk.lastTriggeredTimestamp, um.timestamp);
            }
          });
        }

        // Time Series distribution
        const msgTime = msg.timestamp || conv.createdAt;
        const bucketIndex = Math.min(
          bucketCount - 1,
          Math.max(0, Math.floor(((msgTime - (now - bucketCount * 86400000)) / (bucketCount * 86400000)) * bucketCount))
        );
        if (timeSeriesBuckets[bucketIndex]) {
          timeSeriesBuckets[bucketIndex].tokens += msgTokens;
          timeSeriesBuckets[bucketIndex].cost += cost;
          timeSeriesBuckets[bucketIndex].requests += 1;
          timeSeriesBuckets[bucketIndex].toolCalls += totalMsgTools;
        }
      }
    });
  });

  const totalTokens = totalInputTokens + totalOutputTokens;
  const avgResponseTimeMs = responseTimeCount > 0 ? Math.round(totalResponseTimeMs / responseTimeCount) : 0;
  const avgTokensPerSec = avgResponseTimeMs > 0 ? Number(((totalOutputTokens / (avgResponseTimeMs / 1000))).toFixed(1)) : 0;

  return {
    timeRange: range,
    totalInputTokens,
    totalOutputTokens,
    totalTokens,
    totalCost: Number(totalCost.toFixed(4)),
    totalRequests,
    totalToolCalls,
    avgResponseTimeMs,
    avgTokensPerSec,
    models: Array.from(modelMap.values()).sort((a, b) => b.totalTokens - a.totalTokens),
    tools: Array.from(toolMap.values()).sort((a, b) => b.callCount - a.callCount),
    skills: Array.from(skillMap.values()).sort((a, b) => b.triggerCount - a.triggerCount),
    systemPrompts: Array.from(promptMap.values()).sort((a, b) => b.usageCount - a.usageCount),
    timeSeries: timeSeriesBuckets,
  };
}

/**
 * Export analytics as JSON string
 */
export function exportAnalyticsJson(analytics: AggregatedAnalytics): string {
  return JSON.stringify(analytics, null, 2);
}

/**
 * Export analytics as CSV format
 */
export function exportAnalyticsCsv(analytics: AggregatedAnalytics): string {
  let csv = 'Category,Identifier,Tokens,Cost ($),Requests,Avg Latency (ms)\n';
  analytics.models.forEach((m) => {
    csv += `Model,${m.provider}/${m.modelId},${m.totalTokens},${m.estimatedCost.toFixed(4)},${m.requestCount},${m.avgResponseTimeMs}\n`;
  });
  analytics.tools.forEach((t) => {
    csv += `Tool,${t.toolName},0,0.0000,${t.callCount},${t.avgDurationMs}\n`;
  });
  return csv;
}
