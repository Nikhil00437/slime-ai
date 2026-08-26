import React, { useEffect, useRef, useState, useMemo } from 'react';
import { ModelInfo, SidebarBlockType, AssistantSidebarContent, CodeBlock, ChatMessage, ToolCall, AUTO_MODEL } from '../types';
import { useAppContext } from '../store/AppContext';
import { useProviders } from '../store/ProviderContext';
import { useConversations } from '../store/ConversationContext';
import ReminderBell from './ReminderBell';
import { derivePromptName } from '../api/prompts/promptLibrary';
import { useSettings } from '../store/SettingsContext';
import { useTools } from '../store/ToolContext';
import { useLoop } from '../store/LoopContext';
import { useRag } from '../store/RagContext';

import { MarkdownRenderer } from './MarkdownRenderer';
import { ThinkingSidebar } from './ThinkingSidebar';
import { AttachmentInput, Attachment, getCapabilityFilters, filterModelsByCapabilities } from './AttachmentInput';
import { calculateMessageCost, formatCost, formatTokenCount } from '../api/pricing';
import { PersonalitySelector } from './PersonalitySelector';
import AITextLoading from './AITextLoading';
import { SlimeCompanion } from './SlimeCompanion';
import { SlimeDoodle } from './art/SlimeDoodles';
import { useCompanionMood } from '../utils/companionMood';
import { slimeAudio } from '../utils/slimeAudio';
import {
  Send,
  Square,
  Menu,
  ChevronDown,
  ChevronRight,
  Cpu,
  Bot,
  Globe,
  Sparkles,
  User,
  Image,
  FileText,
  Brain,
  AlertTriangle,
  Copy,
  Check,
  Search,
  RotateCcw,
  Edit3,
  Clock,
  MoreVertical,
  Bug,
  X,
  ArrowRight,
  Download,
  Copy as CopyIcon,
  GitBranch,
  Pin,
  Library,
  ChevronUp,
  Trash2,
  Pencil,
  Terminal,
  Loader2,
  Plus,
  GitCompare,
  MessageSquare,
  Code,
  Zap,
  Server,
  Command,
  Settings,
  Paperclip,
  Mic,
  Network,
  Volume2,
  Database,
  CloudOff,
  Play,
  Pause,
  Split,
  LayoutGrid,
  Trophy,
  Eye,
} from 'lucide-react';
import { castVote } from '../api/conversation/compare';
import { LoopControlPanel } from './LoopControlPanel';
import {
  getBrowserSpeechRecognition,
  startBrowserDictation,
  transcribeAudioBlob,
  resolveSttEndpoint,
  type DictationHandle,
} from '../api/stt/whisper';
import { hasLineage } from '../api/conversation/lineage';
import { ColonyTreeView } from './ColonyTreeView';

function fileToBase64(file: File, readerRef?: React.MutableRefObject<FileReader | null>): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    if (readerRef) {
      readerRef.current = reader;
    }
    reader.onload = () => {
      const result = reader.result as string;
      if (readerRef) {
        readerRef.current = null;
      }
      resolve(result.split(',')[1]);
    };
    reader.onerror = (e) => {
      if (readerRef) {
        readerRef.current = null;
      }
      reject(e);
    };
    reader.onabort = () => {
      if (readerRef) {
        readerRef.current = null;
      }
      reject(new Error('File read aborted'));
    };
    reader.readAsDataURL(file);
  });
}

interface ToolDisplay {
  action: string;
  category: string;
  icon: string;
}

function findToolCall(toolCallId: string, allMessages: ChatMessage[]) {
  for (const msg of allMessages) {
    if (msg.toolCalls) {
      const found = msg.toolCalls.find(tc => tc.id === toolCallId);
      if (found) return found;
    }
  }
  return null;
}

function getToolCallDisplay(tc: ToolCall): ToolDisplay {
  const name = tc.function.name;
  let args: any = {};
  try {
    args = JSON.parse(tc.function.arguments || '{}');
  } catch {
    // Ignore parse error
  }

  if (name === 'bash' || name === 'pw_run') {
    const cmd = args.CommandLine || '';
    return {
      action: cmd ? `Run command '${cmd.slice(0, 45)}${cmd.length > 45 ? '...' : ''}'` : 'Run command',
      category: 'Script',
      icon: 'terminal'
    };
  }

  if (name === 'read_file' || name === 'view_file') {
    const path = args.AbsolutePath || args.TargetFile || '';
    const file = path.split(/[/\\]/).pop() || 'file';
    return {
      action: `Read the rest of ${file}`,
      category: 'File System',
      icon: 'file'
    };
  }

  if (name === 'write_file' || name === 'edit_file') {
    const path = args.AbsolutePath || args.TargetFile || '';
    const file = path.split(/[/\\]/).pop() || 'file';
    return {
      action: `Write the full enhanced ${file}`,
      category: 'File System',
      icon: 'write'
    };
  }

  if (name === 'web_search') {
    const query = args.query || '';
    return {
      action: query ? `Search for '${query.slice(0, 45)}${query.length > 45 ? '...' : ''}'` : 'Web search',
      category: 'Web',
      icon: 'search'
    };
  }

  if (name === 'web_fetch') {
    const url = args.Url || '';
    return {
      action: url ? `Fetch ${url.slice(0, 45)}${url.length > 45 ? '...' : ''}` : 'Fetch web page',
      category: 'Web',
      icon: 'globe'
    };
  }

  return {
    action: `Execute ${name}`,
    category: 'Tool',
    icon: 'tool'
  };
}

function summarizeToolMessages(toolMessages: ChatMessage[], allMessages: ChatMessage[]): string {
  if (toolMessages.length === 1) {
    const tc = findToolCall(toolMessages[0].toolCallId || '', allMessages);
    if (tc) {
      return getToolCallDisplay(tc).action;
    }
    return 'Executed tool';
  }

  let commandCount = 0;
  let viewCount = 0;
  let writeCount = 0;
  let searchCount = 0;
  let otherCount = 0;

  for (const msg of toolMessages) {
    const tc = findToolCall(msg.toolCallId || '', allMessages);
    if (tc) {
      const name = tc.function.name;
      if (name === 'bash' || name === 'pw_run') {
        commandCount++;
      } else if (name === 'read_file' || name === 'view_file') {
        viewCount++;
      } else if (name === 'write_file' || name === 'edit_file') {
        writeCount++;
      } else if (name === 'web_search' || name === 'web_fetch') {
        searchCount++;
      } else {
        otherCount++;
      }
    } else {
      otherCount++;
    }
  }

  const parts: string[] = [];
  if (commandCount > 0) {
    parts.push(`Ran ${commandCount} ${commandCount === 1 ? 'command' : 'commands'}`);
  }
  if (viewCount > 0) {
    parts.push(`viewed ${viewCount === 1 ? 'a file' : `${viewCount} files`}`);
  }
  if (writeCount > 0) {
    parts.push(`wrote ${writeCount === 1 ? 'a file' : `${writeCount} files`}`);
  }
  if (searchCount > 0) {
    parts.push(`searched the web ${searchCount} ${searchCount === 1 ? 'time' : 'times'}`);
  }
  if (otherCount > 0) {
    parts.push(`ran ${otherCount} other ${otherCount === 1 ? 'tool' : 'tools'}`);
  }

  if (parts.length === 0) return 'Executed tools';
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return `${parts[0]}, ${parts[1]}`;
  return `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}`;
}

type ListItem = 
  | { type: 'message'; message: ChatMessage }
  | { type: 'grouped-tools'; id: string; toolMessages: ChatMessage[]; timestamp: number };

function groupMessages(rawMessages: ChatMessage[]): ListItem[] {
  const items: ListItem[] = [];
  let currentGroup: ChatMessage[] = [];

  for (const msg of rawMessages) {
    if (msg.role === 'tool') {
      currentGroup.push(msg);
    } else {
      if (currentGroup.length > 0) {
        items.push({
          type: 'grouped-tools',
          id: `grouped-tools-${currentGroup[0].id}`,
          toolMessages: [...currentGroup],
          timestamp: currentGroup[0].timestamp,
        });
        currentGroup = [];
      }
      items.push({ type: 'message', message: msg });
    }
  }

  if (currentGroup.length > 0) {
    items.push({
      type: 'grouped-tools',
      id: `grouped-tools-${currentGroup[0].id}`,
      toolMessages: [...currentGroup],
      timestamp: currentGroup[0].timestamp,
    });
  }

  return items;
}

const SingleToolRun: React.FC<{ toolMessage: ChatMessage; allMessages: ChatMessage[] }> = ({ toolMessage, allMessages }) => {
  const [showOutput, setShowOutput] = useState(false);
  const tc = React.useMemo(() => findToolCall(toolMessage.toolCallId || '', allMessages), [toolMessage.toolCallId, allMessages]);
  
  const display = React.useMemo(() => {
    if (tc) return getToolCallDisplay(tc);
    return {
      action: `Execute tool ${toolMessage.toolCallId?.slice(0, 8) || ''}`,
      category: 'Tool',
      icon: 'tool'
    };
  }, [tc, toolMessage.toolCallId]);

  const isSuccess = !toolMessage.error;

  return (
    <div className="flex flex-col p-3 bg-dark-800/40 border border-dark-700/60 rounded-xl my-2.5 ml-3 animate-fade-in text-left shadow-sm">
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-slime-400 font-mono text-sm select-none shrink-0">&gt;_</span>
          <span className="text-dark-100 font-medium text-sm truncate">{display.action}</span>
        </div>
        <span className="px-2 py-0.5 rounded text-[9px] font-bold bg-dark-900 text-dark-400 border border-dark-700/40 uppercase tracking-wider shrink-0">
          {display.category}
        </span>
      </div>
      
      <div className="flex items-center gap-3 pl-5 border-l border-dark-700/40">
        {isSuccess ? (
          <div className="flex items-center gap-1.5 text-xs text-green-400 font-medium font-mono">
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
            </svg>
            <span>STATUS: OK</span>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 text-xs text-red-400 font-medium font-mono">
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            <span>STATUS: ERR</span>
          </div>
        )}

        <button
          onClick={() => setShowOutput(!showOutput)}
          className="text-[10px] text-dark-500 hover:text-dark-300 underline font-mono cursor-pointer focus:outline-none"
        >
          {showOutput ? 'HIDE_LOG' : 'VIEW_LOG'}
        </button>
      </div>

      {showOutput && (
        <div className="mt-3 pl-5 w-full max-w-full">
          <div className="text-[9px] text-dark-500 font-bold mb-1 uppercase tracking-wider font-mono">Telemetry Output:</div>
          <pre className="text-xs bg-dark-950/90 rounded-lg p-3 overflow-x-auto text-dark-300 font-mono border border-dark-800/80 max-h-60 overflow-y-auto whitespace-pre-wrap">
            {toolMessage.content}
          </pre>
        </div>
      )}
    </div>
  );
};

