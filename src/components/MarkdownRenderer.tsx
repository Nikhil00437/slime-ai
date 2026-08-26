import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy, ChevronDown, ChevronUp, ThumbsUp, ThumbsDown, Lightbulb, Eye, EyeOff, Play, Loader2, Terminal, Trash2, AlertCircle, Clock } from 'lucide-react';
import { CodeBlockHighlighter, LANG_NAMES } from './CodeHighlighter';
import { MermaidDiagram } from './MermaidDiagram';
import { isRunnableLanguage, runSandboxedCode, createBrowserSandboxDeps, type SandboxResult } from '../api/sandbox/sandbox';

interface MarkdownRendererProps {
  content: string;
  onReaction?: (emoji: string) => void;
  reactions?: Record<string, number>;
  enableSyntaxHighlighting?: boolean;
}

type ReactionType = 'thumbsup' | 'thumbsdown' | 'lightbulb';

const REACTION_ICONS: Record<ReactionType, React.ReactNode> = {
  thumbsup: <ThumbsUp size={12} />,
  thumbsdown: <ThumbsDown size={12} />,
  lightbulb: <Lightbulb size={12} />,
};

const REACTION_EMOJI: Record<ReactionType, string> = {
  thumbsup: '👍',
  thumbsdown: '🔥',
  lightbulb: '💡',
};

interface CodeBlockProps {
  language: string;
  children: string;
  enableHighlighting?: boolean;
}

