import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useProviders } from '../store/ProviderContext';
import { useConversations } from '../store/ConversationContext';
import { useSettings } from '../store/SettingsContext';
import {
  Search,
  Settings,
  Plus,
  Cpu,
  Bot,
  Globe,
  ArrowRight,
  Zap,
  Code,
  Brain,
  MessageSquare,
  GraduationCap,
  Bug,
  Sun,
  Moon,
  Trash2,
  BarChart3,
  Database,
  Sparkles,
} from 'lucide-react';

export interface Command {
  id: string;
  label: string;
  icon: React.ReactNode;
  shortcut?: string;
  category: 'action' | 'navigation' | 'settings' | 'model';
  action: () => void;
  keywords?: string[];
  description?: string;
}

export interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenWebScraper?: () => void;
  onNavigate?: (tab: 'chat' | 'dashboard' | 'scraper' | 'memory' | 'settings') => void;
  onOpenCoding?: () => void;
}

const CATEGORY_WEIGHTS: Record<Command['category'], number> = {
  action: 1.25,
  navigation: 1.15,
  settings: 1.05,
  model: 1.0,
};

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  onClose,
  onOpenWebScraper,
  onNavigate,
  onOpenCoding,
}) => {
  const { activeConversationId, setActiveConversation, deleteConversation, createConversation } = useConversations();
  const { providers, setActiveModel } = useProviders();
  const { settings, setSettings, setShowSettings } = useSettings();

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Get all available models for model switching commands
  const allModels = providers.flatMap((p) => p.models);

  const isDarkMode = settings.themeMode !== 'light';

  const commands: Command[] = useMemo(() => [
    // Direct Actions
    {
      id: 'new-chat',
      label: 'New Session (/new)',
      icon: <Plus size={16} className="text-slime-400" />,
      shortcut: 'Ctrl+N',
      category: 'action',
      action: () => {
        try {
          createConversation();
        } catch {
          setActiveConversation(null);
        }
        onNavigate?.('chat');
        onClose();
      },
      keywords: ['new', 'create', 'chat', 'conversation', 'session', '/new', 'start'],
      description: 'Start a fresh conversation thread',
    },
    {
      id: 'switch-theme',
      label: isDarkMode ? 'Switch to Light Theme' : 'Switch to Dark Theme',
      icon: isDarkMode ? <Sun size={16} className="text-amber-400" /> : <Moon size={16} className="text-indigo-400" />,
      shortcut: 'Ctrl+T',
      category: 'action',
      action: () => {
        setSettings((prev) => ({
          ...prev,
          themeMode: prev.themeMode === 'light' ? 'dark' : 'light',
        }));
        onClose();
      },
      keywords: ['theme', 'dark', 'light', 'mode', 'switch', 'toggle', 'color', 'appearance'],
      description: 'Toggle between cybernetic dark and crisp light theme',
    },
    {
      id: 'clear-conversation',
      label: 'Clear Conversation',
      icon: <Trash2 size={16} className="text-red-400" />,
      category: 'action',
      action: () => {
        if (activeConversationId) {
          deleteConversation(activeConversationId);
        } else {
          setActiveConversation(null);
        }
        onClose();
      },
      keywords: ['clear', 'reset', 'delete', 'chat', 'conversation', 'purge', 'trash'],
      description: 'Clear the active conversation context',
    },
    // Navigation
    {
      id: 'open-memory-workbench',
      label: 'Open Memory Workbench',
      icon: <Brain size={16} className="text-purple-400" />,
      shortcut: 'Ctrl+M',
      category: 'navigation',
      action: () => {
        onNavigate?.('memory');
        onClose();
      },
      keywords: ['memory', 'workbench', 'facts', 'perpetual', 'safeguards', 'knowledge', 'vault', 'extraction'],
      description: 'Inspect perpetual user facts, working memory, and audit safeguards',
    },
    {
      id: 'open-tool-leveling',
      label: 'Open Tool Leveling & Mastery',
      icon: <GraduationCap size={16} className="text-amber-400" />,
      category: 'navigation',
      action: () => {
        setShowSettings(true);
        onNavigate?.('settings');
        onClose();
      },
      keywords: ['tool', 'level', 'leveling', 'mastery', 'xp', 'rank', 'progression', 'skills'],
      description: 'View tool experience, rank thresholds, and telemetry',
    },
    {
      id: 'open-coding-sandbox',
      label: 'Open Coding Sandbox',
      icon: <Code size={16} className="text-cyan-400" />,
      category: 'navigation',
      action: () => {
        if (onOpenCoding) {
          onOpenCoding();
        } else {
          onNavigate?.('chat');
        }
        onClose();
      },
      keywords: ['code', 'sandbox', 'runner', 'execute', 'javascript', 'typescript', 'terminal', 'eval'],
      description: 'Sandboxed code execution engine with console capture',
    },
    {
      id: 'open-dashboard',
      label: 'Usage & Analytics Dashboard',
      icon: <BarChart3 size={16} className="text-emerald-400" />,
      category: 'navigation',
      action: () => {
        onNavigate?.('dashboard');
        onClose();
      },
      keywords: ['dashboard', 'analytics', 'usage', 'tokens', 'cost', 'metrics', 'charts'],
      description: 'View token usage telemetry, costs, and model metrics',
    },
    {
      id: 'open-web-scraper',
      label: 'Web Scraper (/scraper)',
      icon: <Bug size={16} className="text-cyan-400" />,
      category: 'navigation',
      action: () => {
        if (onOpenWebScraper) {
          onOpenWebScraper();
        } else {
          onNavigate?.('scraper');
        }
        onClose();
      },
      keywords: ['web', 'scraper', 'scrape', 'search', 'crawl', '/scraper', '/scrape', 'url'],
      description: 'Extract and process web pages into AI context',
    },
    {
      id: 'open-settings',
      label: 'Open Settings',
      icon: <Settings size={16} className="text-dark-400" />,
      shortcut: 'Ctrl+,',
      category: 'settings',
      action: () => {
        setShowSettings(true);
        onNavigate?.('settings');
        onClose();
      },
      keywords: ['settings', 'preferences', 'config', 'models', 'providers', 'api', 'keys', 'tts'],
      description: 'Configure API providers, model parameters, and audio TTS',
    },
    // Models - dynamically added
    ...allModels.map((model) => ({
      id: `model-${model.id}`,
      label: `Switch to ${model.name}`,
      icon:
        model.provider === 'ollama' ? (
          <Cpu size={16} className="text-orange-400" />
        ) : model.provider === 'lmstudio' ? (
          <Bot size={16} className="text-purple-400" />
        ) : (
          <Globe size={16} className="text-cyan-400" />
        ),
      category: 'model' as const,
      action: () => {
        setActiveModel(model);
        onClose();
      },
      keywords: [model.name.toLowerCase(), model.provider, 'model', 'llm', 'switch'],
      description: `Active engine: ${model.provider.toUpperCase()}`,
    })),
  ], [
    activeConversationId,
    allModels,
    createConversation,
    deleteConversation,
    isDarkMode,
    onClose,
    onNavigate,
    onOpenCoding,
    onOpenWebScraper,
    setActiveConversation,
    setActiveModel,
    setSettings,
    setShowSettings,
  ]);

  // Weighted search scoring & sorting
  const filteredCommands = useMemo(() => {
    if (!query.trim()) return commands;
    const q = query.trim().toLowerCase();

    const scored = commands
      .map((cmd) => {
        const label = cmd.label.toLowerCase();
        const weight = CATEGORY_WEIGHTS[cmd.category] || 1.0;
        let score = 0;

        if (label === q) {
          score = 100 * weight;
        } else if (label.startsWith(q)) {
          score = 60 * weight;
        } else if (cmd.keywords?.some((kw) => kw.toLowerCase() === q)) {
          score = 50 * weight;
        } else if (cmd.keywords?.some((kw) => kw.toLowerCase().startsWith(q))) {
          score = 40 * weight;
        } else if (label.includes(q)) {
          score = 30 * weight;
        } else if (cmd.keywords?.some((kw) => kw.toLowerCase().includes(q))) {
          score = 20 * weight;
        } else if (cmd.description?.toLowerCase().includes(q)) {
          score = 10 * weight;
        }

        return { cmd, score };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((item) => item.cmd);

    return scored;
  }, [commands, query]);

  // Group commands by category preserving scored order
  const groupedCommands = useMemo(() => {
    return filteredCommands.reduce((acc, cmd) => {
      if (!acc[cmd.category]) acc[cmd.category] = [];
      acc[cmd.category].push(cmd);
      return acc;
    }, {} as Record<string, Command[]>);
  }, [filteredCommands]);

  // Reset selection when query changes
  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  // Focus input when opened
  useEffect(() => {
    if (isOpen) {
      inputRef.current?.focus();
    }
  }, [isOpen]);

  // Scroll selected item into view
  useEffect(() => {
    if (listRef.current) {
      const selectedElement = listRef.current.querySelector('[data-selected="true"]');
      if (selectedElement && typeof selectedElement.scrollIntoView === 'function') {
        selectedElement.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [selectedIndex]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setSelectedIndex((prev) => Math.min(prev + 1, filteredCommands.length - 1));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setSelectedIndex((prev) => Math.max(prev - 1, 0));
        break;
      case 'Home':
        e.preventDefault();
        setSelectedIndex(0);
        break;
      case 'End':
        e.preventDefault();
        setSelectedIndex(Math.max(0, filteredCommands.length - 1));
        break;
      case 'PageDown':
        e.preventDefault();
        setSelectedIndex((prev) => Math.min(prev + 5, filteredCommands.length - 1));
        break;
      case 'PageUp':
        e.preventDefault();
        setSelectedIndex((prev) => Math.max(prev - 5, 0));
        break;
      case 'Enter':
        e.preventDefault();
        if (filteredCommands[selectedIndex]) {
          filteredCommands[selectedIndex].action();
        }
        break;
      case 'Escape':
        e.preventDefault();
        onClose();
        break;
    }
  }, [filteredCommands, selectedIndex, onClose]);

  // Global keyboard shortcut to open palette (Ctrl+K or ⌘K on Mac)
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
      }
    };

    document.addEventListener('keydown', handleGlobalKeyDown);
    return () => document.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  if (!isOpen) return null;

  const categoryLabels: Record<string, string> = {
    action: 'Direct Actions',
    navigation: 'Navigation Workbenches',
    settings: 'Settings & Config',
    model: 'AI Models',
  };

  return (
    <div 
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] p-4 font-sans"
      onClick={onClose}
    >
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/70 backdrop-blur-md animate-fade-in" />
      
      {/* Command Palette Modal */}
      <div 
        className="relative w-full max-w-xl bg-dark-900/95 backdrop-blur-2xl border border-dark-700/60 rounded-2xl shadow-[0_20px_60px_rgba(0,0,0,0.8)] overflow-hidden animate-scale-in flex flex-col max-h-[75vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-dark-800/80 bg-dark-950/50">
          <Search size={18} className="text-slime-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type a command, model name, or shortcut..."
            className="flex-1 bg-transparent text-dark-100 placeholder-dark-500 focus:outline-none text-sm font-medium"
          />
          <kbd className="px-2 py-0.5 text-[11px] font-mono bg-dark-800 border border-dark-700 text-dark-400 rounded-md">
            Esc
          </kbd>
        </div>

        {/* Commands List */}
        <div ref={listRef} className="flex-1 overflow-y-auto p-2.5 space-y-3 min-h-0">
          {filteredCommands.length === 0 ? (
            <div className="py-12 text-center text-dark-500 space-y-1">
              <Search size={28} className="mx-auto text-dark-600 mb-2 opacity-50" />
              <p className="text-sm font-medium text-dark-300">No matching commands found</p>
              <p className="text-xs text-dark-600">Try searching for theme, memory, tools, code, or model names</p>
            </div>
          ) : (
            Object.entries(groupedCommands).map(([category, cmds]) => (
              <div key={category} className="space-y-1">
                <div className="px-3 py-1 text-[10px] font-bold text-dark-500 uppercase tracking-wider font-mono flex items-center justify-between">
                  <span>{categoryLabels[category] || category}</span>
                  <span className="opacity-60">{cmds.length}</span>
                </div>
                {cmds.map((cmd) => {
                  const globalIdx = filteredCommands.findIndex((c) => c.id === cmd.id);
                  const isSelected = globalIdx === selectedIndex;
                  
                  return (
                    <button
                      key={cmd.id}
                      data-selected={isSelected}
                      onClick={() => cmd.action()}
                      onMouseEnter={() => setSelectedIndex(globalIdx)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-all cursor-pointer group ${
                        isSelected 
                          ? 'bg-slime-500/10 text-slime-300 border border-slime-500/30 shadow-[0_0_12px_rgba(34,197,94,0.05)]'
                          : 'text-dark-300 hover:bg-dark-800/60 border border-transparent'
                      }`}
                    >
                      <span className={`p-1.5 rounded-lg border shrink-0 transition-colors ${
                        isSelected
                          ? 'bg-slime-500/20 border-slime-500/40 text-slime-400'
                          : 'bg-dark-800 border-dark-700/60 text-dark-400 group-hover:text-dark-200'
                      }`}>
                        {cmd.icon}
                      </span>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className={`text-xs font-semibold truncate ${isSelected ? 'text-white' : 'text-dark-200'}`}>
                            {cmd.label}
                          </span>
                        </div>
                        {cmd.description && (
                          <p className="text-[11px] text-dark-500 truncate mt-0.5 font-normal">
                            {cmd.description}
                          </p>
                        )}
                      </div>
                      {cmd.shortcut && (
                        <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-dark-800 border border-dark-700/80 text-dark-400 rounded shrink-0">
                          {cmd.shortcut}
                        </kbd>
                      )}
                      <ArrowRight size={14} className={`text-dark-600 shrink-0 transition-transform ${isSelected ? 'translate-x-1 text-slime-400' : 'opacity-0 group-hover:opacity-100'}`} />
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-4 py-2.5 border-t border-dark-800/80 bg-dark-950/60 text-[11px] text-dark-500 shrink-0">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <kbd className="px-1 py-0.2 bg-dark-850 border border-dark-700 rounded text-[10px] font-mono">↑↓</kbd> Navigate
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1 py-0.2 bg-dark-850 border border-dark-700 rounded text-[10px] font-mono">↵</kbd> Select
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1 py-0.2 bg-dark-850 border border-dark-700 rounded text-[10px] font-mono">Esc</kbd> Dismiss
            </span>
          </div>
          <span className="flex items-center gap-1 font-mono text-[10px] text-dark-600">
            {filteredCommands.length} commands available
          </span>
        </div>
      </div>
    </div>
  );
};

// Hook to manage command palette state (Ctrl+K or ⌘K on Mac)
export const useCommandPalette = () => {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsOpen((prev) => !prev);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  return { isOpen, setIsOpen };
};