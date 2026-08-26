/**
 * ToolLevelCard - Displays tool level progression with Cyber-Bio Game Telemetry
 * Phase 4: Tool Leveling UI
 */

import React, { useState } from 'react';
import { ToolLevel, getToolNextLevelThreshold, TOOL_RANK_META } from '../types';
import { ThumbsUp, ThumbsDown, TrendingUp, Clock, Sparkles } from 'lucide-react';
import { RankIcon } from './Icon';
import { slimeAudio } from '../utils/slimeAudio';

interface ToolLevelCardProps {
  toolId: string;
  toolName: string;
  level: ToolLevel;
  onThumbsUp?: () => void;
  onThumbsDown?: () => void;
  compact?: boolean;
}

export const ToolLevelCard: React.FC<ToolLevelCardProps> = ({
  toolId,
  toolName,
  level,
  onThumbsUp,
  onThumbsDown,
  compact = false,
}) => {
  const [xpFloater, setXpFloater] = useState<string | null>(null);
  const meta = TOOL_RANK_META[level.rank];
  const nextThreshold = getToolNextLevelThreshold(level.level);
  const progress = level.totalCalls > 0 
    ? Math.min(100, (level.totalCalls / nextThreshold) * 100)
    : 0;

  const successRate = level.totalCalls > 0
    ? Math.round((level.successfulCalls / level.totalCalls) * 100)
    : 0;

  const handleThumbsUpClick = () => {
    slimeAudio.playSuccess();
    setXpFloater('+10 Mastery XP');
    setTimeout(() => setXpFloater(null), 1500);
    onThumbsUp?.();
  };

  const handleThumbsDownClick = () => {
    slimeAudio.playPop();
    onThumbsDown?.();
  };

  if (compact) {
    return (
      <div
        className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-dark-800/80 bg-dark-900/60 backdrop-blur-sm h-fit self-start transition-all hover:border-dark-700 shadow-sm"
        style={{
          boxShadow: '0 0 8px 0 rgba(34, 197, 94, 0.10)',
        }}
      >
        <RankIcon rank={level.rank} size={16} label={meta.label} />
        <span className="font-semibold text-xs text-dark-100" style={{ color: meta.color }}>
          {toolName}
        </span>
        <span className="text-[11px] font-mono text-dark-400">
          Lv.{level.level}
        </span>
      </div>
    );
  }

  return (
    <div
      className="relative p-4 rounded-xl border border-dark-800/80 bg-dark-900/70 backdrop-blur-sm transition-all duration-200 hover:border-dark-700 shadow-sm font-sans"
      style={{
        boxShadow: '0 0 8px 0 rgba(34, 197, 94, 0.10)',
      }}
    >
      {/* Floating XP Gain Badge on feedback */}
      {xpFloater && (
        <div className="absolute -top-3 right-4 z-20 px-2 py-0.5 rounded-full bg-slime-500 text-dark-950 text-[10px] font-mono font-bold shadow-md animate-bounce">
          {xpFloater}
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-2 rounded-lg bg-dark-800/80 border border-dark-700/60 shrink-0">
            <RankIcon rank={level.rank} size={16} label={meta.label} />
          </div>
          <div className="min-w-0">
            <span className="font-semibold text-sm text-dark-100 truncate block" style={{ color: meta.color }}>
              {toolName}
            </span>
            <div className="flex items-center gap-2 mt-0.5">
              <span
                className="text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider font-mono"
                style={{
                  backgroundColor: `${meta.color}20`,
                  color: meta.color,
                  border: `1px solid ${meta.color}40`,
                }}
              >
                {meta.label}
              </span>
              <span className="text-xs text-dark-400 font-mono">
                Level {level.level}
              </span>
            </div>
          </div>
        </div>

        {/* Stats */}
        <div className="flex gap-2 text-xs text-dark-400 shrink-0 font-mono">
          <div className="text-center px-2 py-1 bg-dark-950/60 rounded-lg border border-dark-800/60">
            <div className="font-bold text-sm text-dark-100">{level.totalCalls}</div>
            <div className="text-[10px] text-dark-500 uppercase">calls</div>
          </div>
          <div className="text-center px-2 py-1 bg-dark-950/60 rounded-lg border border-dark-800/60">
            <div className="font-bold text-sm text-slime-400">{successRate}%</div>
            <div className="text-[10px] text-dark-500 uppercase">success</div>
          </div>
        </div>
      </div>

      {/* Progress bar */}
      <div className="mb-3">
        <div className="flex justify-between items-center mb-1.5 text-xs">
          <span className="flex items-center gap-1.5 text-dark-400 font-medium text-[11px]">
            <TrendingUp size={12} className="text-slime-400" />
            Progress to Lv.{level.level + 1}
          </span>
          <span className="text-dark-500 font-mono text-[11px]">
            {level.totalCalls} / {nextThreshold} calls
          </span>
        </div>
        <div className="relative w-full h-1.5 bg-dark-800 rounded-full overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-500 bg-gradient-to-r from-slime-600 via-slime-400 to-cyan-400"
            style={{
              width: `${progress}%`,
            }}
          />
        </div>
      </div>

      {/* Mastery points & Actions */}
      <div className="flex items-center justify-between pt-2.5 border-t border-dark-800/80 text-xs">
        <div className="flex items-center gap-1.5 text-[11px] text-dark-400 font-mono">
          <span className="font-semibold text-slime-400" style={{ color: meta.color }}>
            {level.masteryPoints}
          </span>
          <span>mastery points</span>
        </div>

        {/* Last used */}
        {level.lastUsed && (
          <div className="flex items-center gap-1 text-[11px] text-dark-500 font-mono">
            <Clock size={11} />
            <span>{new Date(level.lastUsed).toLocaleDateString()}</span>
          </div>
        )}

        {/* Thumbs buttons */}
        {(onThumbsUp || onThumbsDown) && (
          <div className="flex items-center gap-1.5">
            {onThumbsUp && (
              <button
                type="button"
                onClick={handleThumbsUpClick}
                className="flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-slime-500/10 hover:bg-slime-500/20 text-slime-400 border border-slime-500/30 transition-all btn-press cursor-pointer"
                title="Thumbs up tool"
              >
                <ThumbsUp size={11} />
                <span>{level.thumbsUp}</span>
              </button>
            )}
            {onThumbsDown && (
              <button
                type="button"
                onClick={handleThumbsDownClick}
                className="flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/30 transition-all btn-press cursor-pointer"
                title="Thumbs down tool"
              >
                <ThumbsDown size={11} />
                <span>{level.thumbsDown}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default ToolLevelCard;