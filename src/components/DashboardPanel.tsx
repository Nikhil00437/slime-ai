import React, { useState } from 'react';
import { useAnalytics } from '../store/AnalyticsContext';
import { useProviders } from '../store/ProviderContext';
import { TimeRange } from '../lib/analyticsStore';
import {
  BarChart3,
  TrendingUp,
  DollarSign,
  Cpu,
  Wrench,
  Zap,
  RefreshCw,
  Download,
  Clock,
  UserCheck,
  Sparkles,
  Activity,
  Layers,
} from 'lucide-react';
import {
  SmoothLineChart,
  VelocityGauge,
  DonutBreakdown,
  GRAPH_COLORS,
} from './dashboard/Visualizer120fps';
import { ModelUsageCard } from './dashboard/ModelUsageCard';
import { ToolAnalyticsTable } from './dashboard/ToolAnalyticsTable';
import { formatCost, formatTokenCount } from '../api/pricing';
import { SlimeQuestCard } from './SlimeQuestCard';

export const DashboardPanel: React.FC = () => {
  const {
    timeRange,
    setTimeRange,
    selectedProvider,
    setSelectedProvider,
    analytics,
    refreshAnalytics,
    exportJson,
    exportCsv,
  } = useAnalytics();
  const { providers } = useProviders();

  const [activeTab, setActiveTab] = useState<'overview' | 'models' | 'tools' | 'prompts'>('overview');

  const maxTokensAllModels = Math.max(...analytics.models.map((m) => m.totalTokens), 1);

  // Filter models with totalTokens > 0
  const activeModels = analytics.models.filter((m) => m.totalTokens > 0);
  const TOP_COUNT = 6;
  const topModels = activeModels.slice(0, TOP_COUNT);
  const otherModels = activeModels.slice(TOP_COUNT);
  const otherTokens = otherModels.reduce((sum, m) => sum + m.totalTokens, 0);

  // Slices for Donut Chart
  const donutSlices = [
    ...topModels.map((m, idx) => ({
      label: `${m.provider}/${m.modelId}`,
      value: m.totalTokens,
      color: GRAPH_COLORS[idx % GRAPH_COLORS.length],
    })),
    ...(otherTokens > 0
      ? [
          {
            label: `Others (${otherModels.length} models)`,
            value: otherTokens,
            color: '#64748b',
          },
        ]
      : []),
  ];

  return (
    <div className="flex flex-col h-full bg-dark-900 text-dark-100 p-6 overflow-y-auto space-y-6">
      {/* Header Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-dark-800">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 shadow-lg shadow-emerald-500/5">
            <Activity className="w-6 h-6 animate-pulse" />
          </div>
          <div>
            <h1 className="text-xl font-black tracking-tight text-white flex items-center gap-2">
              Usage & Analytics Dashboard
              <span className="px-2 py-0.5 text-[10px] font-bold bg-emerald-500/20 text-emerald-400 rounded-full border border-emerald-500/30">
                120 FPS Real-time
              </span>
            </h1>
            <p className="text-xs text-dark-400">
              Monitor AI models, tool executions, system prompts, and token burn velocity
            </p>
          </div>
        </div>

        {/* Filter Controls & Actions */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Time Range Selector */}
          <div className="flex bg-dark-800 p-1 rounded-xl border border-dark-700">
            {(['24h', '7d', '30d', 'all'] as TimeRange[]).map((r) => (
              <button
                key={r}
                onClick={() => setTimeRange(r)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold uppercase tracking-wider transition-all ${
                  timeRange === r
                    ? 'bg-emerald-500 text-slate-950 shadow-md font-bold'
                    : 'text-dark-400 hover:text-white'
                }`}
              >
                {r}
              </button>
            ))}
          </div>

          {/* Provider Filter */}
          <div className="flex items-center gap-1.5 bg-dark-800 p-1 rounded-xl border border-dark-700 max-w-64 overflow-x-auto">
            {['all', ...providers.map((p) => p.name)].map((name) => (
              <button
                key={name}
                onClick={() => setSelectedProvider(name)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
                  selectedProvider === name
                    ? 'bg-emerald-500 text-slate-950 shadow-md font-bold'
                    : 'text-dark-400 hover:text-white'
                }`}
                title={name === 'all' ? 'All providers' : `Filter by ${name}`}
              >
                {name}
              </button>
            ))}
          </div>

          {/* Refresh Action */}
          <button
            onClick={refreshAnalytics}
            className="p-2 bg-dark-800 hover:bg-dark-700 text-dark-300 hover:text-white rounded-xl border border-dark-700 transition-colors"
            title="Refresh Data"
          >
            <RefreshCw className="w-4 h-4" />
          </button>

          {/* Export Dropdown */}
          <div className="flex items-center gap-1.5 bg-dark-800 p-1 rounded-xl border border-dark-700">
            <button
              onClick={exportJson}
              className="flex items-center gap-1 px-3 py-1 bg-dark-700 hover:bg-dark-600 text-xs font-semibold text-white rounded-lg transition-colors"
            >
              <Download className="w-3.5 h-3.5" /> JSON
            </button>
            <button
              onClick={exportCsv}
              className="flex items-center gap-1 px-3 py-1 bg-dark-700 hover:bg-dark-600 text-xs font-semibold text-white rounded-lg transition-colors"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
          </div>
        </div>
      </div>

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Total Tokens */}
        <div className="bg-dark-800/60 backdrop-blur-md border border-dark-700/60 rounded-2xl p-5 shadow-lg relative overflow-hidden group">
          <div className="flex items-center justify-between text-dark-400 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Total Tokens</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-white tracking-tight">
            {formatTokenCount(analytics.totalTokens)}
          </div>
          <div className="flex items-center gap-2 mt-2 text-[11px] text-dark-400">
            <span className="text-emerald-400 font-semibold">{formatTokenCount(analytics.totalInputTokens)} In</span>
            <span>•</span>
            <span className="text-cyan-400 font-semibold">{formatTokenCount(analytics.totalOutputTokens)} Out</span>
          </div>
        </div>

        {/* Card 2: Estimated Cost */}
        <div className="bg-dark-800/60 backdrop-blur-md border border-dark-700/60 rounded-2xl p-5 shadow-lg relative overflow-hidden group">
          <div className="flex items-center justify-between text-dark-400 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Est. Financial Cost</span>
            <div className="w-8 h-8 rounded-xl bg-cyan-500/10 text-cyan-400 flex items-center justify-center">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-white tracking-tight">
            {formatCost(analytics.totalCost)}
          </div>
          <div className="mt-2 text-[11px] text-dark-400">
            Across {analytics.totalRequests} API calls
          </div>
        </div>

        {/* Card 3: Tool & Skill Calls */}
        <div className="bg-dark-800/60 backdrop-blur-md border border-dark-700/60 rounded-2xl p-5 shadow-lg relative overflow-hidden group">
          <div className="flex items-center justify-between text-dark-400 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Tool & Skill Executions</span>
            <div className="w-8 h-8 rounded-xl bg-purple-500/10 text-purple-400 flex items-center justify-center">
              <Wrench className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-white tracking-tight">
            {analytics.totalToolCalls}
          </div>
          <div className="mt-2 text-[11px] text-dark-400 flex items-center gap-1.5">
            <span className="text-purple-400 font-semibold">{analytics.tools.length} Tools</span>
            <span>•</span>
            <span className="text-amber-400 font-semibold">{analytics.skills.length} Skills</span>
          </div>
        </div>

        {/* Card 4: Speed & Latency */}
        <div className="bg-dark-800/60 backdrop-blur-md border border-dark-700/60 rounded-2xl p-5 shadow-lg relative overflow-hidden group">
          <div className="flex items-center justify-between text-dark-400 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Avg Speed / Latency</span>
            <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center">
              <Zap className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-white tracking-tight flex items-baseline gap-2">
            {analytics.avgResponseTimeMs} <span className="text-xs font-normal text-dark-400">ms</span>
          </div>
          <div className="mt-2 text-[11px] text-emerald-400 font-semibold">
            <span className="flex items-center gap-1"><Zap size={12} aria-hidden="true" /> {analytics.avgTokensPerSec} tok/sec throughput</span>
          </div>
        </div>
      </div>

      {/* Navigation Sub-Tabs */}
      <div className="flex border-b border-dark-800 gap-6 text-sm font-semibold">
        {[
          { id: 'overview', label: 'Overview & Velocity', icon: Layers },
          { id: 'models', label: `Models (${analytics.models.length})`, icon: Cpu },
          { id: 'tools', label: `Tools & Skills (${analytics.tools.length})`, icon: Wrench },
          { id: 'prompts', label: `System Prompts (${analytics.systemPrompts.length})`, icon: UserCheck },
        ].map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`pb-3 flex items-center gap-2 border-b-2 transition-all ${
                activeTab === tab.id
                  ? 'border-emerald-500 text-emerald-400'
                  : 'border-transparent text-dark-400 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Overview & Velocity */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* Slime RPG Progression Hub */}
          <SlimeQuestCard />

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Time Series Token Line Chart */}
            <div className="lg:col-span-2 bg-dark-800/60 backdrop-blur-md border border-dark-700/60 rounded-2xl p-6 shadow-xl">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-base font-bold text-white">Token Burn Timeline</h3>
                  <p className="text-xs text-dark-400">Temporal breakdown of token consumption across requests</p>
                </div>
                <span className="px-2.5 py-1 text-xs font-semibold bg-emerald-500/10 text-emerald-400 rounded-full border border-emerald-500/20">
                  Spline Interpolated
                </span>
              </div>
              <SmoothLineChart data={analytics.timeSeries} metricKey="tokens" height={220} />
            </div>

            {/* Velocity Gauge */}
            <div className="bg-dark-800/60 backdrop-blur-md border border-dark-700/60 rounded-2xl p-6 shadow-xl flex flex-col justify-between">
              <div>
                <h3 className="text-base font-bold text-white mb-1">Live Token Velocity</h3>
                <p className="text-xs text-dark-400 mb-4">Real-time throughput performance</p>
              </div>
              <VelocityGauge value={analytics.avgTokensPerSec} maxValue={150} unit="tok/s" label="Average Output Speed" />
            </div>
          </div>

          {/* Model Breakdown Donut */}
          <div className="bg-dark-800/60 backdrop-blur-md border border-dark-700/60 rounded-2xl p-6 shadow-xl">
            <h3 className="text-base font-bold text-white mb-1">Model Token Distribution</h3>
            <p className="text-xs text-dark-400 mb-4">Proportional token consumption share per AI model</p>
            <DonutBreakdown slices={donutSlices} centerLabel="Total Tokens" centerValue={formatTokenCount(analytics.totalTokens)} />
          </div>
        </div>
      )}

      {/* Tab 2: Models & Cost */}
      {activeTab === 'models' && (
        <div className="space-y-6">
          {analytics.models.length === 0 ? (
            <div className="text-center py-12 text-dark-400 bg-dark-800/40 rounded-2xl border border-dark-700/40">
              No model usage registered in selected time frame.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {analytics.models.map((model) => (
                <ModelUsageCard key={`${model.provider}:${model.modelId}`} model={model} maxTokensAllModels={maxTokensAllModels} />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Tools & Skills */}
      {activeTab === 'tools' && (
        <div className="space-y-6">
          <ToolAnalyticsTable tools={analytics.tools} skills={analytics.skills} />
        </div>
      )}

      {/* Tab 4: System Prompts & Personas */}
      {activeTab === 'prompts' && (
        <div className="space-y-6">
          <div className="bg-dark-800/60 backdrop-blur-md border border-dark-700/60 rounded-2xl p-6 shadow-xl">
            <h3 className="text-base font-bold text-white mb-1">System Prompt & Persona Utilization</h3>
            <p className="text-xs text-dark-400 mb-6">Breakdown of system prompts, token overhead, and active AI personas</p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {analytics.systemPrompts.map((sp) => (
                <div
                  key={sp.personaId}
                  className="bg-dark-900/80 border border-dark-700/60 rounded-xl p-4 flex flex-col justify-between hover:border-purple-500/40 transition-colors"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <h4 className="text-sm font-bold text-white">{sp.personaName}</h4>
                      <span className="text-[11px] font-mono text-purple-400">{sp.personaId}</span>
                    </div>
                    <span className="px-2 py-1 text-xs font-bold bg-purple-500/10 text-purple-400 rounded-lg">
                      {sp.usageCount} sessions
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 mt-4 pt-3 border-t border-dark-800 text-xs">
                    <div>
                      <span className="text-dark-400">Tokens Overhead:</span>
                      <div className="font-bold text-white">{formatTokenCount(sp.totalTokens)}</div>
                    </div>
                    <div>
                      <span className="text-dark-400">Avg Length:</span>
                      <div className="font-bold text-white">{sp.avgPromptLength} chars</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
