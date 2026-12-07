import React, { useState, useEffect, useCallback } from 'react';
import { slimeAudio } from '../utils/slimeAudio';
import { useSlimeLevel, useSelectedSkin } from '../utils/slimeProgress';
import { Sparkles, Heart, Zap, Award, Volume2, VolumeX } from 'lucide-react';

export type SlimeMood = 'idle' | 'thinking' | 'coding' | 'processing' | 'celebrating' | 'sleeping' | 'glitch';

export interface SlimeSkin {
  id: string;
  name: string;
  primaryColor: string;
  secondaryColor: string;
  glowColor: string;
  borderColor: string;
}

export const SLIME_SKINS: Record<string, SlimeSkin> = {
  emerald: {
    id: 'emerald',
    name: 'Bio-Emerald',
    primaryColor: 'var(--slime-500, #22c55e)',
    secondaryColor: 'var(--slime-400, #4ade80)',
    glowColor: 'rgba(var(--accent-rgb, 34, 197, 94), 0.25)',
    borderColor: 'var(--slime-700, #15803d)',
  },
  cyan: {
    id: 'cyan',
    name: 'Cyber-Cyan',
    primaryColor: '#06b6d4',
    secondaryColor: '#38bdf8',
    glowColor: 'rgba(6, 182, 212, 0.25)',
    borderColor: '#0e7490',
  },
  amethyst: {
    id: 'amethyst',
    name: 'Royal Void',
    primaryColor: '#a855f7',
    secondaryColor: '#c084fc',
    glowColor: 'rgba(168, 85, 247, 0.25)',
    borderColor: '#7e22ce',
  },
  gold: {
    id: 'gold',
    name: 'Solar Jelly',
    primaryColor: '#eab308',
    secondaryColor: '#fde047',
    glowColor: 'rgba(234, 179, 8, 0.25)',
    borderColor: '#a16207',
  },
  quantum: {
    id: 'quantum',
    name: 'Quantum Sheen',
    primaryColor: '#2dd4bf',
    secondaryColor: '#99f6e4',
    glowColor: 'rgba(45, 212, 191, 0.25)',
    borderColor: '#0f766e',
  },
};

export type SlimeBubblePlacement = 'top' | 'bottom' | 'right' | 'left' | 'auto';

interface SlimeCompanionProps {
  mood?: SlimeMood;
  size?: 'sm' | 'md' | 'lg';
  showStatusCard?: boolean;
  activeSkin?: string;
  onSkinChange?: (skinId: string) => void;
  xpLevel?: number;
  bubblePlacement?: SlimeBubblePlacement;
  className?: string;
}
const QUOTES_BY_MOOD: Record<SlimeMood, string[]> = {
  idle: [
    "Slime Core Online & Ready!",
    "Vault memory crystallized.",
    "Ready to synthesize intelligence.",
    "Bloop! Click me to squish.",
  ],
  thinking: [
    "Formulating neural pathways...",
    "Simulating possibilities in slime-space...",
    "Analyzing deep context...",
  ],
  coding: [
    "Synthesizing high-density code...",
    "Optimizing algorithmic fluid...",
    "Baking clean logic into the vault...",
  ],
  processing: [
    "Executing bio-pipeline...",
    "Streaming tokens at hyper-speed...",
  ],
  celebrating: [
    "Task synthesized flawlessly! +XP",
    "Level up achieved! High bio-resonance!",
    "Vault mastery increased! Bloop!",
  ],
  sleeping: [
    "Resting in low-power bio-stasis...",
    "Zzz... (Ollama idle)",
  ],
  glitch: [
    "Signal corrupted! Re-routing synapses...",
    "Bzzt! The stream broke somewhere.",
    "Error detected. Squish to comfort me.",
  ],
};

