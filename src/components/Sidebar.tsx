import React, { useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useProviders } from '../store/ProviderContext';
import { useConversations } from '../store/ConversationContext';
import { useSettings } from '../store/SettingsContext';
import { SettingsPanel } from './SettingsPanel';
import { Conversation } from '../types';
import { Plus, MessageSquare, Trash2, ChevronDown, ChevronUp, Settings, Cpu, Bot, Globe, Server, Zap, Search, Pin, Star, MoreVertical, Copy, GitBranch, Pencil, Download, User, Bug, BookOpen, Database, HelpCircle, Command, Menu, BarChart3, Activity } from 'lucide-react';
import logoUrl from '../assets/logo.jpg';

// Error Boundary Component
class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('Error in SettingsPanel:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="p-4 text-center">
          <h3 className="text-red-400 font-semibold mb-2">Something went wrong</h3>
          <p className="text-dark-500 text-sm mb-4">{this.state.error?.message}</p>
          <button
            onClick={() => window.location.reload()}
            className="px-4 py-2 bg-dark-700 hover:bg-dark-600 text-dark-100 rounded-lg"
          >
            Reload App
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

interface SidebarProps {
  activeTab?: string;
  onTabChange?: (tab: 'chat' | 'dashboard' | 'scraper' | 'memory' | 'settings' | '404') => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ activeTab = 'chat', onTabChange }) => {
  // Focused contexts (ADR-0001): the legacy `useAppContext` is no
  // longer used here. Conversation/provider/settings state all come
  // from their focused providers.
  const {
    conversations,
    activeConversationId,
    setActiveConversation,
    deleteConversation,
    createConversation,
    togglePinConversation,
    duplicateConversation,
    renameConversation,
    branchConversation,
    exportConversationMarkdown,
    exportConversationsAsJson,
    importConversationsFromJson,
  } = useConversations();

  const {
    providers,
    activeModel,
    setActiveModel,
    detectModels,
  } = useProviders();

  const {
    settings,
    setSettings,
    isSidebarOpen,
    setIsSidebarOpen,
    showSettings,
    setShowSettings,
  } = useSettings();

  /**
   * Download a single conversation as Markdown. The actual file
   * download stays in the component (UI concern); the data shaping
   * lives in the focused context.
   */
  const handleExportConversation = (id: string) => {
    const md = exportConversationMarkdown(id);
    if (!md) return;
    const conv = conversations.find(c => c.id === id);
    const safeTitle = (conv?.title || 'conversation').replace(/[^a-z0-9]/gi, '_');
    const blob = new Blob([md], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeTitle}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  /**
   * Download the full app data (conversations + relevant settings) as
   * a JSON file. Settings handling stays in the component so the
   * focused contexts do not depend on each other.
   */
  const handleExportAll = () => {
    const { conversations: convs } = exportConversationsAsJson();
    const payload = {
      conversations: convs,
      settings: {
        temperature: settings.temperature,
        maxTokens: settings.maxTokens,
        systemPrompt: settings.systemPrompt,
        streamResponses: settings.streamResponses,
        sidebarCollapsed: settings.sidebarCollapsed,
        recentModels: settings.recentModels,
        favoriteModels: settings.favoriteModels,
        quickPrompts: settings.quickPrompts,
        autoRetry: settings.autoRetry,
        maxRetries: settings.maxRetries,
        showTimestamps: settings.showTimestamps,
        showTokenCount: settings.showTokenCount,
        showCostEstimate: settings.showCostEstimate,
      },
      exportedAt: Date.now(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Slime AI-backup-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  /**
   * Parse an imported JSON file and merge it. Conversations go to
   * the focused `ConversationContext`; settings merge into the
   * focused `SettingsContext`. The contexts are decoupled by design.
   */
  const handleImport = async (text: string) => {
    try {
      const parsed = JSON.parse(text) as {
        conversations?: Conversation[];
        settings?: Partial<typeof settings>;
      };
      if (parsed.conversations && Array.isArray(parsed.conversations)) {
        importConversationsFromJson(parsed.conversations);
      }
      if (parsed.settings) {
        setSettings(prev => ({ ...prev, ...parsed.settings }));
      }
    } catch (err) {
      console.error('Failed to import data', err);
    }
  };

  // Compute active model label for user profile footer
  const activeModelLabel = activeModel
    ? `${activeModel.name} • ${providers.find(p => p.id === activeModel.provider)?.name || activeModel.provider}`
    : 'No model selected';

  const [expandedProviders, setExpandedProviders] = useState<Set<string>>(
    () => new Set(providers.map((p) => p.id))
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [showConvMenuId, setShowConvMenuId] = useState<string | null>(null);
  const [menuPosition, setMenuPosition] = useState<{ top: number; left: number; renderUpward: boolean } | null>(null);
  const [editingConvId, setEditingConvId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');

  const closeMenu = () => {
    setShowConvMenuId(null);
    setMenuPosition(null);
  };

  React.useEffect(() => {
    if (!showConvMenuId) return;
    const handleClose = () => {
      closeMenu();
    };
    window.addEventListener('scroll', handleClose, true);
    window.addEventListener('resize', handleClose);
    return () => {
      window.removeEventListener('scroll', handleClose, true);
      window.removeEventListener('resize', handleClose);
    };
  }, [showConvMenuId]);
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(new Set(['models']));
  const [touchStartX, setTouchStartX] = useState<number | null>(null);
  const [showProfileDropdown, setShowProfileDropdown] = useState(false);
  const [swipedConvId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const toggleProvider = (id: string) => {
    setExpandedProviders((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const providerIcons: Record<string, React.ReactNode> = {
    ollama: <Cpu size={16} />,
    lmstudio: <Bot size={16} />,
    openrouter: <Globe size={16} />,
    omniroute: <Server size={16} />,
    nvidia: <Zap size={16} />,
  };

  const providerColors: Record<string, string> = {
    ollama: 'text-orange-400',
    lmstudio: 'text-purple-400',
    openrouter: 'text-cyan-400',
    omniroute: 'text-emerald-400',
    nvidia: 'text-green-400',
  };

  const statusColors: Record<string, string> = {
    connected: 'bg-green-500',
    disconnected: 'bg-red-500',
    checking: 'bg-yellow-500 animate-pulse',
  };

  const allModels = providers.flatMap((p) => p.models);
  const filteredModels = searchQuery
    ? allModels.filter((m) => m.name.toLowerCase().includes(searchQuery.toLowerCase()))
    : allModels;

  // Sort models: favorites first, then recent, then rest
  const sortedModels = [...filteredModels].sort((a, b) => {
    const aFav = settings.favoriteModels.includes(a.id);
    const bFav = settings.favoriteModels.includes(b.id);
    if (aFav && !bFav) return -1;
    if (!aFav && bFav) return 1;
    const aRecent = settings.recentModels.indexOf(a.id);
    const bRecent = settings.recentModels.indexOf(b.id);
    if (aRecent !== -1 && bRecent === -1) return -1;
    if (aRecent === -1 && bRecent !== -1) return 1;
    return aRecent - bRecent;
  });

  const groupedModels: Record<string, typeof allModels> = {};
  sortedModels.forEach((m) => {
    if (!groupedModels[m.provider]) groupedModels[m.provider] = [];
    groupedModels[m.provider].push(m);
  });

  // Handle collapse toggle
  const toggleSection = (section: string) => {
    setCollapsedSections(prev => {
      const next = new Set(prev);
      if (next.has(section)) next.delete(section);
      else next.add(section);
      return next;
    });
  };

  // Sort conversations: pinned first, then by updatedAt
  const sortedConversations = [...conversations].sort((a, b) => {
    if (a.isPinned && !b.isPinned) return -1;
    if (!a.isPinned && b.isPinned) return 1;
    return b.updatedAt - a.updatedAt;
  });

  return (
    <>
      {/* Mobile overlay */}
      {isSidebarOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-30 lg:hidden"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      <div
        className={`fixed lg:relative lg:h-full inset-y-0 left-0 z-40 flex flex-col glass border-r border-slime-500/10 transition-all duration-300 ${isSidebarOpen ? 'w-72' : 'w-0 lg:w-16'
          } overflow-hidden`}
      >
        {!isSidebarOpen ? (
          /* Collapsed sidebar - Modern vertical navigation strip */
          <div className="w-16 flex flex-col items-center h-full min-w-[64px] py-4 bg-dark-950/40 backdrop-blur-xl">
            {/* Expand Toggle Button */}
            <button
              onClick={() => setIsSidebarOpen(true)}
              className="p-3 text-dark-500 hover:text-dark-100 hover:bg-dark-800/60 rounded-xl transition-all duration-200 sidebar-icon-btn border border-transparent hover:border-dark-700/20 cursor-pointer"
              title="Expand Sidebar"
            >
              <Menu size={20} />
            </button>

            {/* New Chat Button */}
            <button
              onClick={() => {
                createConversation();
                onTabChange?.('chat');
              }}
              className="p-3 mt-4 text-slime-400 hover:text-slime-300 bg-slime-500/10 hover:bg-slime-500/20 rounded-xl transition-all duration-200 sidebar-icon-btn border border-slime-500/20 hover:border-slime-500/40 shadow-sm shadow-slime-500/5 hover:shadow-slime-500/15 cursor-pointer"
              title="New Chat"
            >
              <Plus size={20} />
            </button>

            {/* Subtle Divider */}
            <div className="w-8 border-b border-dark-800/80 my-4" />

            {/* Vertical App Tab Navigation */}
            <div className="flex flex-col gap-2 w-full px-2">
              <button
                onClick={() => onTabChange?.('chat')}
                className={`p-3 rounded-xl transition-all duration-200 flex items-center justify-center border cursor-pointer ${
                  activeTab === 'chat'
                    ? 'bg-slime-500/10 text-slime-400 border-slime-500/20 shadow-sm shadow-slime-500/10'
                    : 'text-dark-500 hover:text-slime-400 hover:bg-slime-500/5 border-transparent'
                }`}
                title="Chat"
              >
                <MessageSquare size={20} />
              </button>

              <button
                onClick={() => onTabChange?.('dashboard')}
                className={`p-3 rounded-xl transition-all duration-200 flex items-center justify-center border cursor-pointer ${
                  activeTab === 'dashboard'
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20 shadow-sm shadow-emerald-500/10'
                    : 'text-dark-500 hover:text-emerald-400 hover:bg-emerald-500/5 border-transparent'
                }`}
                title="Usage & Analytics Dashboard"
              >
                <BarChart3 size={20} />
              </button>

              <button
                onClick={() => onTabChange?.('scraper')}
                className={`p-3 rounded-xl transition-all duration-200 flex items-center justify-center border cursor-pointer ${
                  activeTab === 'scraper'
                    ? 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20 shadow-sm shadow-cyan-500/10'
                    : 'text-dark-500 hover:text-cyan-400 hover:bg-cyan-500/5 border-transparent'
                }`}
                title="Web Scraper"
              >
                <Bug size={20} />
              </button>

              <button
                onClick={() => onTabChange?.('memory')}
                className={`p-3 rounded-xl transition-all duration-200 flex items-center justify-center border cursor-pointer ${
                  activeTab === 'memory'
                    ? 'bg-violet-500/10 text-violet-400 border-violet-500/20 shadow-sm shadow-violet-500/10'
                    : 'text-dark-500 hover:text-violet-400 hover:bg-violet-500/5 border-transparent'
                }`}
                title="Memory"
              >
                <Database size={20} />
              </button>


              <button
                onClick={() => onTabChange?.('settings')}
                className={`p-3 rounded-xl transition-all duration-200 flex items-center justify-center border cursor-pointer ${
                  activeTab === 'settings'
                    ? 'bg-dark-800/60 text-dark-100 border-dark-700/50 shadow-sm'
                    : 'text-dark-500 hover:text-dark-200 hover:bg-dark-800/40 border-transparent'
                }`}
                title="Settings"
              >
                <Settings size={20} />
              </button>
            </div>

            {/* Spacer */}
            <div className="flex-1" />

            {/* User Profile avatar shortcut */}
            <div className="mb-2">
              <button
                onClick={() => {
                  setIsSidebarOpen(true);
                  onTabChange?.('settings');
                }}
                className="w-10 h-10 rounded-full bg-slime-500/10 hover:bg-slime-500/20 border border-slime-500/20 hover:border-slime-500/40 flex items-center justify-center transition-all duration-200 cursor-pointer shadow-md shadow-slime-500/5"
                title="Profile & Settings"
              >
                <User size={18} className="text-slime-400" />
              </button>
            </div>
          </div>
        ) : (
          /* Expanded sidebar - Beautiful Dashboard Panel */
          <div className="flex flex-col h-full min-w-[288px]">
            {/* Header */}
            <div className="p-4 border-b border-dark-700/30 shrink-0">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-lg font-bold text-dark-100 flex items-center gap-2 select-none">
                  <img src={logoUrl} alt="Logo" className="w-8 h-8 rounded object-cover shadow-sm shadow-slime-500/20" /> Slime AI
                </h2>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setIsSidebarOpen(false)}
                    className="p-2 rounded-lg text-dark-500 hover:text-dark-100 hover:bg-dark-700/40 transition-colors cursor-pointer"
                    title="Collapse Sidebar"
                  >
                    <ChevronDown size={18} className="rotate-90" />
                  </button>
                </div>
              </div>

              {/* New Chat Button */}
              <button
                onClick={() => {
                  createConversation();
                  onTabChange?.('chat');
                }}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-medium text-dark-900 bg-gradient-to-r from-slime-500 to-teal-500 hover:from-slime-400 hover:to-teal-400 new-chat-btn shadow-md shadow-slime-500/20 hover:shadow-slime-500/30 transition-all duration-200 cursor-pointer"
              >
                <Plus size={18} />
                New Chat
              </button>
            </div>

            <div className="flex-1 overflow-y-auto sidebar-scroll">

                {/* Conversations List */}
                <div className="border-t border-dark-700/30 flex-1 min-h-0 flex flex-col bg-dark-950/5">
                  <div className="flex items-center justify-between px-3 py-2 provider-section select-none">
                    <button
                      onClick={() => toggleSection('conversations')}
                      className="flex items-center gap-2 text-xs font-semibold text-dark-500 uppercase tracking-wider hover:text-dark-300 provider-header cursor-pointer"
                    >
                      {collapsedSections.has('conversations') ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
                      Recent Chats
                    </button>
                    <div className="flex items-center gap-1">
                      {/* Import/Export buttons */}
                      <button
                        onClick={handleExportAll}
                        className="p-1 text-dark-500 hover:text-dark-100 transition-colors btn-press cursor-pointer"
                        title="Export all data"
                      >
                        <Download size={12} />
                      </button>
                      <button
                        onClick={() => fileInputRef.current?.click()}
                        className="p-1 text-dark-500 hover:text-dark-100 transition-colors btn-press cursor-pointer"
                        title="Import data"
                      >
                        <Download size={12} className="rotate-180" />
                      </button>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".json"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            const text = await file.text();
                            await handleImport(text);
                          }
                          e.target.value = '';
                        }}
                      />
                    </div>
                  </div>

                  {!collapsedSections.has('conversations') && (
                    <div className="flex-1 overflow-y-auto pb-2 sidebar-scroll min-h-0">
                      {sortedConversations.length === 0 ? (
                        <p className="text-xs text-dark-600 px-3 py-4 text-center select-none">
                          No conversations yet
                        </p>
                      ) : (
                        sortedConversations.slice(0, 25).map((conv, index) => {
                          // Get last message preview
                          const lastMessage = conv.messages[conv.messages.length - 1];
                          const lastMessagePreview = lastMessage?.content
                            ? lastMessage.content.slice(0, 40).replace(/\n/g, ' ') + (lastMessage.content.length > 40 ? '...' : '')
                            : '';

                          // Relative time helper
                          const getRelativeTime = (timestamp: number) => {
                            const now = Date.now();
                            const diff = now - timestamp;
                            const minutes = Math.floor(diff / 60000);
                            const hours = Math.floor(diff / 3600000);
                            const days = Math.floor(diff / 86400000);

                            if (minutes < 1) return 'Just now';
                            if (minutes < 60) return `${minutes}m ago`;
                            if (hours < 24) return `${hours}h ago`;
                            if (days === 1) return 'Yesterday';
                            if (days < 7) return `${days}d ago`;
                            return new Date(timestamp).toLocaleDateString();
                          };

                          return (
                            <div
                              key={conv.id}
                              className={`group sidebar-conversation-item flex items-start gap-2 mx-2 px-3 py-2.5 rounded-xl cursor-pointer transition-all duration-150 ${activeConversationId === conv.id
                                  ? 'active text-dark-100 bg-slime-500/8 border border-slime-500/20 font-medium shadow-sm shadow-slime-500/5'
                                  : 'text-dark-400 hover:text-dark-200 border border-transparent hover:bg-dark-800/30'
                                } ${conv.isPinned ? 'bg-dark-850/40 border border-dark-800/60' : ''} ${swipedConvId === conv.id ? 'bg-red-900/30' : ''}`}
                              onTouchStart={(e) => setTouchStartX(e.touches[0].clientX)}
                              onTouchEnd={(e) => {
                                if (touchStartX === null) return;
                                const deltaX = e.changedTouches[0].clientX - touchStartX;
                                if (deltaX < -50) {
                                  deleteConversation(conv.id);
                                } else if (deltaX > 50) {
                                  togglePinConversation(conv.id);
                                }
                                setTouchStartX(null);
                              }}
                            >
                              <button
                                onClick={() => {
                                  setActiveConversation(conv.id);
                                  onTabChange?.('chat');
                                }}
                                className="flex-1 flex flex-col items-start gap-1 text-left min-w-0 cursor-pointer"
                              >
                                <div className="flex items-center gap-2 w-full">
                                  {conv.isPinned && <Pin size={10} className="text-amber-400 shrink-0 pin-icon animate-pulse" />}
                                  <MessageSquare size={13} className="shrink-0 mt-0.5 opacity-70" />
                                  <span className="truncate text-sm font-medium">{conv.title}</span>
                                </div>
                                {lastMessagePreview && (
                                  <span className="text-xs text-dark-500 truncate w-full pl-5">
                                    {lastMessagePreview}
                                  </span>
                                )}
                                <span className="text-[9px] text-dark-600 pl-5">
                                  {getRelativeTime(conv.updatedAt)} • {conv.messages.length} msgs
                                </span>
                              </button>
                              {conv.messages.length > 0 && activeConversationId !== conv.id && (
                                <span className="w-1.5 h-1.5 bg-slime-500 rounded-full shrink-0 mt-2.5 unread-indicator" />
                              )}

                              {/* Conversation menu button */}
                              <div className="relative">
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (showConvMenuId === conv.id) {
                                      closeMenu();
                                    } else {
                                      const rect = e.currentTarget.getBoundingClientRect();
                                      const spaceBelow = window.innerHeight - rect.bottom;
                                      const renderUpward = spaceBelow < 220;
                                      setShowConvMenuId(conv.id);
                                      setMenuPosition({
                                        top: renderUpward ? rect.top - 4 : rect.bottom + 4,
                                        left: rect.right,
                                        renderUpward,
                                      });
                                    }
                                  }}
                                  className="p-1 text-dark-500 hover:text-dark-100 conv-menu-btn btn-press opacity-0 group-hover:opacity-100 transition-opacity rounded cursor-pointer"
                                >
                                  <MoreVertical size={12} />
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Kokonut UI Style Profile Dropdown Footer */}
              <div className="relative border-t border-dark-700/30 px-3 py-3 shrink-0 bg-dark-950/40">
                  <button
                    onClick={() => setShowProfileDropdown(!showProfileDropdown)}
                    className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-dark-800/60 transition-colors cursor-pointer border border-transparent hover:border-dark-700/40 select-none text-left"
                  >
                    <div className="w-8 h-8 rounded-full bg-slime-500/20 flex items-center justify-center shrink-0 border border-slime-500/30 relative">
                      <User size={15} className="text-slime-400" />
                      <span className="absolute bottom-0 right-0 w-2 h-2 rounded-full bg-green-500 ring-2 ring-dark-900" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-bold text-white truncate">Guest User</p>
                        <ChevronUp size={12} className={`text-dark-500 transition-transform ${showProfileDropdown ? 'rotate-180' : ''}`} />
                      </div>
                      <p className="text-[10px] text-slime-400 font-mono truncate" title={activeModelLabel}>{activeModelLabel}</p>
                    </div>
                  </button>

                  {/* Profile Menu Popover */}
                  {showProfileDropdown && (
                    <>
                      <div className="fixed inset-0 z-40" onClick={() => setShowProfileDropdown(false)} />
                      <div className="absolute bottom-full left-2 right-2 mb-2 bg-dark-900/95 backdrop-blur-xl border border-dark-700/60 rounded-2xl shadow-2xl p-2 z-50 animate-fade-in">
                        <div className="px-3 py-2 border-b border-dark-800/60 mb-1">
                          <p className="text-xs font-bold text-white">Slime AI Workspace</p>
                          <p className="text-[10px] text-dark-400 truncate mt-0.5">Active LLM: <span className="text-slime-400 font-mono font-semibold">{activeModel?.name || 'None'}</span></p>
                        </div>
                        <div className="space-y-0.5 text-xs">
                          <button
                            onClick={() => {
                              onTabChange?.('dashboard');
                              setShowSettings(false);
                              setShowProfileDropdown(false);
                            }}
                            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-dark-300 hover:bg-dark-800 hover:text-emerald-300 transition-colors text-left cursor-pointer"
                          >
                            <BarChart3 size={14} className="text-emerald-400 shrink-0" />
                            <span>Usage Dashboard</span>
                          </button>

                          <button
                            onClick={() => {
                              onTabChange?.('scraper');
                              setShowSettings(false);
                              setShowProfileDropdown(false);
                            }}
                            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-dark-300 hover:bg-dark-800 hover:text-cyan-300 transition-colors text-left cursor-pointer"
                          >
                            <Bug size={14} className="text-cyan-400 shrink-0" />
                            <span>Web Scraper</span>
                          </button>

                          <button
                            onClick={() => {
                              onTabChange?.('memory');
                              setShowSettings(false);
                              setShowProfileDropdown(false);
                            }}
                            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-dark-300 hover:bg-dark-800 hover:text-violet-300 transition-colors text-left cursor-pointer"
                          >
                            <Database size={14} className="text-violet-400 shrink-0" />
                            <span>Memory Studio</span>
                          </button>

                          <button
                            onClick={() => {
                              onTabChange?.('settings');
                              setShowSettings(true);
                              setShowProfileDropdown(false);
                            }}
                            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-dark-300 hover:bg-dark-800 hover:text-white transition-colors text-left cursor-pointer"
                          >
                            <Settings size={14} className="text-dark-400 shrink-0" />
                            <span>Settings (/settings)</span>
                          </button>

                          <button
                            onClick={() => {
                              onTabChange?.('settings');
                              setShowSettings(true);
                              setShowProfileDropdown(false);
                            }}
                            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-dark-300 hover:bg-dark-800 hover:text-slime-300 transition-colors text-left cursor-pointer"
                          >
                            <Cpu size={14} className="text-slime-400 shrink-0" />
                            <span>Model Configs (/config)</span>
                          </button>

                          <div className="h-[1px] bg-dark-800 my-1" />

                          <button
                            onClick={() => {
                              handleExportAll();
                              setShowProfileDropdown(false);
                            }}
                            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-dark-300 hover:bg-dark-800 hover:text-white transition-colors text-left cursor-pointer"
                          >
                            <Download size={14} className="text-dark-400 shrink-0" />
                            <span>Export App Data</span>
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
            </div>
        )}

        {/* edit */}
        {editingConvId && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
            <div className="bg-dark-800/95 backdrop-blur-xl border border-dark-700/40 rounded-xl p-4 w-72">
              <h3 className="text-dark-100 text-sm font-medium mb-3">Rename Chat</h3>
              <input
                type="text"
                value={editingTitle}
                onChange={(e) => setEditingTitle(e.target.value)}
                className="w-full bg-dark-900 border border-dark-700/50 rounded-lg px-3 py-2 text-dark-100 text-sm focus:outline-none focus:border-slime-500/40"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    renameConversation(editingConvId, editingTitle);
                    setEditingConvId(null);
                  }
                  if (e.key === 'Escape') {
                    setEditingConvId(null);
                  }
                }}
              />
              <div className="flex gap-2 mt-3">
                <button
                  onClick={() => {
                    renameConversation(editingConvId, editingTitle);
                    setEditingConvId(null);
                  }}
                  className="flex-1 px-3 py-1.5 bg-gradient-to-r from-slime-500 to-teal-500 hover:from-slime-400 hover:to-teal-400 text-dark-900 text-xs rounded-lg font-medium"
                >
                  Save
                </button>
                <button
                  onClick={() => setEditingConvId(null)}
                  className="px-3 py-1.5 bg-dark-700 hover:bg-dark-600 text-dark-100 text-xs rounded-lg"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Conversation menu dropdown Portal */}
      {showConvMenuId && menuPosition && createPortal(
        <>
          <div className="fixed inset-0 z-40" onClick={(e) => {
            e.stopPropagation();
            closeMenu();
          }} />
          <div
            className="fixed z-50 pointer-events-auto"
            style={{
              top: `${menuPosition.top}px`,
              left: `${menuPosition.left}px`,
              transform: menuPosition.renderUpward ? 'translate(-100%, -100%)' : 'translate(-100%, 0)',
            }}
          >
            <div 
              className="bg-dark-800/95 backdrop-blur-xl border border-dark-700/40 rounded-lg shadow-xl min-w-32 dropdown-animate flex flex-col py-1"
              style={{ transformOrigin: menuPosition.renderUpward ? 'bottom right' : 'top right' }}
            >
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  duplicateConversation(showConvMenuId);
                  closeMenu();
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-dark-300 hover:bg-dark-700/40 text-left"
              >
                <Copy size={12} /> Duplicate
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  const conv = conversations.find(c => c.id === showConvMenuId);
                  if (conv) {
                    setEditingConvId(showConvMenuId);
                    setEditingTitle(conv.title);
                  }
                  closeMenu();
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-dark-300 hover:bg-dark-700/40 text-left"
              >
                <Pencil size={12} /> Rename
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  togglePinConversation(showConvMenuId);
                  closeMenu();
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-dark-300 hover:bg-dark-700/40 text-left"
              >
                <Pin size={12} /> {conversations.find(c => c.id === showConvMenuId)?.isPinned ? 'Unpin' : 'Pin'}
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  const conv = conversations.find(c => c.id === showConvMenuId);
                  if (conv) {
                    branchConversation(conv.messages[0]?.id || conv.id);
                  }
                  closeMenu();
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-dark-300 hover:bg-dark-700/40 text-left"
              >
                <GitBranch size={12} /> Branch
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  handleExportConversation(showConvMenuId);
                  closeMenu();
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-dark-300 hover:bg-dark-700/40 text-left"
              >
                <Download size={12} /> Export
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  deleteConversation(showConvMenuId);
                  closeMenu();
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-red-400 hover:bg-red-900/20 text-left"
              >
                <Trash2 size={12} /> Delete
              </button>
            </div>
          </div>
        </>,
        document.body
      )}
    </>
  );
};
