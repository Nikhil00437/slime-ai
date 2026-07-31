import React from 'react';
import { ModelMetric } from '../../lib/analyticsStore';
import { Cpu, DollarSign, Zap, AlertCircle } from 'lucide-react';
import { formatCost, formatTokenCount } from '../../api/pricing';

interface ModelUsageCardProps {
  model: ModelMetric;
  maxTokensAllModels: number;
}

export const ModelUsageCard: React.FC<ModelUsageCardProps> = ({ model, maxTokensAllModels }) => {
  const percentageOfTotal = maxTokensAllModels > 0 ? (model.totalTokens / maxTokensAllModels) * 100 : 0;
  const inputRatio = model.totalTokens > 0 ? (model.inputTokens / model.totalTokens) * 100 : 50;

  return (
    <div className="bg-dark-800/60 backdrop-blur-md border border-dark-700/60 hover:border-emerald-500/40 transition-all rounded-2xl p-5 shadow-lg flex flex-col justify-between group">
      {/* Header */}
      <div>
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 group-hover:scale-105 transition-transform">
              <Cpu className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-white tracking-wide truncate max-w-[170px]">
                {model.modelId}
              </h4>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-dark-400">
                {model.provider}
              </span>
            </div>
          </div>

          <span className="px-2.5 py-1 text-xs font-bold bg-dark-700/80 text-emerald-400 rounded-full border border-emerald-500/20">
            {formatCost(model.estimatedCost)}
          </span>
        </div>

        {/* Tokens Progress Bar */}
        <div className="space-y-1.5 my-4">
          <div className="flex justify-between text-xs font-medium">
            <span className="text-dark-300">Tokens Consumed</span>
            <span className="text-white font-bold">{formatTokenCount(model.totalTokens)}</span>
          </div>
          
          <div className="w-full h-2.5 bg-dark-900/80 rounded-full overflow-hidden flex">
            <div
              className="h-full bg-emerald-500 transition-all duration-500"
              style={{ width: `${(model.inputTokens / Math.max(model.totalTokens, 1)) * 100}%` }}
              title={`Input: ${model.inputTokens.toLocaleString()}`}
            />
            <div
              className="h-full bg-cyan-400 transition-all duration-500"
              style={{ width: `${(model.outputTokens / Math.max(model.totalTokens, 1)) * 100}%` }}
              title={`Output: ${model.outputTokens.toLocaleString()}`}
            />
          </div>

          <div className="flex justify-between text-[10px] text-dark-400 pt-0.5">
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              In: {formatTokenCount(model.inputTokens)}
            </span>
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
              Out: {formatTokenCount(model.outputTokens)}
            </span>
          </div>
        </div>
      </div>

      {/* Stats Footer */}
      <div className="grid grid-cols-2 gap-2 pt-3 border-t border-dark-700/40 text-xs">
        <div className="flex items-center gap-2 text-dark-300">
          <Zap className="w-3.5 h-3.5 text-amber-400" />
          <span>{model.avgResponseTimeMs} ms avg</span>
        </div>
        <div className="flex items-center justify-end gap-1.5 text-dark-300">
          <span className="text-white font-semibold">{model.requestCount}</span> requests
        </div>
      </div>
    </div>
  );
};
