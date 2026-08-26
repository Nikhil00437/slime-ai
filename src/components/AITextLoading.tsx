"use client";

/**
 * @description: AI Text Loading - Context-aware loading animation with dynamic LLM state presets and organic Slime Indicator
 */

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState, useMemo } from "react";
import { cn } from "@/lib/utils";

export type AITextLoadingMode = 'thinking' | 'processing' | 'coding' | 'search' | 'generating';

export interface AITextLoadingProps {
  /** Explicit list of texts to cycle through */
  texts?: string[];
  /** Mode or state representing what the LLM is doing */
  mode?: AITextLoadingMode;
  /** Active block type from sidebar state machine */
  activeBlock?: 'thinking' | 'processing' | 'coding' | null;
  /** Additional CSS class names */
  className?: string;
  /** Interval in ms between text changes (default: 2500 for a calmer, smoother pace) */
  interval?: number;
  /** Size variant: 'sm' | 'md' | 'lg' | 'xl' */
  size?: "sm" | "md" | "lg" | "xl";
  /** If true, removes outer padding and centering for inline use */
  compact?: boolean;
}

const PRESET_TEXTS: Record<AITextLoadingMode, string[]> = {
  thinking: [
    "Thinking deeply...",
    "Analyzing request...",
    "Reasoning through context...",
    "Evaluating possibilities...",
    "Structuring thoughts...",
  ],
  processing: [
    "Processing task...",
    "Executing pipeline...",
    "Retrieving context...",
    "Analyzing data...",
    "Synthesizing results...",
  ],
  coding: [
    "Generating code...",
    "Writing algorithms...",
    "Structuring syntax...",
    "Formatting code block...",
    "Finalizing logic...",
  ],
  search: [
    "Searching knowledge...",
    "Gathering sources...",
    "Analyzing web results...",
    "Extracting relevant info...",
    "Synthesizing findings...",
  ],
  generating: [
    "Synthesizing slime stream...",
    "Processing...",
    "Formulating response...",
    "Crystallizing thought...",
    "Almost ready...",
  ],
};

const sizeClasses: Record<string, string> = {
  sm: "text-xs font-semibold",
  md: "text-base font-bold",
  lg: "text-xl font-bold font-display",
  xl: "text-2xl font-bold font-display",
};

export default function AITextLoading({
  texts,
  mode,
  activeBlock,
  className,
  interval = 2500,
  size,
  compact = false,
}: AITextLoadingProps) {
  const [currentTextIndex, setCurrentTextIndex] = useState(0);
  const effectiveSize = size || (compact ? "sm" : "xl");

  // Determine effective text set based on activeBlock, mode, or fallback
  const effectiveTexts = useMemo(() => {
    if (texts && texts.length > 0) return texts;
    if (activeBlock && PRESET_TEXTS[activeBlock]) return PRESET_TEXTS[activeBlock];
    if (mode && PRESET_TEXTS[mode]) return PRESET_TEXTS[mode];
    return PRESET_TEXTS.generating;
  }, [texts, mode, activeBlock]);

  // Reset index when text set changes
  useEffect(() => {
    setCurrentTextIndex(0);
  }, [effectiveTexts]);

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTextIndex((prevIndex) => (prevIndex + 1) % effectiveTexts.length);
    }, interval);

    return () => clearInterval(timer);
  }, [interval, effectiveTexts.length]);

  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3",
        compact ? "" : "p-6 md:p-8"
      )}
    >
      {/* Mini animated squishy slime blob */}
      <div className="relative flex items-center justify-center">
        <svg
          width={compact ? "24" : "38"}
          height={compact ? "20" : "32"}
          viewBox="0 0 100 85"
          className="animate-bounce"
          style={{ animationDuration: '1.2s' }}
        >
          <defs>
            <linearGradient id="aiLoadingSlimeGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#4ade80" />
              <stop offset="60%" stopColor="#22c55e" />
              <stop offset="100%" stopColor="#15803d" />
            </linearGradient>
          </defs>
          <path
            d="M 15,72 C 8,50 18,12 50,12 C 82,12 92,50 85,72 C 80,82 20,82 15,72 Z"
            fill="url(#aiLoadingSlimeGrad)"
            stroke="#16a34a"
            strokeWidth="3"
          />
          <ellipse cx="36" cy="28" rx="12" ry="6" fill="#ffffff" opacity="0.6" transform="rotate(-18 36 28)" />
          {/* Eyes */}
          <circle cx="38" cy="46" r="5" fill="#020617" />
          <circle cx="36.5" cy="44" r="2" fill="#ffffff" />
          <circle cx="62" cy="46" r="5" fill="#020617" />
          <circle cx="60.5" cy="44" r="2" fill="#ffffff" />
          {/* Thinking mouth */}
          <ellipse cx="50" cy="56" rx="3.5" ry="4" fill="#020617" />
        </svg>
        <div className="absolute -inset-2 bg-slime-500/20 rounded-full blur-md pointer-events-none" />
      </div>

      <motion.div
        animate={{ opacity: 1 }}
        className={cn("relative", compact ? "" : "w-full px-4 flex justify-center")}
        initial={{ opacity: 0 }}
        transition={{ duration: 0.5 }}
      >
        <AnimatePresence mode="wait">
          <motion.div
            animate={{
              opacity: 1,
              y: 0,
              backgroundPosition: ["200% center", "-200% center"],
            }}
            className={cn(
              "flex min-w-max justify-center whitespace-nowrap bg-[length:200%_100%] bg-gradient-to-r from-dark-100 via-slime-400 to-dark-100 bg-clip-text text-transparent",
              sizeClasses[effectiveSize],
              className
            )}
            exit={{ opacity: 0, y: -12 }}
            initial={{ opacity: 0, y: 12 }}
            key={`${effectiveTexts.join('-')}-${currentTextIndex}`}
            transition={{
              opacity: { duration: 0.4, ease: "easeInOut" },
              y: { duration: 0.4, ease: "easeOut" },
              backgroundPosition: {
                duration: 4,
                ease: "linear",
                repeat: Number.POSITIVE_INFINITY,
              },
            }}
          >
            {effectiveTexts[currentTextIndex]}
          </motion.div>
        </AnimatePresence>
      </motion.div>
    </div>
  );
}