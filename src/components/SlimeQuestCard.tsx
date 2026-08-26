import React, { useState } from 'react';
import { slimeAudio } from '../utils/slimeAudio';
import {
  EVOLUTION_RANKS,
  addPlayerXp,
  loadPlayerXp,
  saveClaimedQuests,
  useSlimeQuests,
  useSlimeLevel,
  useSelectedSkin,
  setSelectedSkin,
  isSkinUnlocked,
  getSkinUnlockLevel,
} from '../utils/slimeProgress';
import { SLIME_SKINS } from './SlimeCompanion';
import { SlimeDoodle } from './art/SlimeDoodles';
import { Award, CheckCircle2, Circle, Sparkles, ChevronRight, Gift, Lock } from 'lucide-react';

export interface SlimeQuest {
  id: string;
  title: string;
  description: string;
  xpReward: number;
  completed: boolean;
  claimed: boolean;
  progress: number;
  maxProgress: number;
}

export const SlimeQuestCard: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  // Quests track real usage events (memory saved, scrapes, feedback, sends);
  // XP and claims persist across reloads via the shared progress store.
  const quests = useSlimeQuests();
  const [playerXp, setPlayerXp] = useState<number>(() => loadPlayerXp());
  const [justLeveledUp, setJustLeveledUp] = useState(false);
  const level = useSlimeLevel();
  const selectedSkin = useSelectedSkin();

  // Compute current rank
  const currentRank = EVOLUTION_RANKS.find(r => r.level === level) || EVOLUTION_RANKS[EVOLUTION_RANKS.length - 1];
  const nextRank = EVOLUTION_RANKS.find(r => r.level === currentRank.level + 1);
  const xpInLevel = playerXp - currentRank.minXp;
  const xpNeeded = currentRank.maxXp - currentRank.minXp;
  const levelProgress = Math.min(100, Math.round((xpInLevel / xpNeeded) * 100));

  const handleClaimQuest = (questId: string, xpReward: number) => {
    slimeAudio.playLevelUp();
    saveClaimedQuests(
      Object.fromEntries(quests.filter(q => q.claimed || q.id === questId).map(q => [q.id, true])),
    );

    const newXp = addPlayerXp(xpReward);
    setPlayerXp(newXp);

    // Check if level increased
    if (newXp >= currentRank.maxXp && nextRank) {
      setJustLeveledUp(true);
      setTimeout(() => setJustLeveledUp(false), 4000);
    }
  };

  if (compact) {
    return (
      <div className="p-3 rounded-xl bg-dark-900/90 border border-dark-800/90 backdrop-blur-md shadow-sm">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <span className="flex items-center justify-center w-6 h-6 rounded-lg bg-slime-500/20 text-slime-400 text-xs font-mono font-bold border border-slime-500/30">
              Lv.{currentRank.level}
            </span>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-dark-100 truncate">{currentRank.title}</div>
              <div className="text-[10px] text-dark-400 font-mono">{playerXp} / {currentRank.maxXp} XP</div>
            </div>
          </div>
          <Sparkles size={14} className="text-slime-400 animate-pulse" />
        </div>

        {/* Gelatinous XP Fill Bar */}
        <div className="relative w-full h-2 bg-dark-950 rounded-full overflow-hidden border border-dark-800/80">
          <div
            className="h-full rounded-full transition-all duration-700 bg-gradient-to-r from-slime-600 via-slime-400 to-cyan-400"
            style={{ width: `${levelProgress}%` }}
          />
          <div
            className="absolute inset-0 opacity-40 pointer-events-none"
            style={{
              backgroundImage: 'radial-gradient(circle at 50% 50%, rgba(255,255,255,0.8) 1px, transparent 1px)',
              backgroundSize: '8px 8px',
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="relative p-5 rounded-2xl bg-dark-900/90 border border-dark-800/90 backdrop-blur-md overflow-hidden font-sans">
      {/* Level up celebration flash */}
      {justLeveledUp && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-dark-950/90 backdrop-blur-md p-4 animate-in fade-in zoom-in duration-300">
          <SlimeDoodle variant="party" size={72} className="mb-2" />
          <h3 className="text-lg font-bold text-dark-100 font-display">Evolution Milestone!</h3>
          <p className="text-xs text-slime-400 font-mono mt-1">Evolved into {nextRank?.title || currentRank.title}</p>
          <div className="mt-3 px-3 py-1 rounded-full bg-slime-500/20 border border-slime-500/40 text-slime-300 text-xs font-semibold">
            Unlocked: {nextRank?.perk}
          </div>
          {(nextRank ? Object.values(SLIME_SKINS).filter(s => getSkinUnlockLevel(s.id) === nextRank.level) : []).map(s => (
            <div key={s.id} className="mt-2 text-[11px] font-mono text-amber-300">
              New skin unlocked: {s.name}
            </div>
          ))}
        </div>
      )}

      {/* Header: Slime RPG Rank */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <div className="relative">
            <div className="w-10 h-10 rounded-xl bg-slime-500/10 border border-slime-500/30 flex items-center justify-center text-slime-400 font-mono font-bold text-sm shadow-sm">
              Lv.{currentRank.level}
            </div>
            <div className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-cyan-500/20 border border-cyan-400/40 flex items-center justify-center">
              <Sparkles size={8} className="text-cyan-300" />
            </div>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h4 className="text-sm font-bold text-dark-100 font-display">{currentRank.title}</h4>
              <span className="text-[10px] px-1.5 py-0.5 rounded font-mono bg-dark-800 text-dark-400 border border-dark-700">
                Tier {currentRank.level}
              </span>
            </div>
            <p className="text-xs text-dark-400 font-mono mt-0.5">
              Active Perk: <span className="text-slime-400 font-medium">{currentRank.perk}</span>
            </p>
          </div>
        </div>

        <div className="text-right">
          <div className="text-xs font-mono font-bold text-dark-200">
            {playerXp} <span className="text-dark-500">/ {currentRank.maxXp} XP</span>
          </div>
          <div className="text-[10px] text-slime-400 font-mono font-medium mt-0.5">{levelProgress}% Resonated</div>
        </div>
      </div>

      {/* Gelatinous Liquid XP Gauge */}
      <div className="relative w-full h-2.5 bg-dark-950 rounded-full overflow-hidden border border-dark-800 mb-5">
        <div
          className="h-full rounded-full transition-all duration-700 bg-gradient-to-r from-slime-600 via-slime-400 to-cyan-400"
          style={{ width: `${levelProgress}%` }}
        />
      </div>

      {/* Daily Quests List */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between text-xs font-medium text-dark-400 pb-1 border-b border-dark-800/80">
          <span className="flex items-center gap-1.5">
            <Award size={13} className="text-slime-400" /> Bio-Quests
          </span>
          <span className="text-[11px] font-mono text-dark-500">
            {quests.filter(q => q.claimed).length}/{quests.length} Claimed
          </span>
        </div>

        {quests.map(quest => (
          <div
            key={quest.id}
            className={`flex items-center justify-between p-2.5 rounded-xl border transition-all ${
              quest.claimed
                ? 'bg-dark-950/40 border-dark-800/40 opacity-60'
                : quest.completed
                ? 'bg-slime-950/20 border-slime-500/30'
                : 'bg-dark-800/40 border-dark-700/60 hover:border-dark-600'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {quest.claimed ? (
                <CheckCircle2 size={16} className="text-dark-500 shrink-0" />
              ) : quest.completed ? (
                <Sparkles size={16} className="text-slime-400 shrink-0 animate-pulse" />
              ) : (
                <Circle size={16} className="text-dark-500 shrink-0" />
              )}
              <div className="min-w-0">
                <div className="text-xs font-semibold text-dark-100 truncate">{quest.title}</div>
                <div className="text-[11px] text-dark-400 truncate">{quest.description}</div>
              </div>
            </div>

            <div className="shrink-0 ml-2">
              {quest.claimed ? (
                <span className="text-[11px] font-mono text-dark-500">Claimed</span>
              ) : quest.completed ? (
                <button
                  type="button"
                  onClick={() => handleClaimQuest(quest.id, quest.xpReward)}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-mono font-bold bg-slime-500 text-dark-950 hover:bg-slime-400 active:scale-95 transition-all shadow-sm cursor-pointer"
                >
                  <Gift size={12} /> +{quest.xpReward} XP
                </button>
              ) : (
                <span className="text-[11px] font-mono text-dark-400">
                  {quest.progress}/{quest.maxProgress}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Evolution Skins: rank-locked companion palettes */}
      <div className="mt-4 pt-3 border-t border-dark-800/80">
        <div className="flex items-center justify-between text-xs font-medium text-dark-400 mb-2.5">
          <span className="flex items-center gap-1.5">
            <Sparkles size={13} className="text-cyan-400" /> Evolution Skins
          </span>
          <span className="text-[10px] font-mono text-dark-600">unlocks by rank</span>
        </div>
        <div className="grid grid-cols-5 gap-2">
          {Object.values(SLIME_SKINS).map(skin => {
            const unlocked = isSkinUnlocked(skin.id, level);
            const active = selectedSkin === skin.id;
            return (
              <button
                key={skin.id}
                type="button"
                disabled={!unlocked}
                onClick={() => {
                  setSelectedSkin(skin.id);
                  slimeAudio.playPop();
                }}
                title={unlocked ? skin.name : `${skin.name} — unlocks at Lv.${getSkinUnlockLevel(skin.id)}`}
                className={`relative flex flex-col items-center gap-1.5 p-2 rounded-xl border transition-all ${
                  active
                    ? 'border-slime-500/60 bg-slime-500/10'
                    : unlocked
                    ? 'border-dark-700/60 bg-dark-800/40 hover:border-dark-500 cursor-pointer'
                    : 'border-dark-800/60 bg-dark-950/40 cursor-not-allowed'
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-full border ${active ? 'ring-2 ring-slime-400/50' : ''} ${
                    unlocked ? '' : 'opacity-40 grayscale'
                  }`}
                  style={{ backgroundColor: skin.primaryColor, borderColor: skin.borderColor }}
                />
                <span className={`text-[9px] font-mono leading-none ${unlocked ? 'text-dark-300' : 'text-dark-600'}`}>
                  {unlocked ? skin.name.split(' ')[0] : `Lv.${getSkinUnlockLevel(skin.id)}`}
                </span>
                {!unlocked && (
                  <Lock size={10} className="absolute top-1 right-1 text-dark-500" />
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default SlimeQuestCard;
