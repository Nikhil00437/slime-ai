/**
 * Personality Selector - Rotating lineup of AI personas
 * Shows above the message input with Slime Game Theme accents
 */

import React, { useState } from 'react';
import { Sparkles, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { PERSONALITY_PRESETS, Personality } from '../types';
import { PersonalityIcon } from './Icon';
import { slimeAudio } from '../utils/slimeAudio';

interface PersonalitySelectorProps {
  activePersonalityId: string | null;
  onPersonalitySelect: (personalityId: string | null) => void;
  compact?: boolean;
}

export const PersonalitySelector: React.FC<PersonalitySelectorProps> = ({
  activePersonalityId,
  onPersonalitySelect,
  compact = false,
}) => {
  const [scrollIndex, setScrollIndex] = useState(0);
  const maxVisible = compact ? 3 : 6;

  const displayPersonalities = PERSONALITY_PRESETS.filter(p => p.enabled);
  const visiblePersonalities = displayPersonalities.slice(scrollIndex, scrollIndex + maxVisible);
  const canScrollLeft = scrollIndex > 0;
  const canScrollRight = scrollIndex + maxVisible < displayPersonalities.length;

  const handleScroll = (direction: 'left' | 'right') => {
    slimeAudio.playPop();
    if (direction === 'left') {
      setScrollIndex(Math.max(0, scrollIndex - 1));
    } else {
      setScrollIndex(Math.min(displayPersonalities.length - maxVisible, scrollIndex + 1));
    }
  };

  const handlePersonalityClick = (personality: Personality) => {
    slimeAudio.playPop();
    if (activePersonalityId === personality.id) {
      onPersonalitySelect(null);
    } else {
      onPersonalitySelect(personality.id);
    }
  };

  if (displayPersonalities.length === 0) return null;

  return (
    <div className={`flex items-center gap-1.5 ${
      compact 
        ? 'bg-transparent border-none p-0' 
        : 'px-3 py-1.5 bg-dark-900/80 border-b border-dark-800/80 backdrop-blur-md'
    }`}>
      {/* Label */}
      {!compact && (
        <div className="flex items-center gap-1.5 px-1.5 text-xs text-dark-400 shrink-0 font-mono">
          <Sparkles size={12} className="text-slime-400" />
          <span className="hidden sm:inline font-semibold">PERSONAS</span>
        </div>
      )}

      {/* Scroll left */}
      {canScrollLeft && (
        <button
          type="button"
          onClick={() => handleScroll('left')}
          className="p-1 text-dark-400 hover:text-dark-200 hover:bg-dark-800 rounded transition-colors shrink-0 cursor-pointer"
          title="Scroll left"
        >
          <ChevronLeft size={14} />
        </button>
      )}

      {/* Personality icons */}
      <div className="flex items-center gap-1.5 flex-1 justify-start overflow-x-auto scrollbar-hide max-w-[280px] sm:max-w-xs">
        {visiblePersonalities.map((personality) => {
          const isActive = activePersonalityId === personality.id;

          return (
            <button
              key={personality.id}
              type="button"
              onClick={() => handlePersonalityClick(personality)}
              className={`
                relative group flex items-center gap-1.5 px-2.5 py-1 rounded-lg
                transition-all duration-150 cursor-pointer shrink-0 btn-slime-tactile
                ${isActive
                  ? 'bg-slime-500/20 border border-slime-500/40 text-slime-300 shadow-sm'
                  : 'bg-dark-800/50 border border-dark-700/50 hover:bg-dark-700/60 hover:border-dark-600 text-dark-300'
                }
              `}
              title={personality.name}
            >
              {/* Icon */}
              <span className={`text-sm ${isActive ? '' : 'opacity-75 group-hover:opacity-100'}`}>
                <PersonalityIcon id={personality.id} size={16} />
              </span>

              {/* Name - show when not compact, or when active in compact mode */}
              {(!compact || isActive) && (
                <span className="text-xs font-medium group-hover:text-dark-100">
                  {personality.name}
                </span>
              )}

              {/* Active indicator */}
              {isActive && !compact && (
                <div className="absolute -top-1 -right-1 w-2 h-2 bg-slime-400 rounded-full animate-pulse" />
              )}
            </button>
          );
        })}
      </div>

      {/* Scroll right */}
      {canScrollRight && (
        <button
          type="button"
          onClick={() => handleScroll('right')}
          className="p-1 text-dark-400 hover:text-dark-200 hover:bg-dark-800 rounded transition-colors shrink-0 cursor-pointer"
          title="Scroll right"
        >
          <ChevronRight size={14} />
        </button>
      )}

      {/* Active personality indicator - only if not compact */}
      {activePersonalityId && !compact && (
        <div className="ml-2 flex items-center gap-1.5 px-2.5 py-1 bg-slime-500/10 border border-slime-500/30 rounded-lg shrink-0">
          <span className="text-xs">
            {activePersonalityId && <PersonalityIcon id={activePersonalityId} size={14} />}
          </span>
          <span className="text-xs font-semibold text-slime-300 hidden sm:inline">
            {PERSONALITY_PRESETS.find(p => p.id === activePersonalityId)?.name}
          </span>
          <button
            type="button"
            onClick={() => {
              slimeAudio.playPop();
              onPersonalitySelect(null);
            }}
            className="ml-0.5 p-0.5 hover:bg-slime-500/20 rounded text-slime-400 hover:text-slime-300 cursor-pointer"
            title="Clear personality"
          >
            <X size={10} />
          </button>
        </div>
      )}
    </div>
  );
};

/**
 * Get personality by ID
 */
export function getPersonalityById(id: string): Personality | undefined {
  return PERSONALITY_PRESETS.find(p => p.id === id);
}

export default PersonalitySelector;