const CodeBlock: React.FC<CodeBlockProps> = ({ language, children, enableHighlighting = true }) => {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [rawView, setRawView] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [executionResult, setExecutionResult] = useState<SandboxResult | null>(null);
  const [isTerminalOpen, setIsTerminalOpen] = useState(false);

  const codeLines = children.split('\n');
  const isLong = codeLines.length > 10;
  const charCount = children.length;
  const runnable = isRunnableLanguage(language);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(children);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  const handleRun = async () => {
    if (isRunning) return;
    setIsRunning(true);
    setIsTerminalOpen(true);
    try {
      const deps = createBrowserSandboxDeps();
      const result = await runSandboxedCode(children, { timeoutMs: 10000 }, deps);
      setExecutionResult(result);
    } catch (err) {
      setExecutionResult({
        status: 'error',
        output: [],
        error: err instanceof Error ? err.message : String(err),
        durationMs: 0,
      });
    } finally {
      setIsRunning(false);
    }
  };

  const displayLang = LANG_NAMES[language.toLowerCase()] || language || 'text';

  return (
    <div className="relative my-3 rounded-xl overflow-hidden bg-dark-900 border border-dark-800/60 shadow-lg">
      <div className="flex items-center justify-between px-4 py-2 bg-dark-800/80 border-b border-dark-800/60 backdrop-blur-sm">
        <div className="flex items-center gap-3">
          <span className="text-xs text-dark-400 font-mono font-medium">{displayLang}</span>
          <span className="text-xs text-dark-500">{codeLines.length} lines</span>
          {charCount > 500 && (
            <span className="text-xs text-dark-500">{(charCount / 1000).toFixed(1)}k chars</span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {runnable && (
            <button
              onClick={handleRun}
              disabled={isRunning}
              className="flex items-center gap-1 text-xs text-slime-400 bg-slime-500/10 hover:bg-slime-500/20 border border-slime-500/30 transition-all btn-press px-2.5 py-1 rounded-md font-medium cursor-pointer"
              title="Execute in sandboxed worker"
            >
              {isRunning ? (
                <>
                  <Loader2 size={12} className="animate-spin text-slime-400" />
                  <span>Running...</span>
                </>
              ) : (
                <>
                  <Play size={12} className="text-slime-400 fill-slime-400/20" />
                  <span>Run</span>
                </>
              )}
            </button>
          )}
          {enableHighlighting && (
            <button
              onClick={() => setRawView(!rawView)}
              className="flex items-center gap-1 text-xs text-dark-400 hover:text-white transition-colors btn-press px-2 py-1 rounded hover:bg-dark-700/80"
              title={rawView ? 'Show highlighted' : 'Show raw'}
            >
              {rawView ? <Eye size={14} /> : <EyeOff size={14} />}
            </button>
          )}
          {isLong && (
            <button
              onClick={() => setExpanded(!expanded)}
              className="flex items-center gap-1 text-xs text-slime-400 hover:text-slime-300 transition-colors btn-press px-2 py-1 rounded hover:bg-dark-700/80"
            >
              {expanded ? (
                <>
                  <ChevronUp size={14} />
                  <span>Collapse</span>
                </>
              ) : (
                <>
                  <ChevronDown size={14} />
                  <span>Expand</span>
                </>
              )}
            </button>
          )}
          <button
            onClick={handleCopy}
            className={`flex items-center gap-1.5 text-xs transition-all btn-press px-2 py-1 rounded ${
              copied
                ? 'text-slime-400 bg-slime-500/10'
                : 'text-dark-400 hover:text-white hover:bg-dark-700/80'
            }`}
          >
            {copied ? (
              <>
                <Check size={14} className="copy-check copy-pulse text-slime-400" />
                <span>Copied!</span>
              </>
            ) : (
              <>
                <Copy size={14} />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>
      <div className={`overflow-x-auto ${isLong && !expanded ? 'max-h-48' : ''}`}>
        {rawView || !enableHighlighting ? (
          <pre className="p-4 m-0 overflow-x-auto bg-dark-900">
            <code className="text-sm text-dark-100 font-mono whitespace-pre block">
              {isLong && !expanded
                ? codeLines.slice(0, 10).join('\n') + '\n...'
                : children
              }
            </code>
          </pre>
        ) : (
          <CodeBlockHighlighter language={language} showLineNumbers={codeLines.length > 5} plain={true}>
            {isLong && !expanded
              ? codeLines.slice(0, 10).join('\n') + '\n...'
              : children
            }
          </CodeBlockHighlighter>
        )}
      </div>

      {/* Inline Collapsible Terminal Drawer */}
      {(executionResult || isRunning || isTerminalOpen) && (
        <div className="border-t border-dark-800/80 bg-dark-950/95">
          {/* Terminal Drawer Header */}
          <div className="flex items-center justify-between px-3.5 py-1.5 bg-dark-900/90 border-b border-dark-800/80">
            <div className="flex items-center gap-2">
              <Terminal size={12} className="text-slime-400" />
              <span className="text-[11px] font-mono font-medium text-dark-300">Console Output</span>
              {isRunning && (
                <span className="flex items-center gap-1 text-[10px] text-slime-400 font-mono">
                  <Loader2 size={10} className="animate-spin" /> executing...
                </span>
              )}
              {!isRunning && executionResult && (
                <span
                  className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                    executionResult.status === 'ok'
                      ? 'text-emerald-400 bg-emerald-950/40 border border-emerald-500/20'
                      : executionResult.status === 'timeout'
                      ? 'text-amber-400 bg-amber-950/40 border border-amber-500/20'
                      : 'text-red-400 bg-red-950/40 border border-red-500/20'
                  }`}
                >
                  {executionResult.status === 'ok' ? '✓' : '✗'} {executionResult.status} ({executionResult.durationMs}ms)
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              {executionResult && (
                <button
                  onClick={() => {
                    setExecutionResult(null);
                    setIsTerminalOpen(false);
                  }}
                  className="text-dark-500 hover:text-dark-300 p-1 rounded hover:bg-dark-800 transition-colors cursor-pointer"
                  title="Clear output"
                >
                  <Trash2 size={11} />
                </button>
              )}
              <button
                onClick={() => setIsTerminalOpen(!isTerminalOpen)}
                className="text-dark-400 hover:text-white p-1 rounded hover:bg-dark-800 transition-colors cursor-pointer"
                title={isTerminalOpen ? 'Collapse terminal' : 'Expand terminal'}
              >
                {isTerminalOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>
            </div>
          </div>

          {/* Terminal Drawer Body */}
          {isTerminalOpen && (
            <div className="p-3 font-mono text-xs max-h-52 overflow-y-auto space-y-1 select-text">
              {isRunning && (
                <div className="text-dark-500 italic text-[11px] flex items-center gap-2">
                  <Loader2 size={12} className="animate-spin text-slime-400" />
                  Executing in sandboxed worker...
                </div>
              )}
              {executionResult && (
                <>
                  {executionResult.output.length === 0 && executionResult.value === undefined && !executionResult.error && (
                    <div className="text-dark-500 italic text-[11px]">(No console output returned)</div>
                  )}
                  {executionResult.output.map((line, idx) => (
                    <div
                      key={idx}
                      className={`whitespace-pre-wrap break-all ${
                        line.stream === 'stderr' ? 'text-amber-400' : 'text-dark-200'
                      }`}
                    >
                      <span className="text-dark-600 select-none mr-2">›</span>
                      {line.text}
                    </div>
                  ))}
                  {executionResult.value !== undefined && (
                    <div className="text-emerald-400 pt-1 border-t border-dark-800/60 whitespace-pre-wrap break-all">
                      <span className="text-emerald-600 select-none mr-2">⇐</span>
                      {typeof executionResult.value === 'object' && executionResult.value !== null
                        ? JSON.stringify(executionResult.value, null, 2)
                        : String(executionResult.value)}
                    </div>
                  )}
                  {executionResult.error && (
                    <div className="text-red-400 pt-1 border-t border-dark-800/60 whitespace-pre-wrap break-all flex items-start gap-1">
                      <AlertCircle size={12} className="shrink-0 mt-0.5 text-red-400" />
                      <span>{executionResult.error}</span>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface MessageReactionsProps {
  reactions?: Record<string, number>;
  onReaction: (emoji: string) => void;
}

export const MessageReactions: React.FC<MessageReactionsProps> = ({ reactions = {}, onReaction }) => {
  return (
    <div className="flex items-center gap-1 mt-2 opacity-0 group-hover:opacity-100 transition-opacity">
      {(['thumbsup', 'thumbsdown', 'lightbulb'] as ReactionType[]).map((type) => (
        <button
          key={type}
          onClick={(e) => {
            e.stopPropagation();
            onReaction(REACTION_EMOJI[type]);
          }}
          className={`flex items-center gap-1 px-2 py-1 text-xs rounded-full transition-all hover:bg-dark-700 ${
            reactions[REACTION_EMOJI[type]] 
              ? 'bg-slime-500/20 text-slime-400 border border-slime-500/30' 
              : 'text-dark-500 hover:text-dark-300 border border-transparent hover:border-dark-600'
          }`}
        >
          {REACTION_ICONS[type]}
          {reactions[REACTION_EMOJI[type]] && (
            <span>{reactions[REACTION_EMOJI[type]]}</span>
          )}
        </button>
      ))}
    </div>
  );
};

export interface QuickReplyChip {
  id: string;
  text: string;
}

interface QuickReplyChipsProps {
  chips: QuickReplyChip[];
  onSelect: (text: string) => void;
}

export const QuickReplyChips: React.FC<QuickReplyChipsProps> = ({ chips, onSelect }) => {
  if (chips.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-2 mt-3">
      {chips.map((chip) => (
        <button
          key={chip.id}
          onClick={() => onSelect(chip.text)}
          className="px-3 py-1.5 text-xs bg-dark-800 hover:bg-dark-700 text-dark-300 hover:text-white border border-dark-700 hover:border-dark-600 rounded-full transition-all hover:scale-105"
        >
          {chip.text}
        </button>
      ))}
    </div>
  );
};

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({ content }) => {
  if (!content) return null;

  return (
    <div className="prose prose-invert max-w-none font-sans text-[15px] leading-relaxed tracking-normal prose-p:my-2.5 prose-headings:mt-4 prose-headings:mb-2 prose-headings:font-display prose-headings:text-dark-100 prose-code:text-slime-400 prose-code:bg-dark-800/80 prose-code:px-1.5 prose-code:py-0.5 prose-code:rounded prose-code:text-sm prose-code:font-mono prose-pre:p-0 prose-pre:m-0 prose-a:text-slime-400 prose-a:no-underline hover:prose-a:underline prose-li:my-1 prose-blockquote:border-none prose-blockquote:p-0 prose-blockquote:m-0">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          blockquote({ children, ...props }) {
            return (
              <blockquote
                className="border border-dark-800/80 bg-dark-900/40 rounded-xl p-3 text-dark-200 my-3 not-italic shadow-sm"
                {...props}
              >
                {children}
              </blockquote>
            );
          },
          table({ children, ...props }) {
            return (
              <div className="overflow-x-auto my-4 w-full rounded-xl border border-dark-800/80 bg-dark-900/40">
                <table className="min-w-full divide-y divide-dark-800/80 text-xs border-collapse font-sans" {...props}>
                  {children}
                </table>
              </div>
            );
          },
          th({ children, ...props }) {
            return (
              <th className="px-4 py-2.5 text-left font-bold text-dark-200 border-b border-dark-800/80 bg-dark-900/80 uppercase tracking-wider text-[10px]" {...props}>
                {children}
              </th>
            );
          },
          td({ children, ...props }) {
            return (
              <td className="px-4 py-2.5 text-dark-300 border-b border-dark-800/60 text-xs" {...props}>
                {children}
              </td>
            );
          },
          code({ className, children, ...props }) {
            const match = /language-(\w+)/.exec(className || '');
            const isBlock = match || String(children).includes('\n');

            // Handle mermaid diagrams
            if (match && match[1]?.toLowerCase() === 'mermaid') {
              return (
                <MermaidDiagram code={String(children).replace(/\n$/, '')} />
              );
            }

            if (isBlock && !match) {
              return (
                <pre className="overflow-x-auto p-4 bg-dark-900 rounded-xl my-3 border border-dark-800/80 font-mono">
                  <code className="text-sm text-dark-100">{String(children).replace(/\n$/, '')}</code>
                </pre>
              );
            }

            if (isBlock) {
              return (
                <CodeBlock language={match?.[1] || ''} enableHighlighting={true}>
                  {String(children).replace(/\n$/, '')}
                </CodeBlock>
              );
            }

            return (
              <code className="text-sm text-slime-400 bg-dark-800/80 border border-dark-700/40 px-1.5 py-0.5 rounded font-mono" {...props}>
                {children}
              </code>
            );
          },
          li({ className, children, ...props }) {
            const childArr = React.Children.toArray(children);
            if (childArr.length > 0 && typeof childArr[0] === 'string') {
              const str = childArr[0] as string;
              if (str.startsWith('[ ] ')) {
                return (
                  <li className="flex items-start gap-3 my-2 p-3 bg-dark-900/50 border border-dark-800/80 backdrop-blur-md rounded-xl shadow-lg list-none ms-0">
                    <div className="w-5 h-5 rounded border-2 border-dark-600 mt-0.5 shrink-0" />
                    <span className="text-dark-200">{str.slice(4)}</span>
                    {childArr.slice(1)}
                  </li>
                );
              }
              if (str.startsWith('[x] ') || str.startsWith('[X] ') || str.startsWith('[-] ')) {
                return (
                  <li className="flex items-start gap-3 my-2 p-3 bg-dark-900/50 border border-dark-800/80 backdrop-blur-md rounded-xl shadow-lg list-none ms-0 opacity-70">
                    <div className="w-5 h-5 rounded border-2 border-slime-500 bg-slime-500/20 mt-0.5 flex items-center justify-center shrink-0">
                      <Check size={14} className="text-slime-400" />
                    </div>
                    <span className="text-dark-400 line-through">{str.slice(4)}</span>
                    {childArr.slice(1)}
                  </li>
                );
              }
            }
            return <li className="my-1 ms-4 list-disc text-dark-300" {...props}>{children}</li>;
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
};