const AgenticWorkflowBlock: React.FC<{ toolMessages: ChatMessage[]; allMessages: ChatMessage[] }> = ({ toolMessages, allMessages }) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const summary = React.useMemo(() => summarizeToolMessages(toolMessages, allMessages), [toolMessages, allMessages]);

  return (
    <div className="w-full my-1.5">
      <button
        onClick={() => setIsExpanded(!isExpanded)}
        className="w-full flex items-center justify-between py-2 px-0 text-xs font-semibold text-dark-400 hover:text-dark-200 bg-transparent transition-all duration-200 text-left focus:outline-none cursor-pointer"
      >
        <span className="flex-1 truncate">{summary}</span>
        <svg
          className={`w-3.5 h-3.5 ml-2 transition-transform duration-200 shrink-0 text-dark-500 ${isExpanded ? 'rotate-90' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" />
        </svg>
      </button>

      {isExpanded && (
        <div className="mt-1 bg-transparent border-none py-1">
          {toolMessages.map((msg) => (
            <SingleToolRun key={msg.id} toolMessage={msg} allMessages={allMessages} />
          ))}
        </div>
      )}
    </div>
  );
};

const getToolIcon = (toolName: string) => {
  const name = toolName.toLowerCase();
  if (name.includes('search')) return <Search size={12} className="text-cyan-400" />;
  if (name.includes('scraper')) return <Bug size={12} className="text-violet-400" />;
  if (name.includes('code') || name.includes('terminal')) return <Terminal size={12} className="text-purple-400" />;
  return <Cpu size={12} className="text-slime-400" />;
};

const CopyLogButton: React.FC<{ text: string }> = ({ text }) => {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <button
      onClick={handleCopy}
      className="absolute top-2 right-2 p-1.5 bg-dark-900/80 hover:bg-dark-800 text-dark-400 hover:text-white rounded border border-dark-750/60 transition-colors shadow-sm z-20 focus:outline-none cursor-pointer flex items-center justify-center"
      title="Copy log"
    >
      {copied ? <Check size={11} className="text-slime-400" /> : <Copy size={11} />}
    </button>
  );
};

interface ChatPanelProps {
  onOpenScraper?: () => void;
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  onOpenScraper,
}) => {
  // Read-side state and lightweight write actions come from the
  // focused contexts (ADR-0001). The heavy orchestrator actions
  // (`sendMessage`, `stopStreaming`, `regenerate*`,
  // `editLastMessage`, `retryLastMessage`) stay on the legacy
  // `useAppContext` until they are extracted into their own seam
  // — see PLAN_2026.md PR6b.
  const {
    conversations,
    activeConversation,
    activeConversationId,
    setActiveConversation,
    createConversation,
    deleteConversation,
    clearConversationMessages,
    togglePinConversation,
    duplicateConversation,
    renameConversation,
    branchConversation,
    exportConversationMarkdown,
    toggleMemoryEnabled,
    copyMessageToClipboard,
    setMessageSidebarActiveBlock,
    setConversations,
  } = useConversations();
  const { providers, activeModel, setActiveModel } = useProviders();
  const {
    settings,
    setSettings,
    setShowSettings,
    isLoading,
    setIsSidebarOpen,
    pendingWebSearch,
    setPendingWebSearch,
    inputHistory,
    inputHistoryIndex,
    addToInputHistory,
    addQuickPrompt,
    removeQuickPrompt,
    isCompareMode,
    setIsCompareMode,
    compareModels,
    setCompareModels,
    setError,
  } = useSettings();
  const { isExecutingTool, activeTools } = useTools();
  const { knowledgeBases } = useRag();
  const { loopState, loopPaused, startLoop, pauseLoop, resumeLoop, cancelLoop } = useLoop();
  const {
    sendMessage,
    broadcastCompareMessage,
    stopStreaming,
    regenerateLastResponse,
    regenerateResponse,
    editLastMessage,
    retryLastMessage,
    compareMessageWithModel,
    pendingMessageCount,
    flushPendingMessages,
  } = useAppContext();

  // Use active conversation messages directly
  const messages = activeConversation?.messages || [];
  const isStreaming = isLoading;
  // Live companion mood (thinking/processing/glitch/sleeping) for the
  // empty-state mascot.
  const companionMood = useCompanionMood();

  // Attached RAG knowledge base (per-conversation retrieval).
  const attachedKb = knowledgeBases.find(kb => kb.id === activeConversation?.ragKnowledgeBaseId) ?? null;

  const attachKnowledgeBase = (kbId: string | undefined) => {
    if (!activeConversationId) return;
    setConversations(prev =>
      prev.map(c => (c.id === activeConversationId ? { ...c, ragKnowledgeBaseId: kbId } : c)),
    );
    setShowRagPicker(false);
  };

  // Group consecutive tool messages together
  const listItems = useMemo(() => {
    return groupMessages(messages);
  }, [messages]);

  // Scroll container ref for messages
  const scrollRef = useRef<HTMLDivElement>(null);

  const [input, setInput] = useState('');
  const [showModelDropdown, setShowModelDropdown] = useState(false);
  const [showComparePopover, setShowComparePopover] = useState(false);

  const handleVoteWinner = (messageId: string, modelId: string) => {
    setConversations((prev) =>
      prev.map((c) =>
        c.id === activeConversationId
          ? {
              ...c,
              messages: c.messages.map((m) =>
                m.id === messageId ? castVote(m, modelId) : m
              ),
            }
          : c
      )
    );
  };

  const [compareViewModes, setCompareViewModes] = useState<Record<string, 'cards' | 'diff'>>({});
  const [isSpeakingPaused, setIsSpeakingPaused] = useState(false);
  const [speechChunkInfo, setSpeechChunkInfo] = useState<{ current: number; total: number } | null>(null);

  // Toggle read-aloud for an assistant message. Tapping the active
  // message again stops playback (src/api/tts/tts.ts).
  const toggleSpeak = (messageId: string, content: string) => {
    if (speakingMessageId === messageId) {
      ttsHandleRef.current?.cancel();
      ttsHandleRef.current = null;
      setSpeakingMessageId(null);
      setIsSpeakingPaused(false);
      setSpeechChunkInfo(null);
      return;
    }
    ttsHandleRef.current?.cancel();
    if (!content.trim()) return;
    void import('../api/tts/tts').then((tts) => {
      if (!tts.isSpeechSynthesisSupported()) return;
      const handle = tts.speakText(
        content,
        {
          voiceName: settings.ttsVoice || undefined,
          rate: settings.ttsRate ?? 1.0,
          pitch: settings.ttsPitch ?? 1.0,
          onChunkStart: (chunkIndex, totalChunks) => {
            setSpeechChunkInfo({ current: chunkIndex + 1, total: totalChunks });
          },
          onDone: () => {
            ttsHandleRef.current = null;
            setSpeakingMessageId(null);
            setIsSpeakingPaused(false);
            setSpeechChunkInfo(null);
          },
        },
        tts.createBrowserTtsDeps()
      );
      if (handle.chunks === 0) return;
      ttsHandleRef.current = handle;
      setSpeakingMessageId(messageId);
      setIsSpeakingPaused(false);
    });
  };

  const pauseResumeSpeak = () => {
    if (!ttsHandleRef.current) return;
    if (isSpeakingPaused) {
      ttsHandleRef.current.resume?.();
      setIsSpeakingPaused(false);
    } else {
      ttsHandleRef.current.pause?.();
      setIsSpeakingPaused(true);
    }
  };

  // Auto-readback when response finishes streaming
  const wasLoadingRef = useRef(false);
  useEffect(() => {
    if (wasLoadingRef.current && !isLoading && settings.ttsAutoReadback && activeConversation) {
      const msgs = activeConversation.messages;
      const lastMsg = msgs[msgs.length - 1];
      if (lastMsg && lastMsg.role === 'assistant' && lastMsg.content.trim()) {
        toggleSpeak(lastMsg.id, lastMsg.content);
      }
    }
    wasLoadingRef.current = isLoading;
  }, [isLoading, settings.ttsAutoReadback, activeConversation]);

  const renderCompareResponses = (message: ChatMessage) => {
    if (!message.compareResponses) return null;
    const models = Object.keys(message.compareResponses);
    const responses = message.compareResponses;
    const isDiffView = compareViewModes[message.id] === 'diff' && models.length >= 2;

    const renderTextDiffView = () => {
      const m1 = models[0];
      const m2 = models[1];
      const text1 = responses[m1]?.content || '';
      const text2 = responses[m2]?.content || '';
      const words1 = text1.split(/(\s+)/);
      const words2 = text2.split(/(\s+)/);
      const set2 = new Set(words2.filter((w) => w.trim()));
      const set1 = new Set(words1.filter((w) => w.trim()));

      return (
        <div className="flex-1 min-w-0 flex flex-col gap-3 p-4 bg-black/60 rounded-2xl border border-dark-800">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pb-2 border-b border-dark-800 text-xs font-mono font-semibold">
            <div className="flex items-center justify-between text-amber-400">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-400" />
                <span>{m1}</span>
              </span>
              <span className="text-[10px] text-dark-500 font-normal">Original baseline</span>
            </div>
            <div className="flex items-center justify-between text-emerald-400">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-400" />
                <span>{m2}</span>
              </span>
              <span className="text-[10px] text-dark-500 font-normal">Challenger diff</span>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-sans leading-relaxed">
            {/* Model 1 text with differences highlighted in amber */}
            <div className="p-3 rounded-xl bg-dark-900/60 border border-dark-800/80 overflow-y-auto max-h-[500px] select-text">
              {words1.map((word, idx) => {
                const isDiff = word.trim() && !set2.has(word);
                return (
                  <span
                    key={idx}
                    className={isDiff ? 'bg-amber-500/20 text-amber-300 px-0.5 rounded font-medium' : 'text-dark-200'}
                  >
                    {word}
                  </span>
                );
              })}
            </div>

            {/* Model 2 text with additions highlighted in emerald */}
            <div className="p-3 rounded-xl bg-dark-900/60 border border-dark-800/80 overflow-y-auto max-h-[500px] select-text">
              {words2.map((word, idx) => {
                const isDiff = word.trim() && !set1.has(word);
                return (
                  <span
                    key={idx}
                    className={isDiff ? 'bg-emerald-500/20 text-emerald-300 px-0.5 rounded font-medium' : 'text-dark-200'}
                  >
                    {word}
                  </span>
                );
              })}
            </div>
          </div>
        </div>
      );
    };

    return (
      <div className="w-full mt-2 flex flex-col md:flex-row gap-4 border border-dark-700/30 rounded-2xl bg-dark-950/20 p-4 backdrop-blur-md animate-msg-appear">
        {/* Left Diagnostics Column (Width: ~280px / 1/4 layout) */}
        <div className="w-full md:w-[280px] shrink-0 flex flex-col gap-3 pr-0 md:pr-4 border-r border-dark-800/40">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-dark-400">
              <GitCompare size={14} className="text-slime-400 animate-pulse" />
              <span>Slime-Arena</span>
            </div>
            {models.length >= 2 && (
              <div className="flex items-center bg-dark-900 border border-dark-800 rounded-lg p-0.5 text-[10px]">
                <button
                  onClick={() => setCompareViewModes((prev) => ({ ...prev, [message.id]: 'cards' }))}
                  className={`px-2 py-0.5 rounded-md transition-all ${
                    !isDiffView ? 'bg-dark-750 text-white font-medium shadow-sm' : 'text-dark-400 hover:text-dark-200'
                  }`}
                  title="Cards view"
                >
                  <LayoutGrid size={11} />
                </button>
                <button
                  onClick={() => setCompareViewModes((prev) => ({ ...prev, [message.id]: 'diff' }))}
                  className={`px-2 py-0.5 rounded-md transition-all ${
                    isDiffView ? 'bg-dark-750 text-white font-medium shadow-sm' : 'text-dark-400 hover:text-dark-200'
                  }`}
                  title="Text diff view"
                >
                  <Split size={11} />
                </button>
              </div>
            )}
          </div>
          <div className="flex flex-col gap-2">
            {models.map((modelId) => {
              const resp = responses[modelId];
              const isStreaming = resp.isStreaming;
              const hasError = !!resp.error;
              
              return (
                <div
                  key={modelId}
                  className={`p-3 rounded-xl border transition-all duration-300 ${
                    resp.rating === 'better'
                      ? 'bg-slime-950/10 border-slime-500/30 shadow-[0_0_12px_rgba(26,243,126,0.03)]'
                      : isStreaming
                        ? 'bg-dark-850/60 border-dark-700/60 shadow-[0_0_10px_rgba(255,255,255,0.02)]'
                        : 'bg-dark-900/40 border-dark-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px] font-mono font-bold text-dark-300 truncate max-w-[150px]">
                      {modelId}
                    </span>
                    {isStreaming ? (
                      <span className="flex items-center gap-1 text-[9px] text-slime-400 font-semibold uppercase tracking-wider animate-pulse">
                        <span className="w-1.5 h-1.5 bg-slime-400 rounded-full streaming-glow" />
                        Live
                      </span>
                    ) : hasError ? (
                      <span className="text-[9px] text-red-400 font-semibold uppercase tracking-wider">
                        Failed
                      </span>
                    ) : (
                      <span className="text-[9px] text-dark-500 font-semibold uppercase tracking-wider">
                        Ready
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[10px] text-dark-500">
                    <div>
                      <div className="text-[9px] uppercase tracking-wider text-dark-600 mb-0.5">Latency</div>
                      <div className="font-mono text-dark-300">
                        {resp.responseTime ? `${(resp.responseTime / 1000).toFixed(2)}s` : isStreaming ? 'Estimating...' : '-'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[9px] uppercase tracking-wider text-dark-600 mb-0.5">Speed</div>
                      <div className="font-mono text-dark-300">
                        {resp.tokensPerSec ? `${resp.tokensPerSec} t/s` : isStreaming ? 'Estimating...' : '-'}
                      </div>
                    </div>
                  </div>
                  {resp.rating === 'better' && (
                    <div className="mt-2 text-[9px] font-bold text-slime-400 uppercase tracking-wider flex items-center gap-1">
                      <Trophy size={10} aria-hidden="true" /> Rated Winner
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Right side: Either Diff View or side-by-side cards */}
        {isDiffView ? (
          renderTextDiffView()
        ) : (
          <div className="flex-1 min-w-0 grid grid-cols-1 md:grid-cols-2 gap-4">
            {models.map((modelId) => {
              const resp = responses[modelId];
              const isStreaming = resp.isStreaming;
              const hasError = !!resp.error;
              const isWinner = resp.rating === 'better';
              
              return (
                <div
                  key={modelId}
                  className={`flex flex-col rounded-2xl border transition-all duration-500 relative ds-vault-card group/card ${
                    isWinner
                      ? 'border-slime-500/40 shadow-[0_0_20px_rgba(26,243,126,0.06)]'
                      : 'border-dark-800 hover:border-dark-700/60'
                  }`}
                >
                  {/* Card Header */}
                  <div className="flex items-center justify-between p-3.5 border-b border-dark-800 bg-dark-900/30 rounded-t-2xl">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className={`w-2 h-2 rounded-full ${
                        hasError ? 'bg-red-400' : isStreaming ? 'bg-slime-400 animate-pulse' : 'bg-dark-500'
                      }`} />
                      <span className="text-xs font-bold text-white truncate max-w-[140px] md:max-w-xs uppercase tracking-wider">
                        {modelId}
                      </span>
                    </div>
                    
                    {/* Actions */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(resp.content);
                        }}
                        className="p-1.5 hover:bg-dark-800 rounded-lg text-dark-500 hover:text-dark-200 transition-colors cursor-pointer flex items-center justify-center"
                        title="Copy response"
                      >
                        <Copy size={12} />
                      </button>

                      <button
                        onClick={() => handleVoteWinner(message.id, modelId)}
                        className={`flex items-center gap-1 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider rounded-lg transition-all cursor-pointer ${
                          isWinner
                            ? 'bg-slime-500/20 text-slime-400 border border-slime-500/30 shadow-[0_0_8px_rgba(26,243,126,0.08)]'
                            : 'bg-dark-800 hover:bg-dark-750 text-dark-400 hover:text-dark-200 border border-dark-700/40 hover:border-dark-600/40'
                        }`}
                      >
                        {isWinner ? (<><Trophy size={10} aria-hidden="true" /> Winner</>) : 'Vote Winner'}
                      </button>
                    </div>
                  </div>

                  {/* Card Body */}
                  <div className="flex-1 p-4 overflow-y-auto max-h-[500px] text-sm text-dark-200 whitespace-pre-wrap leading-relaxed select-text">
                    {hasError ? (
                      <div className="flex items-start gap-2 text-red-400/90 text-xs bg-red-950/10 border border-red-500/20 p-3.5 rounded-xl">
                        <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                        <div>
                          <div className="font-semibold uppercase tracking-wider text-[10px] mb-1">Streaming Error</div>
                          <div className="font-mono">{resp.error}</div>
                        </div>
                      </div>
                    ) : resp.content ? (
                      <MarkdownRenderer content={resp.content} />
                    ) : (
                      <div className="flex items-center justify-center p-4">
                        <AITextLoading
                          mode="generating"
                          interval={2500}
                          size="sm"
                        />
                      </div>
                    )}
                  </div>

                  {/* Telemetry Footer */}
                  <div className="px-4 py-2 border-t border-dark-800 bg-dark-950/40 rounded-b-2xl flex items-center justify-between text-[9px] font-mono uppercase tracking-wider text-dark-600">
                    <div>
                      {resp.responseTime ? `Latency: ${(resp.responseTime / 1000).toFixed(2)}s` : 'Estimating...'}
                    </div>
                    <div>
                      {resp.tokensPerSec ? `Speed: ${resp.tokensPerSec} t/s` : ''}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [_isAtBottom, _setIsAtBottom] = useState(true);
  const [showSearch, setShowSearch] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [_showMessageMenu, _setShowMessageMenu] = useState<string | null>(null);
  const [_copiedMessageId, _setCopiedMessageId] = useState<string | null>(null);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const ttsHandleRef = useRef<import('../api/tts/tts').SpeakHandle | null>(null);
  const [compareMenuMessageId, setCompareMenuMessageId] = useState<string | null>(null);
  const [showConvMenu, setShowConvMenu] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleInput, setTitleInput] = useState('');
  const [showQuickPrompts, setShowQuickPrompts] = useState(false);
  const [promptName, setPromptName] = useState('');
  const [showRagPicker, setShowRagPicker] = useState(false);

  const saveQuickPrompt = () => {
    const content = input.trim();
    if (!content) return;
    addQuickPrompt(promptName.trim() || derivePromptName(content), content);
    setPromptName('');
  };
  const [showNewMessages, setShowNewMessages] = useState(false);
  const [showTemperature, setShowTemperature] = useState(false);
  const [showSystemPrompt, setShowSystemPrompt] = useState(false);
  const [showMarkdownPreview, setShowMarkdownPreview] = useState(false);
  const [showLoopPanel, setShowLoopPanel] = useState(false);
  const [showAttachmentMenu, setShowAttachmentMenu] = useState(false);
  const [showModelPopover, setShowModelPopover] = useState(false);
  const [showFrequentModelMenu, setShowFrequentModelMenu] = useState(false);
  const [showModePopover, setShowModePopover] = useState(false);
  const [currentMode, setCurrentMode] = useState<'auto' | 'plan' | 'thinking' | 'fast'>('auto');

  const frequentModels = useMemo(() => {
    const allModels = providers.flatMap(p => p.models || []);
    const favorites = allModels.filter(m => m.isFavorite);
    const nonFavorites = allModels.filter(m => !m.isFavorite);
    const combined = [AUTO_MODEL, ...favorites, ...nonFavorites];

    if (activeModel && !combined.some(m => m.id === activeModel.id)) {
      combined.unshift(activeModel);
    }
    return combined.slice(0, 6);
  }, [providers, activeModel]);

  // Slash commands & Tab mode switching state
  const [showSlashMenu, setShowSlashMenu] = useState(false);
  const [slashFilter, setSlashFilter] = useState('');
  const [slashSelectedIndex, setSlashSelectedIndex] = useState(0);
  const [showSkillsModal, setShowSkillsModal] = useState(false);
  const [showSessionsDrawer, setShowSessionsDrawer] = useState(false);
  const [showPersonaModal, setShowPersonaModal] = useState(false);
  const [modeToast, setModeToast] = useState<string | null>(null);

  const triggerModeToast = (modeName: string) => {
    setModeToast(`Switched to ${modeName.toUpperCase()} Mode (Tab)`);
    setTimeout(() => setModeToast(null), 2000);
  };

  const slashCommandsList = [
    {
      id: 'persona',
      command: '/persona',
      name: 'Persona / Personality',
      description: 'Switch AI Assistant persona & system prompt',
      icon: <User size={14} className="text-amber-400" />,
      action: () => setShowPersonaModal(true),
    },
    {
      id: 'settings',
      command: '/settings',
      name: 'Settings',
      description: 'Open workspace settings & preferences',
      icon: <Settings size={14} className="text-dark-300" />,
      action: () => setShowSettings(true),
    },
    {
      id: 'config',
      command: '/config',
      name: 'Model Configurations',
      description: 'Configure LLM providers, API keys & base URLs',
      icon: <Cpu size={14} className="text-slime-400" />,
      action: () => setShowSettings(true),
    },
    {
      id: 'config_openrouter',
      command: '/config_openrouter',
      name: 'Configure OpenRouter',
      description: 'Setup OpenRouter API key & models',
      icon: <Globe size={14} className="text-cyan-400" />,
      action: () => setShowSettings(true),
    },
    {
      id: 'config_ollama',
      command: '/config_ollama',
      name: 'Configure Ollama',
      description: 'Setup local Ollama host URL & models',
      icon: <Cpu size={14} className="text-orange-400" />,
      action: () => setShowSettings(true),
    },
    {
      id: 'config_lmstudio',
      command: '/config_lmstudio',
      name: 'Configure LM Studio',
      description: 'Setup local LM Studio server URL',
      icon: <Bot size={14} className="text-purple-400" />,
      action: () => setShowSettings(true),
    },
    {
      id: 'config_omniroute',
      command: '/config_omniroute',
      name: 'Configure OmniRoute',
      description: 'Setup OmniRoute endpoint & models',
      icon: <Server size={14} className="text-emerald-400" />,
      action: () => setShowSettings(true),
    },
    {
      id: 'config_nvidia',
      command: '/config_nvidia',
      name: 'Configure NVIDIA API',
      description: 'Setup NVIDIA NIM API key & catalog models',
      icon: <Zap size={14} className="text-green-400" />,
      action: () => setShowSettings(true),
    },
    {
      id: 'config_openai',
      command: '/config_openai',
      name: 'Configure OpenAI',
      description: 'Setup OpenAI API key & GPT models',
      icon: <Sparkles size={14} className="text-green-400" />,
      action: () => setShowSettings(true),
    },
    {
      id: 'config_anthropic',
      command: '/config_anthropic',
      name: 'Configure Anthropic',
      description: 'Setup Anthropic Claude API key',
      icon: <Sparkles size={14} className="text-amber-400" />,
      action: () => setShowSettings(true),
    },
    {
      id: 'config_gemini',
      command: '/config_gemini',
      name: 'Configure Gemini',
      description: 'Setup Google Gemini API key',
      icon: <Sparkles size={14} className="text-blue-400" />,
      action: () => setShowSettings(true),
    },
    {
      id: 'model',
      command: '/model',
      name: 'Select Model',
      description: 'Switch AI model or LLM provider',
      icon: <Cpu size={14} className="text-slime-400" />,
      action: () => setShowModelPopover(true),
    },
    {
      id: 'sessions',
      command: '/sessions',
      name: 'Sessions',
      description: 'Switch or manage conversation sessions',
      icon: <MessageSquare size={14} className="text-cyan-400" />,
      action: () => setShowSessionsDrawer(true),
    },
    {
      id: 'new',
      command: '/new',
      name: 'New Session',
      description: 'Create a brand new chat session',
      icon: <Plus size={14} className="text-green-400" />,
      action: () => setActiveConversation(null),
    },
    {
      id: 'compare',
      command: '/compare',
      name: 'Compare Mode',
      description: 'Toggle multi-model response evaluation',
      icon: <GitCompare size={14} className="text-purple-400" />,
      action: () => setIsCompareMode(!isCompareMode),
    },
    {
      id: 'skills',
      command: '/skills',
      name: 'Skills',
      description: 'View active agent tools and skills',
      icon: <Sparkles size={14} className="text-amber-400" />,
      action: () => setShowSkillsModal(true),
    },
    {
      id: 'scraper',
      command: '/scraper',
      name: 'Web Scraper',
      description: 'Open Playwright + Crawl4AI web scraper',
      icon: <Bug size={14} className="text-cyan-400" />,
      action: () => onOpenScraper?.(),
    },
    {
      id: 'mcp',
      command: '/mcp',
      name: 'MCP Servers',
      description: 'Model Context Protocol server integrations',
      icon: <Globe size={14} className="text-dark-500" />,
      isUpcoming: true,
    },
    {
      id: 'create_skill',
      command: '/create_skill',
      name: 'Skill Creation',
      description: 'Custom skill builder & workflow runner',
      icon: <Code size={14} className="text-dark-500" />,
      isUpcoming: true,
    },
    {
      id: 'goal',
      command: '/goal',
      name: 'Goal Mode',
      description: 'Autonomous goal achievement agent',
      icon: <Zap size={14} className="text-dark-500" />,
      isUpcoming: true,
    },
  ];

  const filteredSlashCmds = slashCommandsList.filter(cmd =>
    cmd.command.toLowerCase().includes(slashFilter.toLowerCase()) ||
    cmd.name.toLowerCase().includes(slashFilter.toLowerCase()) ||
    cmd.description.toLowerCase().includes(slashFilter.toLowerCase())
  );

  // Personality state
  const [activePersonalityId, setActivePersonalityId] = useState<string | null>(null);

  // Input history navigation state within component (synced with context)
  const [inputHistoryLocalIndex, setInputHistoryLocalIndex] = useState<number>(-1);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const draftTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const fileReaderRef = useRef<FileReader | null>(null);

  // Streaming cleanup on unmount (Day 5)
  useEffect(() => {
    return () => {
      // Cancel any in-flight file reader
      if (fileReaderRef.current) {
        fileReaderRef.current.abort();
        fileReaderRef.current = null;
      }
      // Stop any active streaming
      stopStreaming();
    };
  }, [stopStreaming]);

  // Load draft on mount and conversation change
  useEffect(() => {
    if (!activeConversationId) return;
    const savedDraft = localStorage.getItem(`mm_draft_${activeConversationId}`);
    if (savedDraft) {
      setInput(savedDraft);
    }
  }, [activeConversationId]);

  // Save draft on input change (debounced)
  useEffect(() => {
    if (!activeConversationId || !input) return;
    
    if (draftTimeoutRef.current) {
      clearTimeout(draftTimeoutRef.current);
    }
    
    draftTimeoutRef.current = setTimeout(() => {
      localStorage.setItem(`mm_draft_${activeConversationId}`, input);
    }, 500);
    
    return () => {
      if (draftTimeoutRef.current) {
        clearTimeout(draftTimeoutRef.current);
      }
    };
  }, [input, activeConversationId]);

  // Auto-scroll detection - track if user is at bottom
  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    
    const handleScroll = () => {
      const threshold = 100;
      const atBottom = container.scrollHeight - container.scrollTop <= container.clientHeight + threshold;
      _setIsAtBottom(atBottom);
      // Only show new messages button if not at bottom and there are new messages
      if (!atBottom && !isLoading) {
        setShowNewMessages(true);
      }
    };
    
    container.addEventListener('scroll', handleScroll, { passive: true });
    return () => container.removeEventListener('scroll', handleScroll);
  }, [isLoading]);

  // Auto-scroll to bottom on new messages when already at bottom
  useEffect(() => {
    if (_isAtBottom && activeConversation?.messages.length) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
    }
  }, [activeConversation?.messages.length, _isAtBottom]);

  const handleSubmit = async () => {
    const trimmed = input.trim();
    if (!trimmed && attachments.length === 0) return;

    // Direct Slash Command Interception
    if (trimmed.startsWith('/')) {
      const matchKey = trimmed.toLowerCase();
      const matchedCmd = slashCommandsList.find(c => c.command.toLowerCase() === matchKey || c.id.toLowerCase() === matchKey.slice(1));
      if (matchedCmd) {
        if (!matchedCmd.isUpcoming && matchedCmd.action) {
          matchedCmd.action();
        }
        setInput('');
        setShowSlashMenu(false);
        return;
      }
    }

    // Clear guard with proper operator precedence
    if (isLoading || (!isCompareMode && !activeModel) || (isCompareMode && compareModels.length < 2)) return;

    // Clear draft on send
    if (activeConversationId) {
      localStorage.removeItem(`mm_draft_${activeConversationId}`);
    }

    // Auto-create conversation if none exists and capture the ID
    let convId = activeConversationId;
    if (!activeConversation) {
      const primaryModelId = isCompareMode ? compareModels[0] : activeModel?.id;
      const resolvedProvider = isCompareMode 
        ? (providers.find(p => p.models.some(m => m.id === primaryModelId))?.id || 'ollama')
        : activeModel?.provider;
      convId = createConversation(primaryModelId, resolvedProvider);
    }

    // Add to input history
    addToInputHistory(trimmed);
    
    // Reset input field and history navigation
    setInput('');
    setInputHistoryLocalIndex(-1);
    setShowAttachmentMenu(false);
    setShowSlashMenu(false);
    const currentAttachments = [...attachments];
    setAttachments([]);

    slimeAudio.playSquish();

    if (isCompareMode && compareModels.length >= 2) {
      await broadcastCompareMessage(trimmed, compareModels, convId || undefined);
    } else {
      await sendMessage(trimmed, currentAttachments, activePersonalityId || undefined, convId || undefined);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // Slash commands menu keyboard navigation
    if (showSlashMenu && filteredSlashCmds.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashSelectedIndex(prev => (prev + 1) % filteredSlashCmds.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashSelectedIndex(prev => (prev - 1 + filteredSlashCmds.length) % filteredSlashCmds.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const selected = filteredSlashCmds[slashSelectedIndex];
        if (selected && !selected.isUpcoming && selected.action) {
          selected.action();
          setInput('');
          setShowSlashMenu(false);
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowSlashMenu(false);
        return;
      }
    }

    // Tab key - Cycle modes (auto -> plan -> thinking -> fast -> auto)
    if (e.key === 'Tab') {
      e.preventDefault();
      const modes: Array<'auto' | 'plan' | 'thinking' | 'fast'> = ['auto', 'plan', 'thinking', 'fast'];
      const nextIdx = (modes.indexOf(currentMode) + 1) % modes.length;
      const nextMode = modes[nextIdx];
      setCurrentMode(nextMode);
      triggerModeToast(nextMode);
      return;
    }

    // Arrow up - cycle through input history
    if (e.key === 'ArrowUp' && inputHistory.length > 0 && !showModelDropdown) {
      e.preventDefault();
      const newIndex = inputHistoryLocalIndex < inputHistory.length - 1 ? inputHistoryLocalIndex + 1 : inputHistoryLocalIndex;
      setInputHistoryLocalIndex(newIndex);
      setInput(inputHistory[newIndex] || '');
      return;
    }
    
    // Arrow down - cycle through input history (or clear if at start of history)
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (inputHistoryLocalIndex > 0) {
        // Go back one in history
        const newIndex = inputHistoryLocalIndex - 1;
        setInputHistoryLocalIndex(newIndex);
        setInput(inputHistory[newIndex] || '');
      } else if (inputHistoryLocalIndex === 0) {
        // At start of history - clear input
        setInputHistoryLocalIndex(-1);
        setInput('');
      }
      return;
    }
    
    // Reset history index when user starts typing (not arrow keys)
    if (inputHistoryLocalIndex !== -1) {
      setInputHistoryLocalIndex(-1);
    }
    
    // Ctrl+Enter - send (multiline)
    if (e.key === 'Enter' && e.ctrlKey) {
      e.preventDefault();
      handleSubmit();
      return;
    }
    
    // Escape - close dropdowns and reset history navigation
    if (e.key === 'Escape') {
      setShowModelDropdown(false);
      setShowSearch(false);
      setShowQuickPrompts(false);
      setShowAttachmentMenu(false);
      setShowSlashMenu(false);
      setShowSessionsDrawer(false);
      setShowSkillsModal(false);
      setEditingMessageId(null);
      _setShowMessageMenu(null);
      setInputHistoryLocalIndex(-1);
      return;
    }
    
    // Regular Enter - newline in textarea, submit if no shift
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleTextareaResize = () => {
    const textarea = textareaRef.current;
    if (textarea) {
      textarea.style.height = 'auto';
      textarea.style.height = Math.min(textarea.scrollHeight, 200) + 'px';
    }
  };

  // ---- Push-to-talk (local Whisper / browser dictation fallback) ----
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [showColonyTree, setShowColonyTree] = useState(false);
  const dictationRef = useRef<DictationHandle | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const sttBaseInputRef = useRef('');

  const sttUsesWhisper = !!(settings.sttEndpoint && settings.sttEndpoint.trim());

  const handleMicPointerDown = async () => {
    if (isRecording || isTranscribing || !activeModel) return;
    sttBaseInputRef.current = input;

    if (sttUsesWhisper) {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        setError('Speech-to-text needs microphone access (MediaRecorder) — unsupported here.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
        audioChunksRef.current = [];
        const recorder = new MediaRecorder(stream);
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) audioChunksRef.current.push(e.data);
        };
        recorder.onstop = async () => {
          mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
          mediaStreamRef.current = null;
          const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
          if (blob.size === 0) return;
          setIsTranscribing(true);
          try {
            const text = await transcribeAudioBlob(blob, resolveSttEndpoint(settings.sttEndpoint));
            if (text) {
              setInput(sttBaseInputRef.current ? `${sttBaseInputRef.current} ${text}` : text);
            }
          } catch (err) {
            setError(`Speech-to-text failed: ${err instanceof Error ? err.message : String(err)}`);
          } finally {
            setIsTranscribing(false);
          }
        };
        mediaRecorderRef.current = recorder;
        recorder.start();
        setIsRecording(true);
      } catch {
        setError('Microphone access denied.');
      }
      return;
    }

    const Ctor = getBrowserSpeechRecognition();
    if (!Ctor) {
      setError('Speech-to-text unavailable — set a local Whisper endpoint in Settings, or use a Chromium browser.');
      return;
    }
    dictationRef.current = startBrowserDictation({
      recognition: new Ctor(),
      onResult: (text) => {
        setInput(sttBaseInputRef.current ? `${sttBaseInputRef.current} ${text}` : text);
      },
      onError: (msg) => setError(`Dictation error: ${msg}`),
      onEnd: () => setIsRecording(false),
    });
    setIsRecording(true);
  };

  const handleMicPointerUp = () => {
    if (sttUsesWhisper) {
      if (mediaRecorderRef.current?.state === 'recording') mediaRecorderRef.current.stop();
      mediaRecorderRef.current = null;
      setIsRecording(false);
    } else if (dictationRef.current) {
      dictationRef.current.stop();
      dictationRef.current = null;
    }
  };

  const renderInputArea = (isCentered: boolean) => {
    return (
      <div 
        className="chat-input-wrap relative flex flex-col p-2.5 rounded-2xl bg-black border border-slime-500/40 hover:border-slime-500/60 shadow-2xl backdrop-blur-xl transition-all duration-200 focus-within:border-slime-400 focus-within:shadow-[0_0_25px_rgba(var(--accent-rgb),0.22)]"
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onDragEnter={(e) => {
          e.preventDefault();
          e.currentTarget.classList.add('border-slime-500', 'shadow-lg', 'shadow-slime-500/20');
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.currentTarget.classList.remove('border-slime-500', 'shadow-lg', 'shadow-slime-500/20');
        }}
        onDrop={async (e) => {
          e.preventDefault();
          e.stopPropagation();
          e.currentTarget.classList.remove('border-slime-500', 'shadow-lg', 'shadow-slime-500/20');
          
          const files = e.dataTransfer.files;
          if (!files || files.length === 0) return;
          
          const newAtts: Attachment[] = [];
          
          for (let i = 0; i < files.length; i++) {
            const f = files[i];
            // Data URL for every type: object URLs die on reload, so
            // they can never survive a page refresh.
            const base64 = await fileToBase64(f);
            const dataUrl = `data:${f.type};base64,${base64}`;
            newAtts.push({
              id: `img-${Date.now()}-${i}`,
              type: f.type.startsWith('image/') ? 'image' : 'file',
              name: f.name,
              mimeType: f.type,
              size: f.size,
              url: dataUrl,
            });
          }
          
          setAttachments([...attachments, ...newAtts]);
        }}
      >
        {/* Slash Command Autocomplete Overlay */}
        {showSlashMenu && filteredSlashCmds.length > 0 && (
          <div className="absolute bottom-full left-0 mb-2 w-full max-w-md bg-dark-900/95 backdrop-blur-xl border border-slime-500/35 rounded-xl shadow-2xl p-2 z-50 animate-fade-in flex flex-col max-h-48">
            <div className="flex items-center justify-between px-2.5 py-1 mb-1 border-b border-dark-800 text-[10px] font-mono text-dark-400 uppercase tracking-wider select-none shrink-0">
              <span className="flex items-center gap-1.5 text-slime-400 font-bold">
                <Command size={11} /> Slash Commands
              </span>
              <span>↑↓ Navigate • Tab Select</span>
            </div>
            <div className="max-h-36 overflow-y-auto space-y-1 pr-1 sidebar-scroll flex-1">
              {filteredSlashCmds.map((cmd, idx) => {
                const isSelected = idx === slashSelectedIndex;
                return (
                  <button
                    key={cmd.id}
                    disabled={cmd.isUpcoming}
                    onClick={() => {
                      if (cmd.isUpcoming) return;
                      cmd.action?.();
                      setInput('');
                      setShowSlashMenu(false);
                    }}
                    className={`w-full text-left px-3 py-2 rounded-lg flex items-center justify-between text-xs transition-all cursor-pointer ${
                      cmd.isUpcoming
                        ? 'opacity-60 cursor-not-allowed bg-dark-950/30'
                        : isSelected
                        ? 'bg-slime-500/15 border border-slime-500/30 text-white font-semibold shadow-sm'
                        : 'hover:bg-dark-800/60 text-dark-300'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="p-1.5 rounded-md bg-dark-800 border border-dark-700/50 shrink-0">
                        {cmd.icon}
                      </div>
                      <div className="truncate">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-slime-400 font-bold">{cmd.command}</span>
                          <span className="text-dark-200 font-semibold">{cmd.name}</span>
                        </div>
                        <div className="text-[11px] text-dark-400 truncate mt-0.5">{cmd.description}</div>
                      </div>
                    </div>
                    {cmd.isUpcoming && (
                      <span className="text-[9px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 shrink-0 ml-2">
                        Coming Soon
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Top Header Row (Mode Selector relocated here as shown in image 2!) */}
        <div className="mx-1 mb-2 flex items-center justify-between gap-2 border-b border-dark-800/40 pb-2">
          <div className="flex items-center gap-2">
            {/* Mode Selector Pill */}
            <div className="relative">
              <button
                onClick={() => setShowModePopover(!showModePopover)}
                className="flex items-center gap-1.5 px-2.5 py-1 bg-black hover:bg-dark-950 border border-slime-500/30 hover:border-slime-500/50 rounded-full text-xs text-dark-200 transition-colors cursor-pointer font-medium select-none"
              >
                {currentMode === 'auto' && <Sparkles size={12} className="text-slime-400" />}
                {currentMode === 'plan' && <GitBranch size={12} className="text-cyan-400" />}
                {currentMode === 'thinking' && <Brain size={12} className="text-purple-400" />}
                {currentMode === 'fast' && <Terminal size={12} className="text-orange-400" />}
                <span className="capitalize font-semibold">{currentMode} Mode</span>
                <ChevronDown size={11} className="text-dark-500" />
              </button>
              {showModePopover && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setShowModePopover(false)} />
                  <div className="absolute top-full left-0 mt-1 bg-black backdrop-blur-xl border border-slime-500/35 rounded-xl shadow-2xl py-1.5 z-50 w-56 animate-fade-in">
                    <div className="px-3 py-1 text-[10px] font-bold text-dark-500 uppercase tracking-wider border-b border-dark-800/50 mb-1">
                      Select Execution Mode
                    </div>
                    <button
                      onClick={() => {
                        setCurrentMode('auto');
                        setShowModePopover(false);
                      }}
                      className={`w-full text-left px-3 py-2 text-xs flex items-start gap-2 hover:bg-dark-800/60 transition-colors ${
                        currentMode === 'auto' ? 'text-slime-400 bg-slime-500/5 font-semibold' : 'text-dark-300'
                      }`}
                    >
                      <Sparkles size={13} className="text-slime-400 mt-0.5" />
                      <div>
                        <div>Auto Mode</div>
                        <div className="text-[10px] text-dark-500">Auto-determines loops & reasoning</div>
                      </div>
                    </button>
                    <button
                      onClick={() => {
                        setCurrentMode('plan');
                        setSettings(prev => ({ ...prev, loopEnabled: true }));
                        setShowLoopPanel(true);
                        setShowModePopover(false);
                      }}
                      className={`w-full text-left px-3 py-2 text-xs flex items-start gap-2 hover:bg-dark-800/60 transition-colors ${
                        currentMode === 'plan' ? 'text-cyan-400 bg-cyan-500/5 font-semibold' : 'text-dark-300'
                      }`}
                    >
                      <GitBranch size={13} className="text-cyan-400 mt-0.5" />
                      <div>
                        <div>Plan & Execute</div>
                        <div className="text-[10px] text-dark-500">Multi-step loops and execution</div>
                      </div>
                    </button>
                    <button
                      onClick={() => {
                        setCurrentMode('thinking');
                        setSettings(prev => ({ ...prev, loopEnabled: false }));
                        setShowLoopPanel(false);
                        setShowModePopover(false);
                      }}
                      className={`w-full text-left px-3 py-2 text-xs flex items-start gap-2 hover:bg-dark-800/60 transition-colors ${
                        currentMode === 'thinking' ? 'text-purple-400 bg-purple-500/5 font-semibold' : 'text-dark-300'
                      }`}
                    >
                      <Brain size={13} className="text-purple-400 mt-0.5" />
                      <div>
                        <div>Deep Thinking</div>
                        <div className="text-[10px] text-dark-500">Reasoning and thought sidebar</div>
                      </div>
                    </button>
                    <button
                      onClick={() => {
                        setCurrentMode('fast');
                        setSettings(prev => ({ ...prev, loopEnabled: false }));
                        setShowLoopPanel(false);
                        setShowModePopover(false);
                      }}
                      className={`w-full text-left px-3 py-2 text-xs flex items-start gap-2 hover:bg-dark-800/60 transition-colors ${
                        currentMode === 'fast' ? 'text-orange-400 bg-orange-500/5 font-semibold' : 'text-dark-300'
                      }`}
                    >
                      <Terminal size={13} className="text-orange-400 mt-0.5" />
                      <div>
                        <div>Fast Mode</div>
                        <div className="text-[10px] text-dark-500">Low-latency text responses</div>
                      </div>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="text-[11px] font-mono text-dark-400 flex items-center gap-2 select-none">
            <span>Slime AI Agent</span>
          </div>
        </div>

        {/* Textarea Area */}
        <div className="flex items-end gap-2 w-full px-1">
          {showMarkdownPreview ? (
            <div className="flex-1 min-h-[60px] max-h-[200px] overflow-y-auto bg-dark-950/60 rounded-xl px-3 py-2 text-dark-200 text-sm whitespace-pre-wrap">
              {input}
            </div>
          ) : (
            <textarea
              ref={textareaRef}
              value={input}
              onChange={(e) => {
                const val = e.target.value;
                setInput(val);
                handleTextareaResize();
                if (val.startsWith('/')) {
                  setShowSlashMenu(true);
                  setSlashFilter(val.slice(1));
                  setSlashSelectedIndex(0);
                } else {
                  setShowSlashMenu(false);
                }
              }}
              onKeyDown={handleKeyDown}
              placeholder={
                activeModel
                  ? `Message ${activeModel.name}... (Type / for commands, Tab for mode)`
                  : 'Select a model first...'
              }
              rows={1}
              className="flex-1 bg-transparent text-dark-100 placeholder-dark-500 text-sm resize-none focus:outline-none min-h-[48px] max-h-[200px] py-1.5"
              disabled={!activeModel}
            />
          )}
        </div>

        {/* Bottom Toolbar Row (Kokonut UI Model Selector + Attachment + Send) */}
        <div className="flex items-center justify-between gap-2 w-full pt-2 border-t border-dark-800/40 px-1 mt-1">
          {/* Left Controls: Model Dropdown + Attachment */}
          <div className="flex items-center gap-2 relative">
            {/* Model Selector Dropdown (Frequent Models + More models...) */}
            <div className="relative">
              <button
                onClick={() => setShowFrequentModelMenu(!showFrequentModelMenu)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-black hover:bg-dark-950 border border-slime-500/30 hover:border-slime-500/50 text-xs font-medium text-dark-200 hover:text-white transition-colors cursor-pointer"
              >
                <span className={providerColors[activeModel?.provider || ''] || 'text-slime-400'}>
                  {providerIcons[activeModel?.provider || ''] || <Bot size={14} />}
                </span>
                <span className="truncate max-w-[130px] font-semibold">{activeModel?.name || 'Select Model'}</span>
                <ChevronDown size={12} className="text-dark-400 shrink-0 opacity-70" />
              </button>

              {/* Frequent Models Dropdown */}
              {showFrequentModelMenu && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setShowFrequentModelMenu(false)} />
                  <div className="absolute bottom-full left-0 mb-1.5 bg-black backdrop-blur-xl border border-slime-500/35 rounded-2xl shadow-2xl p-1.5 z-50 min-w-56 animate-fade-in">
                    <div className="px-3 py-1.5 text-[10px] font-bold text-dark-500 uppercase tracking-wider border-b border-dark-800/60 mb-1">
                      Frequent Models
                    </div>
                    <div className="space-y-0.5 max-h-56 overflow-y-auto sidebar-scroll">
                      {frequentModels.map((model) => (
                        <button
                          key={model.id}
                          onClick={() => {
                            setActiveModel(model);
                            setShowFrequentModelMenu(false);
                          }}
                          className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs transition-colors text-left cursor-pointer ${
                            activeModel?.id === model.id
                              ? 'bg-slime-500/10 text-slime-300 font-semibold border border-slime-500/20'
                              : 'text-dark-300 hover:bg-dark-800 hover:text-white'
                          }`}
                        >
                          <div className="flex items-center gap-2 truncate">
                            <span className={providerColors[model.provider] || 'text-dark-400'}>
                              {providerIcons[model.provider] || <Bot size={13} />}
                            </span>
                            <span className="truncate">{model.name}</span>
                          </div>
                          {activeModel?.id === model.id && (
                            <Check size={14} className="text-slime-400 shrink-0" />
                          )}
                        </button>
                      ))}
                    </div>

                    <div className="h-px bg-dark-800 my-1" />

                    {/* More models... item -> opens full model popup! */}
                    <button
                      onClick={() => {
                        setShowFrequentModelMenu(false);
                        setShowModelPopover(true);
                      }}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs text-slime-400 hover:bg-slime-500/10 font-semibold transition-colors text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <Bot size={14} className="text-slime-400" />
                        <span>More models... (/model)</span>
                      </div>
                      <ChevronRight size={13} className="text-slime-400" />
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* Vertical Divider */}
            <div className="mx-0.5 h-4 w-px bg-dark-700/50" />

            {/* Attachment / Paperclip Button */}
            <div className="relative">
              <button
                className="p-1.5 text-dark-400 hover:text-white hover:bg-dark-800 rounded-lg transition-colors flex items-center justify-center cursor-pointer"
                title="Add attachment"
                onClick={() => setShowAttachmentMenu(!showAttachmentMenu)}
              >
                <Paperclip size={15} />
              </button>
              {showAttachmentMenu && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setShowAttachmentMenu(false)} />
                  <div className="absolute bottom-full left-0 mb-1.5 bg-dark-900/95 backdrop-blur-xl border border-dark-700/50 rounded-xl shadow-xl py-1 z-50 min-w-36 dropdown-animate">
                    <button
                      className="w-full flex items-center gap-2 px-3 py-2 text-xs text-dark-300 hover:bg-dark-800 hover:text-white transition-colors text-left cursor-pointer"
                      onClick={() => {
                        const imgEl = document.getElementById(isCentered ? 'image-input-centered' : 'image-input-bottom');
                        imgEl?.click();
                        setShowAttachmentMenu(false);
                      }}
                    >
                      <Image size={14} />
                      Add image
                    </button>
                    <button
                      className="w-full flex items-center gap-2 px-3 py-2 text-xs text-dark-300 hover:bg-dark-800 hover:text-white transition-colors text-left cursor-pointer"
                      onClick={() => {
                        const fileEl = document.getElementById(isCentered ? 'file-input-centered' : 'file-input-bottom');
                        fileEl?.click();
                        setShowAttachmentMenu(false);
                      }}
                    >
                      <FileText size={14} />
                      Add file
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* Push-to-talk mic button (hold to dictate) */}
            <button
              onPointerDown={(e) => {
                e.preventDefault();
                handleMicPointerDown();
              }}
              onPointerUp={handleMicPointerUp}
              onPointerLeave={handleMicPointerUp}
              disabled={!activeModel || isTranscribing}
              title={sttUsesWhisper ? 'Hold to dictate (local Whisper)' : 'Hold to dictate'}
              className={`p-1.5 rounded-lg transition-colors flex items-center justify-center cursor-pointer ${
                isRecording
                  ? 'text-red-400 bg-red-500/10 animate-pulse'
                  : isTranscribing
                  ? 'text-cyan-400 animate-pulse'
                  : 'text-dark-400 hover:text-white hover:bg-dark-800'
              }`}
            >
              {isTranscribing ? <Loader2 size={15} className="animate-spin" /> : <Mic size={15} />}
            </button>

            {/* Loop control toggle */}
            {settings.loopEnabled && (
              <button
                onClick={() => setShowLoopPanel(!showLoopPanel)}
                className={`p-1.5 rounded-lg transition-colors flex items-center justify-center cursor-pointer ${
                  showLoopPanel || loopState
                    ? 'text-green-400 bg-green-400/10'
                    : 'text-dark-400 hover:text-dark-100 hover:bg-dark-800'
                }`}
                title={showLoopPanel ? 'Hide loop controls' : 'Loop controls'}
              >
                <Terminal size={14} />
              </button>
            )}

            {/* Markdown preview toggle */}
            {input.length > 200 && (
              <button
                onClick={() => setShowMarkdownPreview(!showMarkdownPreview)}
                className={`p-1.5 rounded-lg transition-colors flex items-center justify-center cursor-pointer ${
                  showMarkdownPreview
                    ? 'text-cyan-400 bg-cyan-400/10'
                    : 'text-dark-500 hover:text-dark-200 hover:bg-dark-800'
                }`}
                title={showMarkdownPreview ? 'Edit' : 'Preview'}
              >
                <span className="text-xs flex items-center">{showMarkdownPreview ? <Pencil size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}</span>
              </button>
            )}
          </div>

          {/* Right Controls: Send / Stop Button */}
          <div className="flex items-center gap-2">
            {input.length > 500 && (
              <span className={`text-[11px] font-mono shrink-0 select-none ${input.length > 4000 ? 'text-red-400' : 'text-dark-500'}`}>
                {input.length.toLocaleString()}
              </span>
            )}

            {isLoading ? (
              <button
                type="button"
                onClick={stopStreaming}
                className="p-2 rounded-xl bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-red-400 transition-all cursor-pointer font-semibold"
                title="Stop generation"
              >
                <Square size={14} className="fill-current" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={!input.trim() || isLoading}
                className={`p-2 rounded-xl border transition-all flex items-center justify-center cursor-pointer ${
                  input.trim() && !isLoading
                    ? 'bg-slime-500 text-dark-950 border-slime-400 shadow-md shadow-slime-500/20 hover:scale-105'
                    : 'bg-dark-800/40 text-dark-600 border-dark-700/30 cursor-not-allowed opacity-50'
                }`}
                title="Send message"
              >
                <ArrowRight size={16} />
              </button>
            )}
          </div>
        </div>

        {/* Hidden File Inputs */}
        <input
          id={isCentered ? 'image-input-centered' : 'image-input-bottom'}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={async (e) => {
            const files = e.target.files;
            if (!files) return;
            
            const newAtts: Attachment[] = [];
            for (let i = 0; i < files.length; i++) {
              const f = files[i];
              const base64 = await fileToBase64(f);
              const dataUrl = `data:${f.type};base64,${base64}`;
              newAtts.push({
                id: `img-${Date.now()}-${i}`,
                type: 'image',
                name: f.name,
                mimeType: f.type,
                size: f.size,
                url: dataUrl,
              });
            }
            setAttachments([...attachments, ...newAtts]);
            e.target.value = '';
          }}
        />
        <input
          id={isCentered ? 'file-input-centered' : 'file-input-bottom'}
          type="file"
          multiple
          className="hidden"
          onChange={async (e) => {
            const files = e.target.files;
            if (!files) return;
            const newAtts: Attachment[] = [];
            for (let i = 0; i < files.length; i++) {
              const f = files[i];
              // Data URL for every type: object URLs die on reload, so
              // they can never survive a page refresh.
              const base64 = await fileToBase64(f);
              const dataUrl = `data:${f.type};base64,${base64}`;
              newAtts.push({
                id: `file-${Date.now()}-${i}`,
                type: 'file',
                name: f.name,
                mimeType: f.type,
                size: f.size,
                url: dataUrl,
              });
            }
            setAttachments([...attachments, ...newAtts]);
            e.target.value = '';
          }}
        />
      </div>
    );
  };

  const currentProvider = providers.find((p) => p.id === activeModel?.provider);

  const providerIcons: Record<string, React.ReactNode> = {
    ollama: <Cpu size={16} />,
    lmstudio: <Bot size={16} />,
    openrouter: <Globe size={16} />,
    openai: <Brain size={16} />,
    anthropic: <Brain size={16} />,
    gemini: <Brain size={16} />,
    grok: <Brain size={16} />,
    omniroute: <Server size={16} />,
    nvidia: <Zap size={16} />,
  };

  const providerColors: Record<string, string> = {
    ollama: 'text-orange-400',
    lmstudio: 'text-purple-400',
    openrouter: 'text-cyan-400',
    openai: 'text-slime-400',
    anthropic: 'text-orange-400',
    gemini: 'text-rose-400',
    grok: 'text-dark-100',
    omniroute: 'text-emerald-400',
    nvidia: 'text-green-400',
  };

  const allModels = providers.flatMap((p) => p.models);
  
  // Arena-style: filter models by capability when attachments are present
  const capFilters = getCapabilityFilters(attachments);
  const hasCapFilter = Object.keys(capFilters).length > 0;
  const capableModels = hasCapFilter ? filterModelsByCapabilities(allModels, capFilters) : allModels;
  const capableModelIds = new Set(capableModels.map(m => m.id));

return (
    <div className="flex-1 flex flex-col bg-dark-900 min-w-0">
      {/* Chat Header - Sticky at top */}
      <div className="sticky top-0 z-20 flex items-center gap-3 px-4 py-3 bg-dark-800/65 backdrop-blur-xl border-b border-dark-700/30" style={{ borderBottomColor: 'rgba(34,197,94,0.12)' }}>
        <button
            onClick={() => setIsSidebarOpen(true)}
            className="lg:hidden p-2 text-dark-500 hover:text-dark-200 hover:bg-dark-700/40 rounded-lg transition-colors focus-ring-a11y"
            title="Toggle sidebar"
          >
          <Menu size={20} />
        </button>

        {/* Conversation Title or Brand */}
        <div className="flex items-center gap-3 flex-1 min-w-0">
          {activeConversation && activeConversation.messages.length > 0 ? (
            <>
              <h2 className="text-sm font-semibold text-white truncate max-w-xs md:max-w-md select-none">
                {activeConversation.title}
              </h2>
              {activeModel && (
                <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-medium bg-dark-900/60 border border-dark-700/40 text-dark-300 select-none ds-badge">
                  <span className={`w-1.5 h-1.5 rounded-full ${providerColors[activeModel.provider] || 'bg-slime-400'} animate-pulse`} />
                  {activeModel.name}
                </span>
              )}
              {hasLineage(conversations) && (
                <button
                  type="button"
                  onClick={() => setShowColonyTree(true)}
                  className="hidden sm:flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-medium bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 hover:bg-cyan-500/20 transition-colors cursor-pointer select-none"
                  title="View conversation lineage (colony tree)"
                >
                  <Network size={11} />
                  Colony
                </button>
              )}
            </>
          ) : (
            <span className="text-xs font-bold tracking-wider select-none uppercase" style={{ color: 'var(--accent-color, #22c55e)' }}>
              Slime AI Agent
            </span>
          )}
        </div>

        {/* Temperature Slider */}
        <div className="relative">
          <button
            onClick={() => setShowTemperature(!showTemperature)}
            className="flex items-center gap-1 px-2.5 py-1 bg-dark-900/30 border border-dark-700/30 hover:border-slime-500/20 text-dark-400 hover:text-dark-100 rounded-lg transition-all duration-200"
            title={`Temperature: ${settings.temperature}`}
          >
            <span className="text-[10px] uppercase font-bold text-dark-500 tracking-wider">temp:</span>
            <span className="text-xs font-mono font-semibold">{settings.temperature.toFixed(1)}</span>
          </button>
          {showTemperature && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setShowTemperature(false)} />
              <div className="absolute top-full right-0 mt-1 p-3 bg-dark-800/95 backdrop-blur-xl border border-dark-700/30 rounded-lg shadow-xl z-50 min-w-48">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs text-dark-400">Temperature</span>
                  <span className="text-xs text-dark-100 font-mono">{settings.temperature.toFixed(1)}</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="2"
                  step="0.1"
                  value={settings.temperature}
                  onChange={(e) => setSettings(s => ({ ...s, temperature: parseFloat(e.target.value) }))}
                  className="w-full h-2 bg-dark-700 rounded-lg appearance-none cursor-pointer accent-slime-500"
                />
                <div className="flex justify-between mt-1">
                  <span className="text-[10px] text-dark-600">Precise</span>
                  <span className="text-[10px] text-dark-600">Balanced</span>
                  <span className="text-[10px] text-dark-600">Creative</span>
                </div>
              </div>
            </>
          )}
        </div>

        {/* RAG knowledge base attach */}
        <div className="relative">
          <button
            onClick={() => setShowRagPicker(!showRagPicker)}
            className={`flex items-center gap-1.5 px-2.5 py-1 bg-dark-900/30 border rounded-lg transition-all duration-200 cursor-pointer ${
              attachedKb
                ? 'text-slime-400 border-slime-500/30'
                : 'text-dark-400 hover:text-dark-100 hover:border-slime-500/20 border-dark-700/30'
            }`}
            title="Attach a knowledge base to this conversation"
          >
            <Database size={14} />
            {attachedKb && (
              <span className="text-[10px] font-mono font-semibold max-w-24 truncate">{attachedKb.name}</span>
            )}
          </button>
          {showRagPicker && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setShowRagPicker(false)} />
              <div className="absolute top-full right-0 mt-1 z-50 min-w-52 bg-dark-800/95 backdrop-blur-xl border border-dark-700/30 rounded-lg shadow-xl p-1.5">
                <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-dark-500">
                  Attach knowledge base
                </div>
                <button
                  onClick={() => attachKnowledgeBase(undefined)}
                  className={`w-full flex items-center gap-2 px-2 py-1.5 text-xs rounded transition-colors cursor-pointer ${
                    !attachedKb ? 'text-slime-400 bg-slime-400/10' : 'text-dark-300 hover:bg-dark-700/40'
                  }`}
                >
                  None
                </button>
                {knowledgeBases.map(kb => (
                  <button
                    key={kb.id}
                    onClick={() => attachKnowledgeBase(kb.id)}
                    className={`w-full flex items-center gap-2 px-2 py-1.5 text-xs rounded transition-colors cursor-pointer ${
                      attachedKb?.id === kb.id ? 'text-slime-400 bg-slime-400/10' : 'text-dark-300 hover:bg-dark-700/40'
                    }`}
                  >
                    <Database size={12} className="shrink-0" />
                    <span className="truncate">{kb.name}</span>
                  </button>
                ))}
                {knowledgeBases.length === 0 && (
                  <p className="px-2 py-1.5 text-[10px] text-dark-500">
                    No knowledge bases yet — import documents in the RAG panel.
                  </p>
                )}
              </div>
            </>
          )}
        </div>

        {/* System Prompt Preview */}
        <div className="relative">
          <button
            onClick={() => setShowSystemPrompt(!showSystemPrompt)}
            className="p-1.5 text-dark-500 hover:text-dark-200 hover:bg-dark-700/40 rounded transition-colors"
            title="View custom system prompt"
          >
            <Sparkles size={14} />
          </button>
          {showSystemPrompt && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setShowSystemPrompt(false)} />
              <div className="absolute top-full right-0 mt-1.5 p-4 bg-dark-800/98 backdrop-blur-xl border border-dark-700/40 rounded-xl shadow-2xl z-50 w-80 dropdown-animate">
                <div className="flex items-center gap-2 mb-2.5 pb-2 border-b border-dark-700/30">
                  <Sparkles size={13} className="text-purple-400 fill-purple-400/20" />
                  <span className="text-xs font-bold text-dark-200 uppercase tracking-wider">Custom System Prompt</span>
                </div>
                <div className="text-xs text-dark-400 whitespace-pre-wrap max-h-48 overflow-y-auto sidebar-scroll pr-1 leading-relaxed">
                  {settings.systemPrompt || (
                    <span className="text-dark-600 italic">No custom instructions set.</span>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Reminders bell */}
        <ReminderBell />

        {/* Unified Chat Controls */}
        {activeConversation && activeConversation.messages.length > 0 && (
          <div className="flex items-center gap-1.5 ml-auto border-l border-dark-700/30 pl-3">
            {/* Search */}
            <div className="relative">
              <button
                onClick={() => setShowSearch(!showSearch)}
                className={`p-1.5 rounded transition-colors ${showSearch ? 'text-slime-400 bg-slime-400/10' : 'text-dark-500 hover:text-dark-200 hover:bg-dark-700/40'}`}
                title="Search in conversation"
              >
                <Search size={14} />
              </button>
              {showSearch && (
                <div className="absolute top-full right-0 mt-1 z-50">
                  <div className="flex items-center gap-1 bg-dark-800/95 backdrop-blur-xl border border-dark-700/30 rounded-lg px-2 py-1 shadow-lg">
                    <Search size={12} className="text-dark-500" />
                    <input
                      type="text"
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      placeholder="Search messages..."
                      className="bg-transparent text-dark-100 text-xs placeholder-dark-600 focus:outline-none w-40"
                      autoFocus
                    />
                    {searchInput && (
                      <button onClick={() => setSearchInput('')} className="text-dark-500 hover:text-dark-200">
                        <X size={12} />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Quick Prompts */}
            <div className="relative">
              <button
                onClick={() => setShowQuickPrompts(!showQuickPrompts)}
                className={`p-1.5 rounded transition-colors ${showQuickPrompts ? 'text-slime-400 bg-slime-400/10' : 'text-dark-500 hover:text-dark-200 hover:bg-dark-700/40'}`}
                title="Quick prompts"
              >
                <Library size={14} />
              </button>
              {showQuickPrompts && (
                <div className="absolute top-full right-0 mt-1 z-50 bg-dark-800/95 backdrop-blur-xl border border-dark-700/30 rounded-lg shadow-xl w-64">
                  <div className="p-2">
                    <div className="text-xs text-dark-500 px-2 py-1 border-b border-dark-700/30 mb-1.5">Quick Prompts</div>

                    {/* Save the current input as a reusable prompt */}
                    <div className="flex gap-1.5 px-1 mb-1.5">
                      <input
                        type="text"
                        value={promptName}
                        onChange={(e) => setPromptName(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && saveQuickPrompt()}
                        placeholder={input.trim() ? derivePromptName(input) : 'Type a message to save…'}
                        className="flex-1 min-w-0 bg-dark-900 border border-dark-700/50 rounded-lg px-2 py-1 text-xs text-dark-100 placeholder-dark-600 focus:outline-none focus:border-slime-500/40"
                      />
                      <button
                        onClick={saveQuickPrompt}
                        disabled={!input.trim()}
                        className="px-2 py-1 text-[10px] font-bold uppercase tracking-wide rounded-lg bg-slime-400/10 text-slime-400 hover:bg-slime-400/20 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                        title="Save current input as a quick prompt"
                      >
                        Save
                      </button>
                    </div>

                    <div className="max-h-56 overflow-y-auto flex flex-col gap-0.5">
                      {settings.quickPrompts.map(prompt => (
                        <div key={prompt.id} className="group flex items-center gap-1">
                          <button
                            onClick={() => {
                              setInput(prompt.content);
                              setShowQuickPrompts(false);
                              textareaRef.current?.focus();
                            }}
                            className="flex-1 min-w-0 text-left px-2 py-1.5 text-xs text-dark-300 hover:bg-dark-700/40 rounded transition-colors truncate"
                            title={prompt.content}
                          >
                            {prompt.name}
                          </button>
                          <button
                            onClick={() => removeQuickPrompt(prompt.id)}
                            className="p-1 text-dark-600 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                            title="Delete prompt"
                          >
                            <X size={12} />
                          </button>
                        </div>
                      ))}
                      {settings.quickPrompts.length === 0 && (
                        <p className="text-xs text-dark-500 text-center py-2">
                          No saved prompts. Type a message, then save it here.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Timestamp toggle */}
            <button
              onClick={() => setSettings(s => ({ ...s, showTimestamps: !s.showTimestamps }))}
              className={`p-1.5 rounded transition-colors ${settings.showTimestamps ? 'text-cyan-400 bg-cyan-400/10' : 'text-dark-500 hover:text-dark-200 hover:bg-dark-700/40'}`}
              title={settings.showTimestamps ? 'Hide timestamps' : 'Show timestamps'}
            >
              <Clock size={14} />
            </button>

            {/* Token cost toggle */}
            <button
              onClick={() => setSettings(s => ({ ...s, showCostEstimate: !s.showCostEstimate }))}
              className={`p-1.5 rounded transition-colors ${settings.showCostEstimate ? 'text-slime-400 bg-slime-400/10' : 'text-dark-500 hover:text-dark-200 hover:bg-dark-700/40'}`}
              title={settings.showCostEstimate ? 'Hide cost/token info' : 'Show cost and token count'}
            >
              <span className="text-xs font-mono font-bold">$</span>
            </button>

            <button
              onClick={() => {
                if (activeConversation) {
                  toggleMemoryEnabled(activeConversation.id);
                }
              }}
              className={`p-1.5 rounded transition-colors ${
                activeConversation?.memoryEnabled 
                  ? 'text-purple-400 bg-purple-400/10' 
                  : 'text-dark-500 hover:text-dark-200 hover:bg-dark-700/40'
              }`}
              title={activeConversation?.memoryEnabled ? 'Memory enabled for this conversation' : 'Enable memory for this conversation'}
            >
              <Brain size={14} />
            </button>

            {/* Conversation menu dropdown */}
            <div className="relative">
              <button
                onClick={() => setShowConvMenu(!showConvMenu)}
                className={`p-1.5 rounded transition-colors ${showConvMenu ? 'text-dark-100 bg-dark-700/40' : 'text-dark-500 hover:text-dark-200 hover:bg-dark-700/40'}`}
              >
                <MoreVertical size={14} />
              </button>
              {showConvMenu && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setShowConvMenu(false)} />
                  <div className="absolute top-full right-0 mt-1 z-50 bg-dark-800/95 backdrop-blur-xl border border-dark-700/30 rounded-lg shadow-xl min-w-40 py-1">
                    <button
                      onClick={() => {
                        duplicateConversation(activeConversation.id);
                        setShowConvMenu(false);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-sm text-dark-300 hover:bg-dark-700/40"
                    >
                      <CopyIcon size={14} /> Duplicate
                    </button>
                    <button
                      onClick={() => {
                        setEditingTitle(true);
                        setTitleInput(activeConversation.title);
                        setShowConvMenu(false);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-sm text-dark-300 hover:bg-dark-700/40"
                    >
                      <Pencil size={14} /> Rename
                    </button>
                    <button
                      onClick={() => {
                        togglePinConversation(activeConversation.id);
                        setShowConvMenu(false);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-sm text-dark-300 hover:bg-dark-700/40"
                    >
                      <Pin size={14} /> {activeConversation.isPinned ? 'Unpin' : 'Pin'}
                    </button>
                    <button
                      onClick={() => {
                        // Build a Markdown file and trigger a browser download.
                        // The focused context owns the data; the UI owns the IO.
                        const md = exportConversationMarkdown(activeConversation.id);
                        if (md) {
                          const blob = new Blob([md], { type: 'text/markdown' });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = `${activeConversation.title.replace(/[^a-z0-9]/gi, '_') || 'conversation'}.md`;
                          a.click();
                          URL.revokeObjectURL(url);
                        }
                        setShowConvMenu(false);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-sm text-dark-300 hover:bg-dark-700/40"
                    >
                      <Download size={14} /> Export Markdown
                    </button>
                    <button
                      onClick={() => {
                        // PDF export: reuse the Markdown content via a print
                        // window (browser-native PDF export). The previous
                        // monolithic implementation did the same.
                        const md = exportConversationMarkdown(activeConversation.id);
                        if (md) {
                          const printWindow = window.open('', '_blank');
                          if (printWindow) {
                            printWindow.document.write(
                              `<html><head><title>${activeConversation.title}</title></head><body><pre>${md}</pre></body></html>`
                            );
                            printWindow.document.close();
                            printWindow.print();
                          }
                        }
                        setShowConvMenu(false);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-sm text-dark-300 hover:bg-dark-700/40"
                    >
                      <Download size={14} /> Export PDF
                    </button>
                    <button
                      onClick={() => {
                        clearConversationMessages(activeConversation.id);
                        setShowConvMenu(false);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-sm text-red-400 hover:bg-red-900/20 border-t border-dark-700/30"
                    >
                      <Trash2 size={14} /> Clear Messages
                    </button>
                    <button
                      onClick={() => {
                        deleteConversation(activeConversation.id);
                        setShowConvMenu(false);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-sm text-red-400 hover:bg-red-900/20 rounded-b-lg border-t border-dark-700/30"
                    >
                      <Trash2 size={14} /> Delete
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Colony Tree — conversation lineage overlay */}
      {showColonyTree && (
        <ColonyTreeView
          conversations={conversations}
          activeConversationId={activeConversationId}
          onSelect={(id) => {
            setActiveConversation(id);
            setShowColonyTree(false);
          }}
          onClose={() => setShowColonyTree(false)}
        />
      )}

      {/* Messages Area */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto min-h-0 relative scroll-smooth">
        {/* Active Top Status */}
        {isExecutingTool && activeTools.length > 0 && (
          <div className="sticky top-4 z-10 p-2 inset-x-0 flex justify-center pointer-events-none">
            <div className="flex items-center gap-2 px-4 py-2 bg-dark-900/60 border border-slime-500/20 backdrop-blur-md rounded-full text-xs text-cyan-300 shadow-xl pointer-events-auto">
              <div className="w-2 h-2 rounded-full bg-slime-400 animate-pulse" />
              <span>Agent Step {activeConversation?.agentSteps?.length || 1}: {activeTools.join(', ')}...</span>
            </div>
          </div>
        )}
        {!activeConversation || activeConversation.messages.length === 0 ? (
          /* Empty State - Modern premium centered greeting and input area */
          <div className="flex flex-col items-center justify-center min-h-full px-4 text-center max-w-2xl mx-auto py-8 pt-16 pb-12 sm:pt-20 sm:pb-16">
            <div className="mb-4 relative">
              <SlimeCompanion size="lg" mood={companionMood} bubblePlacement="auto" />
            </div>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white mb-2 select-none font-display">
              What can I synthesize for you?
            </h1>
            <p className="text-dark-400 max-w-md mb-6 text-xs sm:text-sm select-none font-mono">
              Cybernetic Bio-Vault Intelligence & Autonomous Orchestration
            </p>

            {/* Centered Input Box */}
            <div className="w-full mb-8 relative text-left">
              {attachments.length > 0 && (
                <div className="mb-2 animate-fade-in-down">
                  <AttachmentInput
                    attachments={attachments}
                    onAttachmentsChange={setAttachments}
                  />
                </div>
              )}
              {renderInputArea(true)}
            </div>

            {/* Suggestion Models flat below */}
            {allModels.length > 0 && (
              <div className="w-full">
                <div className="text-[10px] font-bold text-dark-500 uppercase tracking-wider mb-3 select-none">Suggested local & cloud models</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full">
                  {(() => {
                    const recentModelIds = settings.recentModels.slice(0, 4);
                    const recentModels = recentModelIds
                      .map(id => allModels.find(m => m.id === id))
                      .filter((m): m is ModelInfo => m !== undefined);
                    
                    const usedIds = new Set(recentModels.map(m => m.id));
                    const otherModels = allModels.filter(m => !usedIds.has(m.id));
                    const suggestedModels = [...recentModels, ...otherModels].slice(0, 4);
                    
                    return suggestedModels.map((model) => {
                      const prov = providers.find((p) => p.id === model.provider);
                      const isRecent = settings.recentModels.includes(model.id);
                      return (
                        <button
                          key={model.id}
                          onClick={() => {
                            setActiveModel(model);
                          }}
                          className="flex items-center gap-3 p-3 bg-black hover:bg-dark-950 border border-slime-500/25 hover:border-slime-500/50 rounded-xl text-left transition-all shadow-md shadow-black"
                        >
                          <span className={providerColors[model.provider]}>
                            {providerIcons[model.provider]}
                          </span>
                          <div className="min-w-0">
                            <div className="text-sm text-dark-100 truncate">
                              {model.name.length > 28
                                ? model.name.slice(0, 28) + '...'
                                : model.name}
                            </div>
                            <div className="text-xs text-dark-500 flex items-center gap-1">
                              {prov?.name}
                              {isRecent && (
                                <span className="text-cyan-400">• Recent</span>
                              )}
                            </div>
                          </div>
                        </button>
                      );
                    });
                  })()}
                </div>
              </div>
            )}

            {allModels.length === 0 && (
              <div className="text-sm text-dark-500">
                <p>Make sure Ollama or LM Studio is running locally, or configure OpenRouter in settings.</p>
              </div>
            )}
          </div>
        ) : (
          /* Messages */
          <div 
            className={`mx-auto py-4 chat-container-transition w-full ${
              activeConversation.messages.length > 0 
                ? 'max-w-6xl px-4 md:px-8' 
                : 'max-w-3xl px-4'
            }`} 
            ref={messagesContainerRef}
          >
            {/* Web Search Prompt - shows when pending web search is detected */}
            {pendingWebSearch && (
              <div className="px-4 py-3 mb-2 animate-slide-in-down">
                <div className="flex items-center gap-3 p-4 rounded-xl bg-gradient-to-r from-violet-600/30 to-indigo-600/30 border-2 border-violet-500/50 shadow-lg shadow-violet-900/20">
                  <div className="p-2.5 rounded-lg bg-violet-600/40">
                    <Bug size={24} className="text-violet-300" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-white flex items-center gap-2">
                      <span className="text-violet-300 flex items-center gap-1"><Search size={14} aria-hidden="true" /> Web Search:</span>
                      <span className="text-white">"{pendingWebSearch}"</span>
                    </p>
                    <p className="text-xs text-gray-400 mt-1">
                      Click "Open Scraper" to select pages and save to vault
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      onOpenScraper?.();
                    }}
                    className="flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold
                               bg-violet-600 hover:bg-violet-500 text-white transition-all hover:scale-105 shadow-lg shrink-0"
                  >
                    <Bug size={16} />
                    Open Scraper
                    <ArrowRight size={14} />
                  </button>
                  <button
                    onClick={() => setPendingWebSearch(null)}
                    className="p-2.5 rounded-lg hover:bg-white/10 text-gray-400 hover:text-white transition-colors shrink-0"
                    title="Dismiss"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>
            )}

            {listItems.map((listItem, index) => {
                    if (listItem.type === 'grouped-tools') {
                      return (
                        <div
                          key={listItem.id}
                          className="flex gap-4 px-4 py-1.5 group relative animate-msg-appear rounded-2xl"
                        >
                          <div className="shrink-0 w-8" />
                          <div className="flex-1 min-w-0">
                            <AgenticWorkflowBlock
                              toolMessages={listItem.toolMessages}
                              allMessages={messages}
                            />
                          </div>
                        </div>
                      );
                    }

                    const message = listItem.message;
                    const isHighlighted = searchInput && message.content.toLowerCase().includes(searchInput.toLowerCase());
                    const prevItem = index > 0 ? listItems[index - 1] : null;
                    const prevMessage = prevItem?.type === 'message' ? prevItem.message : null;
                    const isConsecutive = prevMessage && prevMessage.role === message.role;
                    
                    let isSameTurn = false;
                    if (message.role === 'assistant') {
                      for (let i = index - 1; i >= 0; i--) {
                        const prevItem = listItems[i];
                        if (prevItem.type === 'message') {
                          if (prevItem.message.role === 'user') {
                            break;
                          }
                          if (prevItem.message.role === 'assistant') {
                            isSameTurn = true;
                            break;
                          }
                        }
                      }
                    }
                    
                    const lastUserMsgId = [...messages].reverse().find(m => m.role === 'user')?.id;
                    const isLastUserMessage = message.role === 'user' && message.id === lastUserMsgId;
                    const isUser = message.role === 'user';
                    const isTool = message.role === 'tool';
                    
                    const displayContent = message.content;
                      
                    const hasContent = displayContent.trim() !== '';
                    const hasAttachments = isUser && message.attachments && message.attachments.length > 0;
                    const hasCodeBlocks = !isUser && message.assistantSidebar?.coding?.blocks && message.assistantSidebar.coding.blocks.length > 0;
                    const isEditing = editingMessageId === message.id;

                    // Failed assistant turns have empty content; still render
                    // them so the error (and retry) is visible in the chat.
                    const shouldRenderBubble = hasContent || hasAttachments || hasCodeBlocks || isEditing || (!isUser && !!message.error);

                    return (
                      <div
                        key={message.id}
                        className={`flex w-full ${
                          isUser ? 'justify-end' : 'justify-start'
                        } px-4 py-2 group relative animate-msg-appear ${
                          isConsecutive ? 'py-0.5' : 'py-3'
                        }`}
                      >
                        {/* Wrapper for side alignment and avatar spacing */}
                        <div className={`flex gap-3 items-start ${
                          message.compareResponses ? 'w-full max-w-full' : 'max-w-[85%] sm:max-w-[80%]'
                        } ${
                          isUser ? 'flex-row-reverse' : 'flex-row'
                        }`}>
                          
                          {/* Avatar - Only shown for assistant and tool, and only if not consecutive/same-turn/comparison */}
                          {!isUser && !message.compareResponses && (
                            <div className="shrink-0 mt-0.5">
                              {(isConsecutive || isSameTurn) ? (
                                <div className="w-8" />
                              ) : isTool ? (
                                <div className="w-8 h-8 rounded-full bg-dark-800 border border-dark-700/50 flex items-center justify-center">
                                  <Bot size={16} className="text-dark-400" />
                                </div>
                              ) : (
                                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-slime-400 to-teal-500 flex items-center justify-center">
                                  <Sparkles size={16} className="text-dark-900" />
                                </div>
                              )}
                            </div>
                          )}

                          {/* Message Content Container */}
                          <div className={`flex-1 min-w-0 flex flex-col ${
                            isUser ? 'items-end' : 'items-start'
                          }`}>
                            
                            {/* Metadata / Header Row (No "You" or "Assistant" text) */}
                            {!isTool && !isSameTurn && (
                              <div className="flex items-center gap-2 mb-1.5 flex-wrap px-1">
                                {!isUser && (
                                  <span className="text-sm font-semibold text-white">
                                    {message.model ? (message.model.length > 30 ? message.model.slice(0, 30) + '...' : message.model) : 'Assistant'}
                                  </span>
                                )}
                                
                                {settings.showTimestamps && (
                                  <span className="text-xs text-dark-500">
                                    {new Date(message.timestamp).toLocaleTimeString()}
                                  </span>
                                )}
                                
                                {!isUser && message.responseTime && (
                                  <span className="text-xs text-dark-600">
                                    ({Math.round(message.responseTime / 1000)}s)
                                  </span>
                                )}
                                
                                {!isUser && message.usage && settings.showCostEstimate && (
                                  <span className="text-xs text-dark-600">
                                    {formatTokenCount(message.usage.totalTokens)} tokens • {formatCost(calculateMessageCost(message.provider, message.model, message.usage))}
                                  </span>
                                )}
                                
                                {!isUser && message.isStreaming && (
                                  <span className="flex items-center text-slime-400">
                                    <AITextLoading
                                      activeBlock={message.assistantSidebar?.activeBlock}
                                      interval={2500}
                                      size="sm"
                                      compact
                                    />
                                  </span>
                                )}
                                
                                 {!isUser && message.error && (
                                   <span className="flex items-center gap-1 text-xs text-red-400">
                                     <AlertTriangle size={12} />
                                     Error
                                     <button
                                       onClick={retryLastMessage}
                                       className="ml-1 text-slime-400 hover:text-slime-300"
                                       title="Retry"
                                     >
                                       <RotateCcw size={12} />
                                     </button>
                                   </span>
                                 )}

                                 {/* Message actions (hover) */}
                                 {isUser && (
                                   <div className="flex items-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity ml-2">
                                     {isLastUserMessage && (
                                       <button
                                         onClick={() => {
                                           setEditingMessageId(message.id);
                                           setEditContent(message.content);
                                         }}
                                         className="p-1 text-dark-500 hover:text-dark-100 transition-colors"
                                         title="Edit and resend"
                                       >
                                         <Edit3 size={12} />
                                       </button>
                                     )}
                                     <button
                                       onClick={() => branchConversation(message.id)}
                                       className="p-1 text-dark-500 hover:text-dark-100 transition-colors"
                                       title="Continue from here as new chat"
                                     >
                                       <GitBranch size={12} />
                                     </button>
                                   </div>
                                 )}
                               </div>
                             )}

                             {/* Actual Message Bubble */}
                             {isTool ? (
                               <details className="w-full bg-dark-900/40 border border-dark-700/50 rounded-lg overflow-hidden backdrop-blur-sm cursor-pointer group">
                                 <summary className="px-4 py-2 text-xs text-dark-400 select-none group-hover:text-dark-300 focus:outline-none">
                                   Observed Tool Output (ID: {message.toolCallId?.slice(0, 8) || 'N/A'})
                                 </summary>
                                 <div className="px-4 py-3 border-t border-dark-700/40 text-xs text-dark-500 font-mono whitespace-pre-wrap mt-0 bg-dark-900/60 max-h-96 overflow-y-auto">
                                   {message.content}
                                 </div>
                               </details>
                             ) : message.compareResponses ? (
                               renderCompareResponses(message)
                             ) : shouldRenderBubble ? (
                               <div className={isUser
                                 ? `w-fit text-left px-5 py-3.5 rounded-2xl shadow-md msg-user rounded-tr-none border border-slime-500/20 ${isHighlighted ? 'bg-yellow-900/20' : ''}`
                                 : `w-full text-left text-dark-100 py-1 ${isHighlighted ? 'bg-yellow-900/20' : ''}`
                               }>
                                 
                                 {editingMessageId === message.id ? (
                                   <div className="mt-1 min-w-[280px] sm:min-w-[400px]">
                                     <textarea
                                       value={editContent}
                                       onChange={(e) => setEditContent(e.target.value)}
                                       className="w-full bg-dark-800 border border-dark-700/50 rounded-lg px-3 py-2 text-dark-100 text-sm resize-none focus:outline-none focus:border-slime-500/40"
                                       rows={3}
                                       autoFocus
                                     />
                                     <div className="flex gap-2 mt-2">
                                       <button
                                         onClick={async () => {
                                           await editLastMessage(editContent);
                                           setEditingMessageId(null);
                                         }}
                                         className="px-3 py-1 btn-send text-dark-900 text-xs rounded-lg font-medium"
                                       >
                                         Resend
                                       </button>
                                       <button
                                         onClick={() => setEditingMessageId(null)}
                                         className="px-3 py-1 bg-dark-700 hover:bg-dark-600 text-dark-100 text-xs rounded-lg"
                                       >
                                         Cancel
                                       </button>
                                     </div>
                                   </div>
                                 ) : (
                                   <div className="text-dark-200">
                                     {isUser ? (
                                       <div className="space-y-2">
                                         {message.attachments && message.attachments.length > 0 && (
                                           <div className="flex flex-wrap gap-2 mb-2">
                                             {message.attachments.map((att, idx) => (
                                               att.type === 'image' ? (
                                                 <img
                                                   key={idx}
                                                   src={att.url}
                                                   alt={att.name}
                                                   className="max-w-xs max-h-48 rounded-lg border border-dark-700/50"
                                                 />
                                               ) : (
                                                 <div key={idx} className="flex items-center gap-2 bg-dark-800/70 px-3 py-2 rounded-lg border border-dark-700/40">
                                                   <FileText size={16} className="text-dark-400" />
                                                   <span className="text-sm text-dark-300">{att.name}</span>
                                                 </div>
                                               )
                                             ))}
                                           </div>
                                         )}
                                         <div className="whitespace-pre-wrap text-dark-100">
                                           {message.content}
                                         </div>
                                       </div>
                                     ) : (
                                       <>
                                         {/* Render Thinking Block inline if present */}
                                         {!isUser && message.assistantSidebar?.thinking && (
                                           <ThinkingSidebar content={message.assistantSidebar.thinking} />
                                         )}

                                         {message.error ? (
                                           <div className="w-full my-1 rounded-xl border border-red-500/30 bg-red-950/20 overflow-hidden">
                                             <div className="flex items-start gap-3 px-4 py-3">
                                               <SlimeDoodle variant="glitch" size={52} className="shrink-0 mt-0.5" />
                                               <div className="min-w-0 flex-1">
                                                 <div className="text-xs font-semibold text-red-300 mb-1">
                                                   Response failed
                                                 </div>
                                                 <div className="text-xs text-red-200/80 font-mono break-words">
                                                   {message.error}
                                                 </div>
                                                 <button
                                                   onClick={retryLastMessage}
                                                   className="mt-2.5 flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono font-bold bg-slime-500 text-dark-950 hover:bg-slime-400 active:scale-95 transition-all cursor-pointer"
                                                 >
                                                   <RotateCcw size={12} /> Retry
                                                 </button>
                                               </div>
                                             </div>
                                           </div>
                                         ) : message.isStreaming && !message.content && !message.assistantSidebar?.thinking ? (
                                           <div className="py-4">
                                             <AITextLoading
                                               activeBlock={message.assistantSidebar?.activeBlock}
                                               interval={2500}
                                               size="md"
                                             />
                                           </div>
                                         ) : (
                                           <MarkdownRenderer content={message.content} />
                                         )}
                                         
                                         {/* Assistant Response Actions Row */}
                                         {!isUser && !message.isStreaming && (
                                           <div className="flex items-center gap-3 mt-3 pt-2 border-t border-dark-700/20 text-xs text-dark-500">
                                             {/* Copy Button */}
                                             <button
                                               onClick={() => copyMessageToClipboard(message.content)}
                                               className="flex items-center gap-1 hover:text-dark-200 transition-colors btn-press animate-msg-appear"
                                               title="Copy response"
                                             >
                                               {_copiedMessageId === message.id ? (
                                                 <>
                                                   <Check size={12} className="copy-pulse text-slime-400" />
                                                   <span className="text-slime-400">Copied</span>
                                                 </>
                                               ) : (
                                                 <>
                                                   <Copy size={12} />
                                                   <span>Copy</span>
                                                 </>
                                               )}
                                             </button>
                                             
                                              {/* Listen Button (TTS) */}
                                               {speakingMessageId === message.id ? (
                                                 <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-slime-950/40 border border-slime-500/30 animate-msg-appear">
                                                   <span className="flex items-end gap-0.5 h-3 px-0.5">
                                                     <span className={`w-0.5 h-3 bg-slime-400 rounded-full ${isSpeakingPaused ? '' : 'animate-pulse'}`} />
                                                     <span className={`w-0.5 h-2 bg-slime-400 rounded-full ${isSpeakingPaused ? '' : 'animate-pulse [animation-delay:150ms]'}`} />
                                                     <span className={`w-0.5 h-3 bg-slime-400 rounded-full ${isSpeakingPaused ? '' : 'animate-pulse [animation-delay:300ms]'}`} />
                                                   </span>
                                                   {speechChunkInfo && (
                                                     <span className="text-[10px] font-mono text-slime-400 font-medium">
                                                       {speechChunkInfo.current}/{speechChunkInfo.total}
                                                     </span>
                                                   )}
                                                   <button
                                                     onClick={pauseResumeSpeak}
                                                     className="flex items-center gap-1 text-[11px] text-slime-400 hover:text-slime-300 transition-colors btn-press cursor-pointer px-1 py-0.5 rounded hover:bg-slime-500/20"
                                                     title={isSpeakingPaused ? 'Resume reading' : 'Pause reading'}
                                                   >
                                                     {isSpeakingPaused ? <Play size={11} /> : <Pause size={11} />}
                                                     <span>{isSpeakingPaused ? 'Resume' : 'Pause'}</span>
                                                   </button>
                                                   <button
                                                     onClick={() => toggleSpeak(message.id, message.content)}
                                                     className="flex items-center gap-1 text-[11px] text-red-400 hover:text-red-300 transition-colors btn-press cursor-pointer px-1 py-0.5 rounded hover:bg-red-500/20"
                                                     title="Stop reading"
                                                   >
                                                     <Square size={11} />
                                                     <span>Stop</span>
                                                   </button>
                                                 </div>
                                               ) : (
                                                 <button
                                                   onClick={() => toggleSpeak(message.id, message.content)}
                                                   className="flex items-center gap-1 hover:text-dark-200 transition-colors btn-press animate-msg-appear cursor-pointer"
                                                   title="Read aloud"
                                                 >
                                                   <Volume2 size={12} />
                                                   <span>Listen</span>
                                                 </button>
                                               )}

                                              {/* Regenerate Button */}
                                             <button
                                               onClick={() => regenerateResponse(message.id)}
                                               disabled={isLoading}
                                               className="flex items-center gap-1 hover:text-dark-200 transition-colors btn-press disabled:opacity-50 animate-msg-appear"
                                               title="Regenerate this response"
                                             >
                                               <RotateCcw size={12} />
                                               <span>Regenerate</span>
                                             </button>

                                              {/* Branch Button */}
                                              <button
                                                onClick={() => branchConversation(message.id)}
                                                className="flex items-center gap-1 hover:text-dark-200 transition-colors btn-press animate-msg-appear"
                                                title="Continue from here as new chat"
                                              >
                                                <GitBranch size={12} />
                                                <span>Branch</span>
                                              </button>

                                              {/* Compare Button */}
                                              <button
                                                onClick={() =>
                                                  setCompareMenuMessageId(
                                                    compareMenuMessageId === message.id ? null : message.id,
                                                  )
                                                }
                                                className={`flex items-center gap-1 transition-colors btn-press animate-msg-appear ${
                                                  compareMenuMessageId === message.id
                                                    ? 'text-purple-400'
                                                    : 'hover:text-dark-200'
                                                }`}
                                                title="Answer this question with another model"
                                              >
                                                <GitCompare size={12} />
                                                <span>Compare</span>
                                              </button>
                                            </div>
                                          )}

                                          {/* Compare model picker (per-message) */}
                                          {compareMenuMessageId === message.id && (
                                            <div className="mt-2 flex flex-wrap items-center gap-2 p-2.5 border border-dark-700/40 rounded-xl bg-dark-900/80 backdrop-blur-md animate-msg-appear">
                                              <span className="text-[10px] font-bold uppercase tracking-wider text-dark-500 mr-1">
                                                Compare with
                                              </span>
                                              {(() => {
                                                const candidates = providers
                                                  .flatMap((p) =>
                                                    p.models.map((m) => ({
                                                      id: m.id,
                                                      name: m.name,
                                                      provider: p.id,
                                                    })),
                                                  )
                                                  .filter(
                                                    (m) =>
                                                      m.id !== message.model &&
                                                      !message.compareResponses?.[m.id],
                                                  )
                                                  .filter(
                                                    (m, i, arr) =>
                                                      arr.findIndex((x) => x.id === m.id) === i,
                                                  );
                                                if (candidates.length === 0) {
                                                  return (
                                                    <span className="text-xs text-dark-500">
                                                      No other models configured.
                                                    </span>
                                                  );
                                                }
                                                return candidates.map((cand) => (
                                                  <button
                                                    key={cand.id}
                                                    onClick={() => {
                                                      setCompareMenuMessageId(null);
                                                      void compareMessageWithModel(
                                                        message.id,
                                                        cand.id,
                                                      );
                                                    }}
                                                    className="flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider rounded-lg bg-dark-800 hover:bg-dark-750 text-dark-300 hover:text-dark-100 border border-dark-700/40 hover:border-purple-500/40 transition-colors cursor-pointer"
                                                    title={`Answer with ${cand.name || cand.id}`}
                                                  >
                                                    <Cpu size={10} className="text-purple-400" />
                                                    {cand.name || cand.id}
                                                  </button>
                                                ));
                                              })()}
                                            </div>
                                          )}
                                        </>
                                      )}
                                   </div>
                                 )}
                               </div>
                             ) : null}

                           </div>
                         </div>
                       </div>
                    );
            })}
            <div ref={messagesEndRef} />
          </div>
        )}
      </div>

      {/* Input Area - Fixed at bottom */}
      {activeConversation && activeConversation.messages.length > 0 && (
        <div className="sticky bottom-0 z-10 border-t border-dark-700/30 p-4 bg-dark-900/80 backdrop-blur-sm">
          <div 
            className={`mx-auto chat-container-transition w-full ${
              activeConversation.messages.length > 0 
                ? 'max-w-6xl px-4 md:px-8' 
                : 'max-w-3xl px-4'
            }`}
          >

            {attachments.length > 0 && (
              <div className="mb-2 animate-fade-in-down">
                <AttachmentInput
                  attachments={attachments}
                  onAttachmentsChange={setAttachments}
                />
              </div>
            )}

            {pendingMessageCount > 0 && (
              <div className="mb-2 flex items-center justify-between gap-3 px-3 py-2 rounded-xl border border-amber-500/30 bg-amber-950/20 text-xs text-amber-300 animate-fade-in-down">
                <span className="flex items-center gap-2">
                  <CloudOff size={14} />
                  {pendingMessageCount} message{pendingMessageCount > 1 ? 's' : ''} queued — will send when you reconnect
                </span>
                <button
                  onClick={() => void flushPendingMessages()}
                  className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-medium transition-colors"
                  title="Send queued messages now"
                >
                  Send now
                </button>
              </div>
            )}
            
            {renderInputArea(false)}
            
            {/* Enhanced Keyboard shortcuts hint */}
            <div className="flex items-center justify-between mt-2 text-xs text-dark-600 select-none">
              <div className="flex items-center gap-3 flex-wrap">
                <span className="flex items-center gap-1">
                  <kbd className="kbd">/</kbd>
                  <span className="text-dark-500 ml-1">Commands</span>
                </span>
                <span className="flex items-center gap-1">
                  <kbd className="kbd">Tab</kbd>
                  <span className="text-dark-500 ml-1">Switch Mode</span>
                </span>
                <span className="flex items-center gap-1">
                  <kbd className="kbd">↑</kbd><kbd className="kbd">↓</kbd>
                  <span className="text-dark-500 ml-1">History</span>
                </span>
                <span className="flex items-center gap-1">
                  <kbd className="kbd">Ctrl</kbd>+<kbd className="kbd">↵</kbd>
                  <span className="text-dark-500 ml-1">Send</span>
                </span>
              </div>
              {inputHistory.length > 0 && (
                <span className="text-dark-500">{inputHistory.length} saved</span>
              )}
            </div>

            {/* Loop Control Panel */}
            {showLoopPanel && settings.loopEnabled && (
              <div className="mt-3 pt-3 border-t border-dark-700/40">
                <LoopControlPanel
                  isCompact={false}
                  onStartLoop={(prompt, config) => {
                    startLoop(prompt, config);
                    setShowLoopPanel(false);
                  }}
                  onPauseLoop={pauseLoop}
                  onResumeLoop={resumeLoop}
                  onCancelLoop={cancelLoop}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mode Switch Toast Overlay */}
      {modeToast && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 bg-slime-500/95 text-dark-950 font-bold px-4 py-2 rounded-full text-xs shadow-xl animate-fade-in flex items-center gap-2 border border-slime-300 select-none">
          <Sparkles size={14} />
          <span>{modeToast}</span>
        </div>
      )}

      {/* Sessions Drawer Overlay */}
      {showSessionsDrawer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in" onClick={() => setShowSessionsDrawer(false)}>
          <div className="bg-dark-900 border border-dark-700/50 rounded-2xl shadow-2xl w-full max-w-lg p-5 m-4 animate-scale-up" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between pb-3 border-b border-dark-800 mb-4">
              <div className="flex items-center gap-2 text-white font-bold text-base">
                <MessageSquare className="text-cyan-400" size={18} />
                <span>Chat Sessions History (/sessions)</span>
              </div>
              <button onClick={() => setShowSessionsDrawer(false)} className="text-dark-500 hover:text-white p-1 rounded-lg">✕</button>
            </div>
            <div className="max-h-80 overflow-y-auto space-y-2 pr-1 sidebar-scroll">
              <button
                onClick={() => {
                  setActiveConversation(null);
                  setShowSessionsDrawer(false);
                }}
                className="w-full flex items-center gap-2 p-3 bg-slime-500/10 border border-slime-500/20 text-slime-400 hover:bg-slime-500/20 rounded-xl font-semibold text-xs transition-all mb-3 cursor-pointer"
              >
                <Plus size={16} />
                Create New Session (/new)
              </button>
              {conversations.map(c => (
                <div
                  key={c.id}
                  onClick={() => {
                    setActiveConversation(c.id);
                    setShowSessionsDrawer(false);
                  }}
                  className={`flex items-center justify-between p-3 rounded-xl border transition-all cursor-pointer ${
                    c.id === activeConversationId
                      ? 'bg-dark-800 border-cyan-500/40 text-cyan-300 font-semibold'
                      : 'bg-dark-950/40 border-dark-800 hover:border-dark-700 text-dark-300'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <MessageSquare size={14} className={c.id === activeConversationId ? 'text-cyan-400' : 'text-dark-500'} />
                    <div className="truncate text-xs">{c.title || 'Untitled Session'}</div>
                  </div>
                  <span className="text-[10px] text-dark-500 font-mono shrink-0 ml-2">
                    {c.messages.length} msgs
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Skills Overview Overlay */}
      {showSkillsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in" onClick={() => setShowSkillsModal(false)}>
          <div className="bg-dark-900 border border-dark-700/50 rounded-2xl shadow-2xl w-full max-w-lg p-5 m-4 animate-scale-up" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between pb-3 border-b border-dark-800 mb-4">
              <div className="flex items-center gap-2 text-white font-bold text-base">
                <Sparkles className="text-amber-400" size={18} />
                <span>Agent Tools & Skills (/skills)</span>
              </div>
              <button onClick={() => setShowSkillsModal(false)} className="text-dark-500 hover:text-white p-1 rounded-lg">✕</button>
            </div>
            <div className="space-y-3 max-h-80 overflow-y-auto pr-1 sidebar-scroll">
              <div className="p-3 bg-dark-950/60 border border-dark-800 rounded-xl text-xs flex items-center gap-3">
                <Bug className="text-cyan-400 shrink-0" size={18} />
                <div>
                  <div className="text-white font-semibold">Playwright + Crawl4AI Web Scraper</div>
                  <div className="text-dark-400 text-[11px] mt-0.5">Scrapes, extracts & converts web content to clean markdown</div>
                </div>
              </div>
              <div className="p-3 bg-dark-950/60 border border-dark-800 rounded-xl text-xs flex items-center gap-3">
                <GitBranch className="text-violet-400 shrink-0" size={18} />
                <div>
                  <div className="text-white font-semibold">Plan & Execute Loop Controller</div>
                  <div className="text-dark-400 text-[11px] mt-0.5">Autonomous multi-step iteration and terminal loop runner</div>
                </div>
              </div>
              <div className="p-3 bg-dark-950/60 border border-dark-800 rounded-xl text-xs flex items-center gap-3">
                <Terminal className="text-green-400 shrink-0" size={18} />
                <div>
                  <div className="text-white font-semibold">Local Code Engine & Sandbox</div>
                  <div className="text-dark-400 text-[11px] mt-0.5">Local execution, code highlighting, and mermaid rendering</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Auto-scroll floating button */}
      {showNewMessages && (
        <button
          onClick={() => {
            messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
            setShowNewMessages(false);
          }}
          className="fixed bottom-24 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-slime-500 to-teal-500 hover:from-slime-400 hover:to-teal-400 text-dark-900 text-sm rounded-full shadow-lg shadow-slime-500/30 transition-all animate-bounce"
        >
          <ChevronDown size={14} />
          New messages
        </button>
      )}

      {/* Persona Selection Modal Overlay */}
      {showPersonaModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in" onClick={() => setShowPersonaModal(false)}>
          <div className="bg-dark-900 border border-dark-700/50 rounded-2xl shadow-2xl w-full max-w-lg p-5 m-4 animate-scale-up" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between pb-3 border-b border-dark-800 mb-4">
              <div className="flex items-center gap-2 text-white font-bold text-base">
                <User className="text-amber-400" size={18} />
                <span>Select Agent Persona (/persona)</span>
              </div>
              <button onClick={() => setShowPersonaModal(false)} className="text-dark-500 hover:text-white p-1 rounded-lg">✕</button>
            </div>
            <PersonalitySelector
              activePersonalityId={activePersonalityId}
              onPersonalitySelect={(id) => {
                setActivePersonalityId(id);
                setShowPersonaModal(false);
              }}
            />
          </div>
        </div>
      )}

      {/* Model Selection Modal Overlay */}
      {showModelPopover && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in" onClick={() => setShowModelPopover(false)}>
          <div className="bg-dark-900 border border-dark-700/50 rounded-2xl shadow-2xl w-full max-w-lg p-5 m-4 animate-scale-up" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between pb-3 border-b border-dark-800 mb-4">
              <div className="flex items-center gap-2 text-white font-bold text-base">
                <Cpu className="text-slime-400" size={18} />
                <span>Select AI Model (/model)</span>
              </div>
              <button onClick={() => setShowModelPopover(false)} className="text-dark-500 hover:text-white p-1 rounded-lg cursor-pointer">✕</button>
            </div>
            <div className="max-h-96 overflow-y-auto space-y-4 pr-1 sidebar-scroll">
              <button
                onClick={() => {
                  setActiveModel(AUTO_MODEL);
                  setShowModelPopover(false);
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs font-medium transition-all text-left cursor-pointer ${
                  activeModel?.id === 'auto'
                    ? 'bg-slime-500/10 border-slime-500/30 text-slime-300 font-semibold shadow-sm'
                    : 'bg-dark-950/40 border-dark-800/80 hover:bg-dark-800/60 hover:border-dark-700 text-dark-200'
                }`}
              >
                <div className="flex items-center gap-2 truncate">
                  <span className="text-slime-400">
                    <Zap size={14} />
                  </span>
                  <span className="truncate">Auto (smart routing)</span>
                  <span className="text-dark-500 text-[10px]">per-message best pick</span>
                </div>
                {activeModel?.id === 'auto' && (
                  <Check size={14} className="text-slime-400 shrink-0" />
                )}
              </button>
              {providers.map((provider) => {
                if (!provider.models || provider.models.length === 0) return null;
                return (
                  <div key={provider.id} className="space-y-1.5">
                    <div className="flex items-center gap-2 text-xs font-bold text-dark-400 uppercase tracking-wider px-1">
                      <span className={providerColors[provider.id] || 'text-dark-400'}>
                        {providerIcons[provider.id]}
                      </span>
                      <span>{provider.name}</span>
                    </div>
                    <div className="grid grid-cols-1 gap-1">
                      {provider.models.map((model) => (
                        <button
                          key={model.id}
                          onClick={() => {
                            setActiveModel(model);
                            setShowModelPopover(false);
                          }}
                          className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs font-medium transition-all text-left cursor-pointer ${
                            activeModel?.id === model.id
                              ? 'bg-slime-500/10 border-slime-500/30 text-slime-300 font-semibold shadow-sm'
                              : 'bg-dark-950/40 border-dark-800/80 hover:bg-dark-800/60 hover:border-dark-700 text-dark-200'
                          }`}
                        >
                          <div className="flex items-center gap-2 truncate">
                            <span className={providerColors[model.provider] || 'text-dark-400'}>
                              {providerIcons[model.provider] || <Bot size={14} />}
                            </span>
                            <span className="truncate">{model.name}</span>
                          </div>
                          {activeModel?.id === model.id && (
                            <Check size={14} className="text-slime-400 shrink-0" />
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="pt-3 border-t border-dark-800/60 mt-4 flex items-center justify-between text-xs text-dark-400">
              <span>Configured LLM Providers</span>
              <button
                onClick={() => {
                  setShowModelPopover(false);
                  setShowSettings(true);
                }}
                className="text-slime-400 hover:text-slime-300 font-medium cursor-pointer"
              >
                Configure Providers (/config) →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Editing title inline */}
      {editingTitle && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="bg-dark-800/95 backdrop-blur-xl border border-dark-700/40 rounded-xl p-4 w-80">
            <h3 className="text-dark-100 font-medium mb-3">Rename Conversation</h3>
            <input
              type="text"
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
              className="w-full bg-dark-900 border border-dark-700/50 rounded-lg px-3 py-2 text-dark-100 text-sm focus:outline-none focus:border-slime-500/40"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  renameConversation(activeConversation!.id, titleInput);
                  setEditingTitle(false);
                }
                if (e.key === 'Escape') {
                  setEditingTitle(false);
                }
              }}
            />
            <div className="flex gap-2 mt-3">
              <button
                onClick={() => {
                  renameConversation(activeConversation!.id, titleInput);
                  setEditingTitle(false);
                }}
                className="flex-1 px-3 py-1.5 bg-gradient-to-r from-slime-500 to-teal-500 hover:from-slime-400 hover:to-teal-400 text-dark-900 text-sm rounded-lg font-medium"
              >
                Save
              </button>
              <button
                onClick={() => setEditingTitle(false)}
                className="px-3 py-1.5 bg-dark-700 hover:bg-dark-600 text-dark-100 text-sm rounded-lg"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};