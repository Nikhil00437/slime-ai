"use client";

/**
 * @author: @kokonutui
 * @description: AI Text Loading - Context-aware loading animation with dynamic LLM state presets
 * @version: 1.1.0
 * @date: 2026-07-23
 * @license: MIT
 * @website: https://kokonutui.com
 * @github: https://github.com/kokonut-labs/kokonutui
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
    "Thinking...",
    "Processing...",
    "Analyzing...",
    "Formulating response...",
    "Almost ready...",
  ],
};

const sizeClasses: Record<string, string> = {
  sm: "text-xs font-semibold",
  md: "text-base font-bold",
  lg: "text-2xl font-bold",
  xl: "text-3xl font-bold",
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
        "flex items-center justify-center",
        compact ? "" : "p-6 md:p-8"
      )}
    >
      <motion.div
        animate={{ opacity: 1 }}
        className={cn("relative", compact ? "" : "w-full px-4 py-2 flex justify-center")}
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
              "flex min-w-max justify-center whitespace-nowrap bg-[length:200%_100%] bg-gradient-to-r from-neutral-950 via-neutral-400 to-neutral-950 bg-clip-text text-transparent dark:from-white dark:via-neutral-600 dark:to-white",
              sizeClasses[effectiveSize],
              className
            )}
            exit={{ opacity: 0, y: -16 }}
            initial={{ opacity: 0, y: 16 }}
            key={`${effectiveTexts.join('-')}-${currentTextIndex}`}
            transition={{
              opacity: { duration: 0.5, ease: "easeInOut" },
              y: { duration: 0.5, ease: "easeOut" },
              backgroundPosition: {
                duration: 4.5,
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