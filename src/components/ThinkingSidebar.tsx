import React, { useState, useMemo } from 'react';
import { ThinkingBlock } from '../types';
import { MarkdownRenderer } from './MarkdownRenderer';
import { 
  Brain, 
  Copy, 
  Check, 
  ChevronDown, 
  ChevronRight,
  Sparkles,
  Loader2,
} from 'lucide-react';

interface ThinkingSidebarProps {
  content: ThinkingBlock;
  compact?: boolean;
}

interface ParsedThoughtLine {
  id: string;
  rawText: string;
  indent: number;
  isHeader: boolean;
  isBullet: boolean;
}

/**
 * Helper to parse raw thinking text into hierarchical bullet/header items
 */
function parseThinkingLines(rawText: string): ParsedThoughtLine[] {
  if (!rawText) return [];
  const lines = rawText.split('\n');
  const result: ParsedThoughtLine[] = [];

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    // Detect indentation level (tabs or spaces)
    const leadingSpaces = line.search(/\S/);
    const indent = Math.floor(Math.max(0, leadingSpaces) / 2);

    // Check if header pattern: Part 1:, Architecture Level:, Phase 1:, Step 1:, etc.
    const isHeaderPattern = /^(Part\s+\d+|Phase\s+\d+|Step\s+\d+|Architecture\s+Level|Section|Overview|Analysis|Reasoning|Decision|Implementation|Strategy|Plan|Key\s+Points|Conclusion)[:|-]/i.test(trimmed) ||
      /^#{1,6}\s+/.test(trimmed) ||
      /^\*\*[^*]+\*\*/.test(trimmed);

    // Check bullet pattern
    const isBulletPattern = /^[-*•]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed);

    result.push({
      id: `line-${idx}-${trimmed.slice(0, 10)}`,
      rawText: trimmed,
      indent,
      isHeader: isHeaderPattern,
      isBullet: isBulletPattern || !isHeaderPattern,
    });
  });

  return result;
}

export function ThinkingSidebar({ content, compact = false }: ThinkingSidebarProps) {
  const [isExpanded, setIsExpanded] = useState(true);
  const [copied, setCopied] = useState(false);

  const rawText = content.content || '';
  const isStreaming = Boolean(content.isStreaming);

  const lines = useMemo(() => parseThinkingLines(rawText), [rawText]);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(rawText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy thinking content:', err);
    }
  };

  if (!rawText.trim() && !isStreaming) {
    return null;
  }

  return (
    <div className="w-full my-2.5 rounded-2xl border border-dark-700/60 bg-dark-950/80 backdrop-blur-md overflow-hidden transition-all duration-200 shadow-lg shadow-black/40">
      {/* Header bar - Collapsible trigger */}
      <div 
        onClick={() => setIsExpanded(!isExpanded)}
        className="flex items-center justify-between px-4 py-2.5 bg-dark-900/90 border-b border-dark-800/80 cursor-pointer select-none hover:bg-dark-850/90 transition-colors"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {/* Animated Pulsing Circular Thinking Indicator */}
          <div className="relative flex items-center justify-center shrink-0 w-6 h-6 rounded-full bg-purple-500/10 border border-purple-500/30">
            {isStreaming ? (
              <>
                <span className="absolute inset-0 rounded-full bg-purple-500/20 animate-ping" style={{ animationDuration: '2s' }} />
                <Brain className="w-3.5 h-3.5 text-purple-400 animate-pulse shrink-0 relative z-10" />
              </>
            ) : (
              <Brain className="w-3.5 h-3.5 text-purple-400 shrink-0 relative z-10" />
            )}
          </div>

          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-semibold text-purple-300 tracking-wide uppercase font-mono">
              {isStreaming ? 'Thinking...' : 'Thought Process'}
            </span>
            
            {isStreaming && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-medium bg-purple-500/15 text-purple-300 border border-purple-500/30">
                <span className="w-1.5 h-1.5 rounded-full bg-purple-400 animate-pulse" />
                Live Stream
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Copy Button */}
          <button
            type="button"
            onClick={handleCopy}
            className="p-1.5 rounded-lg text-dark-400 hover:text-dark-200 hover:bg-dark-800/60 transition-colors btn-press"
            title="Copy thought process"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-green-400" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>

          {/* Expand / Collapse Chevron */}
          <button
            type="button"
            className="p-1 rounded-lg text-dark-400 hover:text-dark-200 transition-colors"
          >
            {isExpanded ? (
              <ChevronDown className="w-4 h-4 text-purple-300/80" />
            ) : (
              <ChevronRight className="w-4 h-4 text-dark-400" />
            )}
          </button>
        </div>
      </div>

      {/* Expanded Container — Real-time Hierarchical Bullet Point Stream */}
      {isExpanded && (
        <div className="px-4 py-3 text-xs leading-relaxed max-h-96 overflow-y-auto space-y-1.5 font-sans scrollbar-thin">
          {lines.length > 0 ? (
            lines.map((item) => {
              // Extract clean line content removing leading bullets if any for custom bullet dot
              const cleanText = item.rawText.replace(/^[-*•]\s+/, '').replace(/^\d+\.\s+/, '');
              
              // Highlight headers like "Part 1:", "Part 2:", "Architecture Level:"
              const formattedContent = cleanText.replace(
                /^(Part\s+\d+|Phase\s+\d+|Step\s+\d+|Architecture\s+Level|Overview|Analysis|Reasoning|Decision|Strategy|Plan|Key\s+Points|Conclusion)[:|-]?/gi,
                (match) => `**${match}**`
              );

              return (
                <div 
                  key={item.id} 
                  className={`flex items-start gap-2.5 transition-all duration-150 ${
                    item.isHeader ? 'pt-2 pb-1' : ''
                  }`}
                  style={{ paddingLeft: `${item.indent * 14}px` }}
                >
                  {/* Circular bullet dot for bullet points */}
                  {!item.isHeader ? (
                    <span className="w-1.5 h-1.5 rounded-full bg-purple-400/70 shrink-0 mt-1.5 shadow-[0_0_6px_rgba(168,85,247,0.4)]" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 text-purple-400 shrink-0 mt-0.5" />
                  )}

                  <div className={`flex-1 min-w-0 ${item.isHeader ? 'text-purple-200 font-semibold text-xs tracking-tight' : 'text-dark-300'}`}>
                    <MarkdownRenderer content={formattedContent} />
                  </div>
                </div>
              );
            })
          ) : (
            <div className="flex items-center gap-2 text-dark-400 py-1 font-mono text-xs">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-purple-400" />
              <span>Initializing reasoning tokens...</span>
            </div>
          )}

          {/* Live pulsing cursor at end when streaming */}
          {isStreaming && (
            <div className="flex items-center gap-2 pt-1 text-purple-400 font-mono text-[11px]">
              <span className="w-1.5 h-3 bg-purple-400 animate-pulse inline-block rounded-sm" />
              <span className="text-dark-500 animate-pulse">Streaming thought tokens...</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}