export const SlimeCompanion: React.FC<SlimeCompanionProps> = ({
  mood = 'idle',
  size = 'md',
  showStatusCard = false,
  activeSkin: activeSkinProp,
  onSkinChange,
  xpLevel: xpLevelProp,
  bubblePlacement = 'auto',
  className = '',
}) => {
  // When no explicit level/skin is passed, mirror the shared persisted
  // progression (fresh installs show Lv.1, not an arbitrary constant).
  const liveLevel = useSlimeLevel();
  const xpLevel = xpLevelProp ?? liveLevel;
  const liveSkin = useSelectedSkin();
  const activeSkin = activeSkinProp ?? liveSkin;
  const containerRef = React.useRef<HTMLDivElement>(null);
  const quoteTimerRef = React.useRef<NodeJS.Timeout | null>(null);
  const squishTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const blinkTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isSquishing, setIsSquishing] = useState(false);
  const [isBlinking, setIsBlinking] = useState(false);
  const [activeQuote, setActiveQuote] = useState<string | null>(null);
  const [isHovered, setIsHovered] = useState(false);
  const [happiness, setHappiness] = useState(85);
  const [resolvedPlacement, setResolvedPlacement] = useState<'top' | 'bottom' | 'right' | 'left'>('top');

  const skin = SLIME_SKINS[activeSkin] || SLIME_SKINS.emerald;

  // Natural blinking effect
  useEffect(() => {
    const blinkInterval = setInterval(() => {
      setIsBlinking(true);
      if (blinkTimerRef.current) clearTimeout(blinkTimerRef.current);
      blinkTimerRef.current = setTimeout(() => {
        blinkTimerRef.current = null;
        setIsBlinking(false);
      }, 180);
    }, 3600 + Math.random() * 2000);

    return () => {
      clearInterval(blinkInterval);
      if (blinkTimerRef.current) {
        clearTimeout(blinkTimerRef.current);
        blinkTimerRef.current = null;
      }
    };
  }, []);

  // Clear pending click timers when unmounting so a quote/squish can't
  // fire a state update after the mascot leaves the tree.
  useEffect(
    () => () => {
      if (quoteTimerRef.current) {
        clearTimeout(quoteTimerRef.current);
        quoteTimerRef.current = null;
      }
      if (squishTimerRef.current) {
        clearTimeout(squishTimerRef.current);
        squishTimerRef.current = null;
      }
    },
    [],
  );

  // Update resolved bubble placement based on available headroom
  useEffect(() => {
    if (!activeQuote) return;

    if (bubblePlacement && bubblePlacement !== 'auto') {
      setResolvedPlacement(bubblePlacement);
      return;
    }

    if (containerRef.current && typeof window !== 'undefined') {
      const rect = containerRef.current.getBoundingClientRect();
      // If there's less than 65px above the container or it's near the top of the viewport
      if (rect.top < 65) {
        setResolvedPlacement('bottom');
      } else {
        setResolvedPlacement('top');
      }
    } else {
      setResolvedPlacement('top');
    }
  }, [activeQuote, bubblePlacement]);

  // Trigger squish & quote
  const handleSlimeClick = useCallback(() => {
    setIsSquishing(true);
    slimeAudio.playSquish();
    setHappiness(prev => Math.min(100, prev + 5));

    const quotes = QUOTES_BY_MOOD[mood] || QUOTES_BY_MOOD.idle;
    const randomQuote = quotes[Math.floor(Math.random() * quotes.length)];
    setActiveQuote(randomQuote);

    if (quoteTimerRef.current) clearTimeout(quoteTimerRef.current);
    quoteTimerRef.current = setTimeout(() => {
      quoteTimerRef.current = null;
      setActiveQuote(null);
    }, 3200);

    if (squishTimerRef.current) clearTimeout(squishTimerRef.current);
    squishTimerRef.current = setTimeout(() => {
      squishTimerRef.current = null;
      setIsSquishing(false);
    }, 300);
  }, [mood]);

  const sizePixels = {
    sm: { width: 36, height: 32, eyeR: 2.2, mouthW: 6 },
    md: { width: 56, height: 48, eyeR: 3.5, mouthW: 10 },
    lg: { width: 84, height: 72, eyeR: 5.2, mouthW: 15 },
  }[size];

  return (
    <div ref={containerRef} className={`relative flex flex-col items-center select-none ${className}`}>
      {/* Speech Bubble on click / active mood */}
      {activeQuote && (
        <div
          data-testid="slime-dialogue-bubble"
          className={`absolute z-30 px-3 py-1.5 text-xs font-mono font-medium rounded-lg bg-dark-900/95 border text-dark-100 shadow-xl pointer-events-none backdrop-blur-md transition-all duration-200 ${
            resolvedPlacement === 'bottom'
              ? 'top-full mt-2.5 animate-fade-in-down'
              : resolvedPlacement === 'right'
              ? 'left-full ml-3.5 top-1/2 -translate-y-1/2 animate-fade-in-down'
              : resolvedPlacement === 'left'
              ? 'right-full mr-3.5 top-1/2 -translate-y-1/2 animate-fade-in-down'
              : 'bottom-full mb-2.5 animate-fade-in-down'
          } max-w-[260px] sm:max-w-xs text-center leading-relaxed break-words`}
          style={{
            borderColor: skin.primaryColor,
            boxShadow: `0 0 16px ${skin.glowColor}`,
          }}
        >
          {activeQuote}
          {/* Bubble Pointer Arrow */}
          <div
            className={`absolute w-2.5 h-2.5 rotate-45 bg-dark-900 ${
              resolvedPlacement === 'bottom'
                ? '-top-1.5 left-1/2 -translate-x-1/2 border-l border-t'
                : resolvedPlacement === 'right'
                ? '-left-1.5 top-1/2 -translate-y-1/2 border-l border-b'
                : resolvedPlacement === 'left'
                ? '-right-1.5 top-1/2 -translate-y-1/2 border-r border-t'
                : '-bottom-1.5 left-1/2 -translate-x-1/2 border-r border-b'
            }`}
            style={{ borderColor: skin.primaryColor }}
          />
        </div>
      )}

      {/* Main Slime Mascot SVG */}
      <button
        type="button"
        onClick={handleSlimeClick}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        aria-label="Slime AI Companion Mascot"
        className="group relative cursor-pointer focus:outline-none transition-transform active:scale-95"
        style={{
          filter: `drop-shadow(0 0 10px ${skin.glowColor})`,
        }}
      >
        <svg
          width={sizePixels.width}
          height={sizePixels.height}
          viewBox="0 0 100 85"
          className={`transition-all duration-300 ${
            isSquishing ? 'scale-y-75 scale-x-125 translate-y-1' : ''
          } ${mood === 'thinking' ? 'animate-pulse' : ''} ${
            mood === 'celebrating' ? 'animate-bounce' : ''
          }`}
          style={{
            animation: !isSquishing && mood === 'idle' ? 'slimeWobble 4s ease-in-out infinite' : undefined,
          }}
        >
          <defs>
            <linearGradient id={`slimeGrad-${skin.id}`} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor={skin.secondaryColor} />
              <stop offset="70%" stopColor={skin.primaryColor} />
              <stop offset="100%" stopColor={skin.borderColor} />
            </linearGradient>

            {/* Gelatinous core specular highlight */}
            <radialGradient id={`slimeHighlight-${skin.id}`} cx="35%" cy="30%" r="40%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.6" />
              <stop offset="50%" stopColor={skin.secondaryColor} stopOpacity="0.2" />
              <stop offset="100%" stopColor={skin.primaryColor} stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Slime Body Blob */}
          <path
            d={
              isSquishing
                ? "M 10,75 C 5,60 12,25 50,25 C 88,25 95,60 90,75 C 85,85 15,85 10,75 Z"
                : mood === 'sleeping'
                ? "M 12,78 C 8,65 18,40 50,40 C 82,40 92,65 88,78 C 82,85 18,85 12,78 Z"
                : "M 15,72 C 8,50 18,12 50,12 C 82,12 92,50 85,72 C 80,82 20,82 15,72 Z"
            }
            fill={`url(#slimeGrad-${skin.id})`}
            stroke={skin.borderColor}
            strokeWidth="3"
            strokeLinejoin="round"
          />

          {/* Organic Gelatinous Specular Light Blob */}
          <ellipse
            cx="36"
            cy="28"
            rx="14"
            ry="8"
            fill={`url(#slimeHighlight-${skin.id})`}
            transform="rotate(-18 36 28)"
          />
          <circle cx="28" cy="24" r="3.5" fill="#ffffff" opacity="0.75" />

          {/* Crown / Level Badge when Celebrating or High Level */}
          {(mood === 'celebrating' || xpLevel >= 5) && (
            <g transform="translate(38, 2) scale(0.6)">
              <polygon
                points="10,20 0,5 15,10 20,0 25,10 40,5 30,20"
                fill="#fbbf24"
                stroke="#d97706"
                strokeWidth="1.5"
              />
              <circle cx="20" cy="5" r="2" fill="#ef4444" />
            </g>
          )}

          {/* Eyes & Expressions */}
          {mood === 'glitch' ? (
            <g stroke="#0f172a" strokeWidth="2.5" strokeLinecap="round">
              <path d="M 33,41 L 43,51 M 43,41 L 33,51" />
              <path d="M 57,41 L 67,51 M 67,41 L 57,51" />
            </g>
          ) : mood === 'sleeping' ? (
            <g stroke="#0f172a" strokeWidth="2.5" strokeLinecap="round" fill="none">
              <path d="M 32,54 Q 38,58 44,54" />
              <path d="M 56,54 Q 62,58 68,54" />
            </g>
          ) : isBlinking ? (
            <g stroke="#0f172a" strokeWidth="2.5" strokeLinecap="round" fill="none">
              <line x1="33" y1="46" x2="43" y2="46" />
              <line x1="57" y1="46" x2="67" y2="46" />
            </g>
          ) : (
            <g>
              {/* Left Eye */}
              <circle cx="38" cy="45" r={sizePixels.eyeR * 2} fill="#020617" />
              <circle cx="36.5" cy="43" r={sizePixels.eyeR * 0.9} fill="#ffffff" />

              {/* Right Eye */}
              <circle cx="62" cy="45" r={sizePixels.eyeR * 2} fill="#020617" />
              <circle cx="60.5" cy="43" r={sizePixels.eyeR * 0.9} fill="#ffffff" />

              {/* Cute Blush Cheeks */}
              <ellipse cx="28" cy="53" rx="5" ry="3" fill="#f43f5e" opacity="0.35" />
              <ellipse cx="72" cy="53" rx="5" ry="3" fill="#f43f5e" opacity="0.35" />
            </g>
          )}

          {/* Mouth */}
          {mood === 'glitch' ? (
            <path
              d="M 42,58 Q 46,54 50,58 Q 54,62 58,58"
              stroke="#0f172a"
              strokeWidth="2.2"
              strokeLinecap="round"
              fill="none"
            />
          ) : mood === 'sleeping' ? (
            <text x="75" y="32" fill="#94a3b8" fontSize="12" fontFamily="monospace" fontWeight="bold">
              z
            </text>
          ) : mood === 'celebrating' || happiness >= 90 ? (
            <path
              d="M 44,55 Q 50,65 56,55"
              stroke="#020617"
              strokeWidth="2.5"
              strokeLinecap="round"
              fill="#e11d48"
            />
          ) : mood === 'thinking' ? (
            <ellipse cx="50" cy="56" rx="3" ry="4" fill="#020617" />
          ) : (
            <path
              d="M 45,55 Q 50,60 55,55"
              stroke="#020617"
              strokeWidth="2.2"
              strokeLinecap="round"
              fill="none"
            />
          )}
        </svg>

        {/* Ambient pulse ring */}
        <div
          className="absolute -inset-1 rounded-full opacity-20 pointer-events-none transition-opacity group-hover:opacity-40"
          style={{
            background: `radial-gradient(circle, ${skin.primaryColor} 0%, transparent 70%)`,
          }}
        />
      </button>

      {/* Mini status telemetry under companion */}
      {showStatusCard && (
        <div className="mt-2 w-full max-w-[160px] p-2 rounded-lg bg-dark-900/80 border border-dark-800/80 backdrop-blur-sm text-center">
          <div className="flex items-center justify-between text-[10px] font-mono text-dark-400 mb-1">
            <span className="flex items-center gap-1 text-slime-400">
              <Zap size={10} /> Lv.{xpLevel}
            </span>
            <span className="flex items-center gap-1 text-rose-400">
              <Heart size={10} /> {happiness}%
            </span>
          </div>

          {/* Happiness / Bio-Resonance bar */}
          <div className="w-full h-1 bg-dark-800 rounded-full overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{
                width: `${happiness}%`,
                backgroundColor: skin.primaryColor,
              }}
            />
          </div>

          {/* Skin selector mini chips */}
          {onSkinChange && (
            <div className="flex items-center justify-center gap-1.5 mt-2">
              {Object.values(SLIME_SKINS).map(s => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    onSkinChange(s.id);
                    slimeAudio.playPop();
                  }}
                  className={`w-3.5 h-3.5 rounded-full transition-transform ${
                    activeSkin === s.id ? 'scale-125 ring-2 ring-white/50' : 'opacity-70 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: s.primaryColor }}
                  title={s.name}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default SlimeCompanion;
