import React, { useState } from 'react';
import { useProviders } from '../store/ProviderContext';
import { useConversations } from '../store/ConversationContext';
import { useSettings } from '../store/SettingsContext';
import { useVault } from '../store/VaultContext';
import { loadConversationsFromVault } from '../api/vault';
import { useTools } from '../store/ToolContext';
import { RotateCw, Cpu, Bot, Globe, Eye, EyeOff, ArrowLeft, FolderOpen, RefreshCw, Link, Unlink, Brain, Settings, Wrench, CheckSquare, Square, ChevronRight, Server, Zap, Volume2, VolumeX, Play, Pause } from 'lucide-react';
import { TOOL_SETTINGS } from '../types';
import { VaultBrowserStatus } from './VaultBrowserStatus';
import { VaultMigrationTool } from './VaultMigrationTool';
import { ToolLevelCard } from './ToolLevelCard';
import { diagnoseVault, VaultDiagnostics } from '../api/vault';
import { Stethoscope, CheckCircle, AlertTriangle, Sparkles, Music, Mic } from 'lucide-react';
import { slimeAudio } from '../utils/slimeAudio';

// Helper components for tool settings
const WebToolItem = ({ toolName }: { toolName: string }) => {
  return <ToolSettingsItem toolName={toolName} />;
};

const UtilityToolItem = ({ toolName }: { toolName: string }) => {
  return <ToolSettingsItem toolName={toolName} />;
};

const ToolSettingsItem = ({ toolName }: { toolName: string }) => {
  const { toolSettings, toolRules, toggleTool, setToolRule } = useTools();
  const toolInfo = TOOL_SETTINGS[toolName];
  if (!toolInfo) return null;

  const rule = toolRules[toolName];
  const showRulePicker = toolInfo.requiresApproval === true || rule !== undefined;

  return (
    <div className="flex items-center justify-between bg-black p-3 rounded-xl border border-dark-800 gap-3">
      <div className="flex-1 min-w-0">
        <div className="text-xs text-slime-400 font-mono font-semibold">{toolName}</div>
        <div className="text-[11px] text-dark-400 truncate mt-0.5">{toolInfo.description}</div>
      </div>
      {showRulePicker && (
        <select
          value={rule ?? 'ask'}
          onChange={(e) => setToolRule(toolName, e.target.value as 'ask' | 'allow' | 'deny')}
          className="bg-dark-900 border border-dark-800 rounded-lg px-2 py-1.5 text-[11px] text-dark-300 cursor-pointer outline-none focus:border-slime-500/50"
          title="Approval rule: ask (prompt) / allow (auto-run) / deny (block)"
        >
          <option value="ask">Ask</option>
          <option value="allow">Auto</option>
          <option value="deny">Block</option>
        </select>
      )}
      <button
        onClick={() => toggleTool(toolName)}
        className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
          toolSettings.enabledTools[toolName] 
            ? 'text-slime-400 hover:bg-slime-500/10' 
            : 'text-dark-600 hover:bg-dark-800'
        }`}
        title={toolSettings.enabledTools[toolName] ? 'Disable' : 'Enable'}
      >
        {toolSettings.enabledTools[toolName] ? (
          <CheckSquare size={18} />
        ) : (
          <Square size={18} />
        )}
      </button>
    </div>
  );
};

type SettingsSectionId = 'vault' | 'memory' | 'providers' | 'web' | 'tools' | 'chat' | 'voice';

interface SectionDef {
  id: SettingsSectionId;
  label: string;
  icon: React.ReactNode;
  color: string;
  desc: string;
}

const SECTIONS: SectionDef[] = [
  { id: 'vault', label: 'Obsidian Vault', icon: <FolderOpen size={18} />, color: 'text-purple-400', desc: 'Markdown sync & vault storage' },
  { id: 'memory', label: 'Long-term Memory', icon: <Brain size={18} />, color: 'text-violet-400', desc: 'Cross-session AI facts & preferences' },
  { id: 'providers', label: 'AI Providers & Keys', icon: <Cpu size={18} />, color: 'text-slime-400', desc: 'Local LLMs & cloud API keys' },
  { id: 'web', label: 'Web Search & Scrapers', icon: <Globe size={18} />, color: 'text-cyan-400', desc: 'Search engines & web crawler APIs' },
  { id: 'tools', label: 'Tools & Mastery', icon: <Wrench size={18} />, color: 'text-emerald-400', desc: 'Agent capabilities & tool levels' },
  { id: 'chat', label: 'Chat & Preferences', icon: <Settings size={18} />, color: 'text-blue-400', desc: 'System prompt & execution params' },
  { id: 'voice', label: 'Voice & Audio (TTS)', icon: <Volume2 size={18} />, color: 'text-amber-400', desc: 'Speech synthesis, rate, pitch & readback' },
];

export const SettingsPanel: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  // Focused contexts (ADR-0001): no more `useAppContext` here.
  const { providers, setProviders, detectModels } = useProviders();
  const { clearAllConversations, setConversations, setActiveConversation } = useConversations();
  const { settings, setSettings } = useSettings();
  const {
    vault,
    vaultRegistry,
    connectVault,
    disconnectVault,
    switchVault,
    syncConversations,
    hasFileSystemAccess: checkFileSystemAccess,
    userMemory,
    updateUserMemory,
    saveApiKeyToVault,
  } = useVault();
  const { toolSettings, toolLevels, toggleTool, getToolLevel, thumbsUpTool, thumbsDownTool } = useTools();

  const [activeSection, setActiveSection] = useState<SettingsSectionId>('vault');
  const [showKeys, setShowKeys] = useState<Record<string, boolean>>({});
  const [localKeys, setLocalKeys] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    providers.forEach((p) => {
      init[p.id] = p.apiKey || '';
    });
    return init;
  });

  const [memoryText, setMemoryText] = useState<string>(
    userMemory?.facts?.join('\n') || ''
  );

  const [voices, setVoices] = useState<Array<{ name: string; lang: string; default: boolean }>>([]);
  const [isPlayingSample, setIsPlayingSample] = useState(false);
  const sampleHandleRef = React.useRef<{ cancel: () => void } | null>(null);

  React.useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const updateVoices = () => {
      const avail = window.speechSynthesis.getVoices().map((v) => ({
        name: v.name,
        lang: v.lang,
        default: v.default,
      }));
      setVoices(avail);
    };
    updateVoices();
    window.speechSynthesis.onvoiceschanged = updateVoices;
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.onvoiceschanged = null;
      }
      sampleHandleRef.current?.cancel();
    };
  }, []);

  const handlePlaySample = () => {
    if (isPlayingSample) {
      sampleHandleRef.current?.cancel();
      sampleHandleRef.current = null;
      setIsPlayingSample(false);
      return;
    }
    void import('../api/tts/tts').then((tts) => {
      if (!tts.isSpeechSynthesisSupported()) return;
      const handle = tts.speakText(
        'Greetings! I am Slime-AI, your privacy-focused assistant. Text to speech engine is working properly.',
        {
          rate: settings.ttsRate ?? 1.0,
          pitch: settings.ttsPitch ?? 1.0,
          voiceName: settings.ttsVoice,
          onDone: () => {
            sampleHandleRef.current = null;
            setIsPlayingSample(false);
          },
        },
        tts.createBrowserTtsDeps()
      );
      sampleHandleRef.current = handle;
      setIsPlayingSample(true);
    });
  };

  React.useEffect(() => {
    if (userMemory?.facts) {
      setMemoryText(userMemory.facts.join('\n'));
    }
  }, [userMemory]);

  const [keySaved, setKeySaved] = useState(false);

  const statusColors: Record<string, string> = {
    connected: 'bg-slime-500',
    disconnected: 'bg-red-500',
    checking: 'bg-yellow-500 animate-pulse',
  };

  const statusText: Record<string, string> = {
    connected: 'Connected',
    disconnected: 'Disconnected',
    checking: 'Checking...',
  };

  const providerIcons: Record<string, React.ReactNode> = {
    ollama: <Cpu size={20} />,
    lmstudio: <Bot size={20} />,
    openrouter: <Globe size={20} />,
    openai: <Brain size={20} />,
    anthropic: <Brain size={20} />,
    gemini: <Brain size={20} />,
    grok: <Brain size={20} />,
    omniroute: <Server size={20} />,
    nvidia: <Zap size={20} />,
  };

  const providerDescriptions: Record<string, string> = {
    ollama: 'Auto-detects models running locally via Ollama',
    lmstudio: 'Auto-detects models running locally via LM Studio',
    openrouter: 'Access 100+ models via OpenRouter API (requires API key)',
    openai: 'GPT-4, GPT-4o, o1, o3 models from OpenAI (requires API key)',
    anthropic: 'Claude 3.5/3.7 Sonnet, Opus, Haiku models (requires API key)',
    gemini: 'Gemini 2.0, 1.5 Pro/Flash from Google (requires API key)',
    grok: 'Grok 2, Grok 2 Vision from xAI (requires API key)',
    omniroute: 'Unified local/remote AI router endpoint (http://localhost:20128/v1)',
    nvidia: 'NVIDIA NIM catalog & build.nvidia.com APIs (requires API key)',
  };

  const handleSaveApiKey = async (providerId: string) => {
    const key = localKeys[providerId] || '';
    setProviders((prev) =>
      prev.map((p) => (p.id === providerId ? { ...p, apiKey: key } : p))
    );
    if (vault.vaultConnected) {
      await saveApiKeyToVault(providerId, key);
      setKeySaved(true);
      setTimeout(() => setKeySaved(false), 2000);
    }
    setTimeout(() => detectModels(providerId as any), 100);
  };

  const handleSaveMemory = async () => {
    const facts = memoryText.split('\n').filter((f) => f.trim());
    await updateUserMemory({
      facts,
      preferences: userMemory?.preferences || {},
    });
  };

  const [vaultSwitching, setVaultSwitching] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);

  const handleSwitchVault = async (name: string) => {
    if (name === vault.vaultName || vaultSwitching) return;
    setVaultSwitching(true);
    setSwitchError(null);
    try {
      const ok = await switchVault(name);
      if (ok) {
        // Replace the in-memory list with the new vault's conversations.
        const vaultConvs = await loadConversationsFromVault();
        setConversations(vaultConvs);
        setActiveConversation(null);
      } else {
        setSwitchError('Could not switch to that vault — permission denied or vault not found.');
      }
    } catch (err) {
      console.error('[SettingsPanel] switchVault failed:', err);
      setSwitchError('Failed to switch vault.');
    } finally {
      setVaultSwitching(false);
    }
  };

  const activeDef = SECTIONS.find(s => s.id === activeSection) || SECTIONS[0];

  return (
    <div className="flex flex-col md:flex-row h-full w-full bg-black text-dark-100 overflow-hidden">
      {/* Left Sidebar Section Navigator */}
      <div className="w-full md:w-72 border-r border-dark-800/80 bg-black backdrop-blur-xl p-4 flex flex-col shrink-0">
        <button
          onClick={onBack}
          className="flex items-center gap-1.5 text-xs text-dark-400 hover:text-white transition-colors mb-4 cursor-pointer font-medium"
        >
          <ArrowLeft size={14} />
          Back to models
        </button>

        <h3 className="text-base font-bold text-white mb-4 px-2 tracking-tight">
          Control Center Settings
        </h3>

        {/* Section Navigation Tabs */}
        <div className="space-y-1.5 flex-1 overflow-y-auto sidebar-scroll">
          {SECTIONS.map((sec) => {
            const isActive = activeSection === sec.id;
            return (
              <button
                key={sec.id}
                onClick={() => setActiveSection(sec.id)}
                className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer flex items-center justify-between group ${
                  isActive
                    ? 'bg-dark-900/90 border-slime-500/35 text-white shadow-md shadow-slime-500/5'
                    : 'bg-black/40 hover:bg-dark-950 border-dark-800/60 text-dark-300 hover:text-dark-100 hover:border-dark-700/50'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className={`p-2 rounded-lg bg-black border border-dark-800 shrink-0 ${sec.color}`}>
                    {sec.icon}
                  </div>
                  <div className="truncate min-w-0">
                    <div className="text-xs font-semibold truncate">{sec.label}</div>
                    <div className="text-[10px] text-dark-500 truncate">{sec.desc}</div>
                  </div>
                </div>
                <ChevronRight size={14} className={`shrink-0 transition-transform ${isActive ? 'text-slime-400 translate-x-0.5' : 'text-dark-600 group-hover:text-dark-400'}`} />
              </button>
            );
          })}
        </div>
      </div>

      {/* Right Content Panel */}
      <div className="flex-1 overflow-y-auto p-4 md:p-6 bg-black space-y-6">
        {/* Active Section Header */}
        <div className="flex items-center justify-between border-b border-dark-800/80 pb-4">
          <div className="flex items-center gap-3">
            <div className={`p-2.5 rounded-xl bg-dark-900 border border-dark-800 ${activeDef.color}`}>
              {activeDef.icon}
            </div>
            <div>
              <h4 className="text-lg font-bold text-white tracking-tight">{activeDef.label}</h4>
              <p className="text-xs text-dark-400">{activeDef.desc}</p>
            </div>
          </div>
        </div>

        {/* SECTION 1: OBSIDIAN VAULT */}
        {activeSection === 'vault' && (
          <div className="space-y-4 animate-fade-in">
            <div className="bg-black rounded-2xl border border-dark-800 p-5 space-y-4 shadow-xl">
              <div className="flex items-center justify-between border-b border-dark-800/60 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className={`w-2.5 h-2.5 rounded-full ${vault.vaultConnected ? 'bg-slime-500 shadow-[0_0_8px_rgba(34,197,94,0.6)]' : 'bg-red-500'}`} />
                  <span className="text-sm font-semibold text-white">
                    {vault.vaultConnected ? `Connected: ${vault.vaultName}` : 'Not connected'}
                  </span>
                </div>
                {vault.lastSyncTime && (
                  <span className="text-xs text-dark-400 font-mono">
                    Last sync: {new Date(vault.lastSyncTime).toLocaleTimeString()}
                  </span>
                )}
              </div>

              <p className="text-xs text-dark-400 leading-relaxed">
                Connect an Obsidian vault to save chats and memories as markdown files.
                Your vault will have <code className="bg-dark-900 border border-dark-800 px-1.5 py-0.5 rounded text-slime-400">chats/</code> and{' '}
                <code className="bg-dark-900 border border-dark-800 px-1.5 py-0.5 rounded text-slime-400">memory/</code> folders.
              </p>

              <VaultBrowserStatus />
              <VaultMigrationTool />
              <VaultDoctor />

              {!checkFileSystemAccess() && (
                <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3">
                  <p className="text-xs text-amber-400">
                    File System Access API not supported. Using fallback storage (IndexedDB).
                    For full features, use Chrome, Brave, Edge, or Opera.
                  </p>
                </div>
              )}

              <div className="flex items-center gap-3 pt-2">
                {vault.vaultConnected ? (
                  <>
                    {vaultRegistry.length > 1 && (
                      <div className="flex items-center gap-2">
                        <select
                          value={vault.vaultName || ''}
                          onChange={(e) => handleSwitchVault(e.target.value)}
                          disabled={vaultSwitching}
                          className="px-3 py-2 bg-dark-800 hover:bg-dark-700 text-xs text-white rounded-xl font-semibold border border-dark-700/50 focus:outline-none focus:border-purple-500/60 disabled:opacity-50 cursor-pointer"
                        >
                          {vaultRegistry.map((name) => (
                            <option key={name} value={name}>{name}</option>
                          ))}
                        </select>
                        {vaultSwitching && (
                          <span className="text-xs text-dark-400 flex items-center gap-1.5">
                            <RefreshCw size={12} className="animate-spin" />
                            Switching…
                          </span>
                        )}
                      </div>
                    )}
                    <button
                      onClick={syncConversations}
                      disabled={vault.isSyncing}
                      className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-500 disabled:bg-purple-800 text-white text-xs rounded-xl font-semibold transition-colors cursor-pointer"
                    >
                      <RefreshCw size={13} className={vault.isSyncing ? 'animate-spin' : ''} />
                      {vault.isSyncing ? 'Syncing...' : 'Sync Now'}
                    </button>
                    <button
                      onClick={disconnectVault}
                      className="flex items-center gap-2 px-4 py-2 bg-dark-800 hover:bg-dark-700 text-dark-200 hover:text-white text-xs rounded-xl font-semibold transition-colors cursor-pointer border border-dark-700/50"
                    >
                      <Unlink size={13} />
                      Disconnect
                    </button>
                  </>
                ) : (
                  <button
                    onClick={connectVault}
                    disabled={!checkFileSystemAccess()}
                    className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-500 disabled:bg-dark-800 disabled:text-dark-500 text-white text-xs rounded-xl font-semibold transition-colors cursor-pointer"
                  >
                    <Link size={13} />
                    Connect Vault
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* SECTION 2: LONG-TERM MEMORY */}
        {activeSection === 'memory' && (
          <div className="space-y-4 animate-fade-in">
            <div className="bg-black rounded-2xl border border-dark-800 p-5 space-y-4 shadow-xl">
              <div className="flex items-center justify-between border-b border-dark-800/60 pb-3">
                <div className="flex items-center gap-2">
                  <Brain size={18} className="text-violet-400" />
                  <h5 className="text-sm font-semibold text-white">Cross-Session Memory Storage</h5>
                </div>
                {vault.vaultConnected && (
                  <span className="text-xs text-slime-400 font-semibold flex items-center gap-1">
                    <span className="w-1.5 h-1.5 bg-slime-500 rounded-full animate-ping" />
                    Auto-save enabled
                  </span>
                )}
              </div>
              <p className="text-xs text-dark-400 leading-relaxed">
                Store key facts about yourself, code preferences, or requirements that AI models will remember across every conversation.
              </p>
              <textarea
                value={memoryText}
                onChange={(e) => setMemoryText(e.target.value)}
                placeholder="I am a software developer&#10;I prefer concise answers&#10;My favorite programming language is Python"
                rows={7}
                className="w-full px-3.5 py-3 bg-black border border-dark-700/70 rounded-xl text-sm text-white placeholder-dark-500 focus:outline-none focus:border-violet-500/60 font-mono resize-none"
              />
              <button
                onClick={handleSaveMemory}
                className="px-4 py-2 bg-violet-600 hover:bg-violet-500 text-white text-xs rounded-xl font-semibold transition-colors cursor-pointer shadow-md shadow-violet-600/20"
              >
                Save Memory Facts
              </button>
            </div>
          </div>
        )}

        {/* SECTION 3: PROVIDERS & API KEYS */}
        {activeSection === 'providers' && (
          <div className="space-y-4 animate-fade-in">
            <div className="grid grid-cols-1 gap-4">
              {providers.map((provider) => (
                <div
                  key={provider.id}
                  className="bg-black rounded-2xl border border-dark-800 p-4 space-y-3.5 shadow-md hover:border-dark-700 transition-colors"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="p-2.5 rounded-xl bg-dark-900 text-dark-200 border border-dark-800">
                        {providerIcons[provider.id]}
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-white">{provider.name}</span>
                          <span className={`w-2 h-2 rounded-full ${statusColors[provider.status]}`} />
                        </div>
                        <p className="text-xs text-dark-400">{providerDescriptions[provider.id]}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-dark-400 font-mono">
                        {statusText[provider.status]}
                      </span>
                      <button
                        onClick={() => detectModels(provider.id)}
                        className="p-1.5 text-dark-400 hover:text-white rounded-lg hover:bg-dark-800 transition-colors cursor-pointer"
                        title="Detect Models"
                      >
                        <RotateCw size={14} />
                      </button>
                    </div>
                  </div>

                  {(provider.id === 'openrouter' || provider.id === 'openai' || provider.id === 'anthropic' || provider.id === 'gemini' || provider.id === 'grok' || provider.id === 'omniroute' || provider.id === 'nvidia') && (
                    <div className="space-y-2 pt-2 border-t border-dark-800/60">
                      {vault.vaultConnected ? (
                        <>
                          <div className="relative">
                            <input
                              type={showKeys[provider.id] ? 'text' : 'password'}
                              placeholder={`Enter your ${provider.name} API key`}
                              value={localKeys[provider.id]}
                              onChange={(e) =>
                                setLocalKeys((prev) => ({ ...prev, [provider.id]: e.target.value }))
                              }
                              className="w-full px-3.5 py-2 pr-10 bg-black border border-dark-700/80 rounded-xl text-xs text-white placeholder-dark-500 focus:outline-none focus:border-slime-500/50 font-mono"
                            />
                            <button
                              onClick={() =>
                                setShowKeys((prev) => ({ ...prev, [provider.id]: !prev[provider.id] }))
                              }
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-dark-500 hover:text-dark-300"
                            >
                              {showKeys[provider.id] ? <EyeOff size={15} /> : <Eye size={15} />}
                            </button>
                          </div>
                          <button
                            onClick={() => handleSaveApiKey(provider.id)}
                            className="px-3 py-1.5 bg-slime-600 hover:bg-slime-500 text-white text-xs rounded-xl font-semibold transition-colors cursor-pointer"
                          >
                            Save & Detect Models
                          </button>
                        </>
                      ) : (
                        <p className="text-xs text-amber-500">Connect vault to enable encrypted API key storage</p>
                      )}
                    </div>
                  )}

                  {(provider.id === 'ollama' || provider.id === 'lmstudio') && (
                    <div className="space-y-2 pt-2 border-t border-dark-800/60">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-dark-400 font-mono shrink-0">URL:</span>
                        <input
                          type="text"
                          value={provider.baseUrl}
                          onChange={(e) => {
                            setProviders((prev) =>
                              prev.map((p) =>
                                p.id === provider.id ? { ...p, baseUrl: e.target.value } : p
                              )
                            );
                          }}
                          className="flex-1 px-3 py-1.5 bg-black border border-dark-700/80 rounded-xl text-xs text-dark-200 font-mono focus:outline-none focus:border-slime-500/50"
                        />
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SECTION 4: WEB SEARCH & SCRAPERS */}
        {activeSection === 'web' && (
          <div className="space-y-4 animate-fade-in">
            <div className="bg-black rounded-2xl border border-dark-800 p-5 space-y-5 shadow-xl">
              {/* API Key Persistence Toggle */}
              <div className="flex items-center justify-between pb-3 border-b border-dark-800/80">
                <div className="flex flex-col">
                  <span className="text-sm text-white font-semibold">Save API Keys</span>
                  <span className="text-xs text-dark-400">Persist keys to vault .env and localStorage</span>
                </div>
                <button
                  onClick={() =>
                    setSettings((prev) => ({ ...prev, saveApiKeys: !prev.saveApiKeys }))
                  }
                  className={`w-10 h-5 rounded-full transition-colors cursor-pointer ${
                    settings.saveApiKeys ? 'bg-cyan-600' : 'bg-dark-800'
                  }`}
                >
                  <div
                    className={`w-4 h-4 rounded-full bg-white transition-transform ${
                      settings.saveApiKeys ? 'translate-x-5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>

              {/* Web Search Provider */}
              <div className="flex flex-col gap-3">
                <span className="text-xs font-semibold text-dark-400 uppercase tracking-wider">Default Web Search Engine</span>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
                  {(['ddg', 'tavily', 'brave', 'serper', 'searxng', 'custom'] as const).map((provider) => (
                    <button
                      key={provider}
                      onClick={() =>
                        setSettings((prev) => ({ ...prev, searchProvider: provider }))
                      }
                      className={`px-3 py-2 text-xs font-semibold rounded-xl border transition-all uppercase tracking-wider cursor-pointer ${
                        (settings.searchProvider || 'ddg') === provider
                          ? 'bg-cyan-500/10 border-cyan-500/40 text-cyan-400 shadow-[0_0_12px_rgba(34,211,238,0.1)]'
                          : 'bg-black hover:bg-dark-900 border-dark-800 text-dark-400 hover:text-white'
                      }`}
                    >
                      {provider === 'ddg' ? 'DuckDuckGo' :
                       provider === 'searxng' ? 'SearXNG' :
                       provider === 'tavily' ? 'Tavily' :
                       provider === 'brave' ? 'Brave' :
                       provider === 'serper' ? 'Serper' : 'Custom'}
                    </button>
                  ))}
                </div>

                {/* Selected Search Engine Config Card */}
                <div className="mt-2 p-4 bg-dark-950 border border-dark-800/80 rounded-xl space-y-3">
                  {/* DUCKDUCKGO */}
                  {(settings.searchProvider === 'ddg' || !settings.searchProvider) && (
                    <div className="text-xs text-dark-400">
                      <p className="text-cyan-400 font-semibold mb-1">DuckDuckGo Search Engine (Free & Public)</p>
                      <p>Uses DuckDuckGo HTML & Instant Answer API. No API key required.</p>
                    </div>
                  )}

                  {/* TAVILY */}
                  {settings.searchProvider === 'tavily' && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs text-cyan-400 font-semibold">Tavily Search API Key</label>
                        <a href="https://tavily.com" target="_blank" rel="noreferrer" className="text-[11px] text-dark-400 hover:text-cyan-400 underline">Get Tavily Key</a>
                      </div>
                      <div className="flex gap-2">
                        <div className="relative flex-1">
                          <input
                            type={showKeys['tavily'] ? 'text' : 'password'}
                            placeholder="tvly-xxxxxxxxxxxxxxxxxxxxxxxx"
                            value={settings.tavilyApiKey || ''}
                            onChange={(e) => setSettings((prev) => ({ ...prev, tavilyApiKey: e.target.value }))}
                            className="w-full px-3 py-2 pr-10 bg-black border border-dark-700/80 rounded-xl text-xs text-white placeholder-dark-600 focus:outline-none focus:border-cyan-500/50 font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => setShowKeys((prev) => ({ ...prev, tavily: !prev.tavily }))}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-dark-500 hover:text-dark-300"
                          >
                            {showKeys['tavily'] ? <EyeOff size={15} /> : <Eye size={15} />}
                          </button>
                        </div>
                        <button
                          onClick={async () => {
                            if (settings.tavilyApiKey) {
                              await saveApiKeyToVault('tavily', settings.tavilyApiKey);
                              setKeySaved(true);
                              setTimeout(() => setKeySaved(false), 2000);
                            }
                          }}
                          className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer shrink-0"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  )}

                  {/* BRAVE */}
                  {settings.searchProvider === 'brave' && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs text-cyan-400 font-semibold">Brave Search API Key</label>
                        <a href="https://brave.com/search/api" target="_blank" rel="noreferrer" className="text-[11px] text-dark-400 hover:text-cyan-400 underline">Get Brave Key</a>
                      </div>
                      <div className="flex gap-2">
                        <div className="relative flex-1">
                          <input
                            type={showKeys['brave'] ? 'text' : 'password'}
                            placeholder="BSAxxxxxxxxxxxxxxxxxxxxxxxx"
                            value={settings.braveApiKey || ''}
                            onChange={(e) => setSettings((prev) => ({ ...prev, braveApiKey: e.target.value }))}
                            className="w-full px-3 py-2 pr-10 bg-black border border-dark-700/80 rounded-xl text-xs text-white placeholder-dark-600 focus:outline-none focus:border-cyan-500/50 font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => setShowKeys((prev) => ({ ...prev, brave: !prev.brave }))}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-dark-500 hover:text-dark-300"
                          >
                            {showKeys['brave'] ? <EyeOff size={15} /> : <Eye size={15} />}
                          </button>
                        </div>
                        <button
                          onClick={async () => {
                            if (settings.braveApiKey) {
                              await saveApiKeyToVault('brave', settings.braveApiKey);
                              setKeySaved(true);
                              setTimeout(() => setKeySaved(false), 2000);
                            }
                          }}
                          className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer shrink-0"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  )}

                  {/* SERPER */}
                  {settings.searchProvider === 'serper' && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs text-cyan-400 font-semibold">Serper Google API Key</label>
                        <a href="https://serper.dev" target="_blank" rel="noreferrer" className="text-[11px] text-dark-400 hover:text-cyan-400 underline">Get Serper Key</a>
                      </div>
                      <div className="flex gap-2">
                        <div className="relative flex-1">
                          <input
                            type={showKeys['serper'] ? 'text' : 'password'}
                            placeholder="Enter Serper API key"
                            value={settings.serperApiKey || ''}
                            onChange={(e) => setSettings((prev) => ({ ...prev, serperApiKey: e.target.value }))}
                            className="w-full px-3 py-2 pr-10 bg-black border border-dark-700/80 rounded-xl text-xs text-white placeholder-dark-600 focus:outline-none focus:border-cyan-500/50 font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => setShowKeys((prev) => ({ ...prev, serper: !prev.serper }))}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-dark-500 hover:text-dark-300"
                          >
                            {showKeys['serper'] ? <EyeOff size={15} /> : <Eye size={15} />}
                          </button>
                        </div>
                        <button
                          onClick={async () => {
                            if (settings.serperApiKey) {
                              await saveApiKeyToVault('serper', settings.serperApiKey);
                              setKeySaved(true);
                              setTimeout(() => setKeySaved(false), 2000);
                            }
                          }}
                          className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer shrink-0"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  )}

                  {/* SEARXNG */}
                  {settings.searchProvider === 'searxng' && (
                    <div className="space-y-3">
                      <div>
                        <label className="text-xs text-cyan-400 font-semibold block mb-1">SearXNG Instance URL</label>
                        <input
                          type="text"
                          placeholder="http://localhost:8080"
                          value={settings.searxngUrl || ''}
                          onChange={(e) => setSettings((prev) => ({ ...prev, searxngUrl: e.target.value }))}
                          className="w-full px-3 py-2 bg-black border border-dark-700/80 rounded-xl text-xs text-white placeholder-dark-600 focus:outline-none focus:border-cyan-500/50 font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-xs text-dark-400 font-semibold block mb-1">SearXNG API Key (Optional)</label>
                        <div className="flex gap-2">
                          <input
                            type="password"
                            placeholder="Optional authentication key"
                            value={settings.searxngApiKey || ''}
                            onChange={(e) => setSettings((prev) => ({ ...prev, searxngApiKey: e.target.value }))}
                            className="flex-1 px-3 py-2 bg-black border border-dark-700/80 rounded-xl text-xs text-white placeholder-dark-600 focus:outline-none focus:border-cyan-500/50 font-mono"
                          />
                          <button
                            onClick={async () => {
                              if (settings.searxngApiKey) {
                                await saveApiKeyToVault('searxng', settings.searxngApiKey);
                              }
                              setKeySaved(true);
                              setTimeout(() => setKeySaved(false), 2000);
                            }}
                            className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer shrink-0"
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* CUSTOM */}
                  {settings.searchProvider === 'custom' && (
                    <div className="space-y-3">
                      <div>
                        <label className="text-xs text-cyan-400 font-semibold block mb-1">Custom Search Endpoint URL</label>
                        <input
                          type="text"
                          placeholder="https://custom-search.example.com/api/search"
                          value={settings.customSearchUrl || ''}
                          onChange={(e) => setSettings((prev) => ({ ...prev, customSearchUrl: e.target.value }))}
                          className="w-full px-3 py-2 bg-black border border-dark-700/80 rounded-xl text-xs text-white placeholder-dark-600 focus:outline-none focus:border-cyan-500/50 font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-xs text-dark-400 font-semibold block mb-1">Custom Search API Key (Optional)</label>
                        <div className="flex gap-2">
                          <input
                            type="password"
                            placeholder="API Key for custom endpoint"
                            value={settings.customSearchApiKey || ''}
                            onChange={(e) => setSettings((prev) => ({ ...prev, customSearchApiKey: e.target.value }))}
                            className="flex-1 px-3 py-2 bg-black border border-dark-700/80 rounded-xl text-xs text-white placeholder-dark-600 focus:outline-none focus:border-cyan-500/50 font-mono"
                          />
                          <button
                            onClick={() => {
                              setKeySaved(true);
                              setTimeout(() => setKeySaved(false), 2000);
                            }}
                            className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer shrink-0"
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    </div>
                )}
              </div>
              {switchError && (
                <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
                  {switchError}
                </p>
              )}
            </div>

              {/* Scraper Engine Selection */}
              <div className="flex flex-col gap-3 pt-4 border-t border-dark-800">
                <span className="text-xs font-semibold text-dark-400 uppercase tracking-wider">Default Web Scraper Engine</span>
                <div className="grid grid-cols-3 gap-2">
                  {(['jina', 'crawl4ai', 'firecrawl'] as const).map((engine) => (
                    <button
                      key={engine}
                      onClick={() =>
                        setSettings((prev) => ({ ...prev, scraperEngine: engine }))
                      }
                      className={`px-3 py-2 text-xs font-semibold rounded-xl border transition-all uppercase tracking-wider cursor-pointer ${
                        (settings.scraperEngine || 'jina') === engine
                          ? 'bg-cyan-500/10 border-cyan-500/40 text-cyan-400 shadow-[0_0_12px_rgba(34,211,238,0.1)]'
                          : 'bg-black hover:bg-dark-900 border-dark-800 text-dark-400 hover:text-white'
                      }`}
                    >
                      {engine === 'jina' ? 'Jina AI' : engine === 'crawl4ai' ? 'Crawl4AI' : 'Firecrawl'}
                    </button>
                  ))}
                </div>

                {/* Selected Scraper Config Card */}
                <div className="mt-2 p-4 bg-dark-950 border border-dark-800/80 rounded-xl space-y-3">
                  {/* JINA */}
                  {(settings.scraperEngine === 'jina' || !settings.scraperEngine) && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs text-cyan-400 font-semibold">Jina AI Reader API Key (Optional)</label>
                        <a href="https://jina.ai" target="_blank" rel="noreferrer" className="text-[11px] text-dark-400 hover:text-cyan-400 underline">Get Jina Key</a>
                      </div>
                      <div className="flex gap-2">
                        <div className="relative flex-1">
                          <input
                            type={showKeys['jina'] ? 'text' : 'password'}
                            placeholder="jina_xxxxxxxxxxxxxxxxxxxxxxxx"
                            value={settings.jinaApiKey || ''}
                            onChange={(e) => setSettings((prev) => ({ ...prev, jinaApiKey: e.target.value }))}
                            className="w-full px-3 py-2 pr-10 bg-black border border-dark-700/80 rounded-xl text-xs text-white placeholder-dark-600 focus:outline-none focus:border-cyan-500/50 font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => setShowKeys((prev) => ({ ...prev, jina: !prev.jina }))}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-dark-500 hover:text-dark-300"
                          >
                            {showKeys['jina'] ? <EyeOff size={15} /> : <Eye size={15} />}
                          </button>
                        </div>
                        <button
                          onClick={async () => {
                            if (settings.jinaApiKey) {
                              await saveApiKeyToVault('jina', settings.jinaApiKey);
                            }
                            setKeySaved(true);
                            setTimeout(() => setKeySaved(false), 2000);
                          }}
                          className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer shrink-0"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  )}

                  {/* CRAWL4AI */}
                  {settings.scraperEngine === 'crawl4ai' && (
                    <div className="space-y-3">
                      <div>
                        <label className="text-xs text-cyan-400 font-semibold block mb-1">Crawl4AI Server URL</label>
                        <input
                          type="text"
                          placeholder="http://localhost:11235"
                          value={settings.crawl4aiUrl || ''}
                          onChange={(e) => setSettings((prev) => ({ ...prev, crawl4aiUrl: e.target.value }))}
                          className="w-full px-3 py-2 bg-black border border-dark-700/80 rounded-xl text-xs text-white placeholder-dark-600 focus:outline-none focus:border-cyan-500/50 font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-xs text-dark-400 font-semibold block mb-1">Crawl4AI API Key (Optional)</label>
                        <div className="flex gap-2">
                          <input
                            type="password"
                            placeholder="Optional API token"
                            value={settings.crawl4aiApiKey || ''}
                            onChange={(e) => setSettings((prev) => ({ ...prev, crawl4aiApiKey: e.target.value }))}
                            className="flex-1 px-3 py-2 bg-black border border-dark-700/80 rounded-xl text-xs text-white placeholder-dark-600 focus:outline-none focus:border-cyan-500/50 font-mono"
                          />
                          <button
                            onClick={async () => {
                              if (settings.crawl4aiApiKey) {
                                await saveApiKeyToVault('crawl4ai', settings.crawl4aiApiKey);
                              }
                              setKeySaved(true);
                              setTimeout(() => setKeySaved(false), 2000);
                            }}
                            className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer shrink-0"
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* FIRECRAWL */}
                  {settings.scraperEngine === 'firecrawl' && (
                    <div className="space-y-3">
                      <div>
                        <label className="text-xs text-cyan-400 font-semibold block mb-1">Firecrawl API URL</label>
                        <input
                          type="text"
                          placeholder="https://api.firecrawl.dev"
                          value={settings.firecrawlApiUrl || ''}
                          onChange={(e) => setSettings((prev) => ({ ...prev, firecrawlApiUrl: e.target.value }))}
                          className="w-full px-3 py-2 bg-black border border-dark-700/80 rounded-xl text-xs text-white placeholder-dark-600 focus:outline-none focus:border-cyan-500/50 font-mono"
                        />
                      </div>
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-xs text-cyan-400 font-semibold">Firecrawl API Key</label>
                          <a href="https://firecrawl.dev" target="_blank" rel="noreferrer" className="text-[11px] text-dark-400 hover:text-cyan-400 underline">Get Firecrawl Key</a>
                        </div>
                        <div className="flex gap-2">
                          <div className="relative flex-1">
                            <input
                              type={showKeys['firecrawl'] ? 'text' : 'password'}
                              placeholder="fc-xxxxxxxxxxxxxxxxxxxxxxxx"
                              value={settings.firecrawlApiKey || ''}
                              onChange={(e) => setSettings((prev) => ({ ...prev, firecrawlApiKey: e.target.value }))}
                              className="w-full px-3 py-2 pr-10 bg-black border border-dark-700/80 rounded-xl text-xs text-white placeholder-dark-600 focus:outline-none focus:border-cyan-500/50 font-mono"
                            />
                            <button
                              type="button"
                              onClick={() => setShowKeys((prev) => ({ ...prev, firecrawl: !prev.firecrawl }))}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-dark-500 hover:text-dark-300"
                            >
                              {showKeys['firecrawl'] ? <EyeOff size={15} /> : <Eye size={15} />}
                            </button>
                          </div>
                          <button
                            onClick={async () => {
                              if (settings.firecrawlApiKey) {
                                await saveApiKeyToVault('firecrawl', settings.firecrawlApiKey);
                              }
                              setKeySaved(true);
                              setTimeout(() => setKeySaved(false), 2000);
                            }}
                            className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer shrink-0"
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {keySaved && (
                  <p className="text-xs text-slime-400 font-semibold transition-all flex items-center gap-1.5 pt-1">
                    <span className="w-2 h-2 rounded-full bg-slime-400 animate-pulse" />
                    Settings and API credentials updated & saved!
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* SECTION 5: TOOLS & MASTERY */}
        {activeSection === 'tools' && (
          <div className="space-y-5 animate-fade-in">
            <div className="bg-black rounded-2xl border border-dark-800 p-5 space-y-4 shadow-xl">
              <h5 className="text-sm font-semibold text-white mb-2">Enabled Agent Tools</h5>
              <div className="space-y-2">
                <WebToolItem toolName="web_search" />
                <WebToolItem toolName="web_fetch" />
                <UtilityToolItem toolName="bash" />
                <UtilityToolItem toolName="run_code" />
              </div>
            </div>

            <div className="bg-black rounded-2xl border border-dark-800 p-5 space-y-4 shadow-xl">
              <h5 className="text-sm font-semibold text-white">Tool Mastery Progression</h5>
              <p className="text-xs text-dark-400">
                Tools level up automatically as they execute successfully in chats.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-start">
                {Object.keys(TOOL_SETTINGS)
                  .filter((toolId) => toolSettings.enabledTools[toolId])
                  .map((toolId) => {
                    const level = getToolLevel(toolId);
                    return (
                      <ToolLevelCard
                        key={toolId}
                        toolId={toolId}
                        toolName={toolId}
                        level={level}
                        onThumbsUp={() => thumbsUpTool(toolId)}
                        onThumbsDown={() => thumbsDownTool(toolId)}
                      />
                    );
                  })}
              </div>
            </div>
          </div>
        )}

        {/* SECTION 6: CHAT & PREFERENCES */}
        {activeSection === 'chat' && (
          <div className="space-y-5 animate-fade-in">
            <div className="bg-black rounded-2xl border border-dark-800 p-5 space-y-5 shadow-xl">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-sm text-white font-medium">Temperature</label>
                  <span className="text-xs text-slime-400 font-mono bg-dark-900 border border-dark-800 px-2 py-0.5 rounded-lg">
                    {settings.temperature.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="2"
                  step="0.05"
                  value={settings.temperature}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      temperature: parseFloat(e.target.value),
                    }))
                  }
                  className="w-full h-1.5 bg-dark-800 rounded-full appearance-none cursor-pointer accent-slime-500"
                />
              </div>

              <div>
                <label className="text-sm text-white font-medium mb-1.5 block">Custom System Prompt</label>
                <textarea
                  value={settings.systemPrompt}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      systemPrompt: e.target.value,
                    }))
                  }
                  placeholder="Add custom instructions (e.g. 'Prefer TypeScript', 'Write concise code')..."
                  rows={4}
                  className="w-full px-3.5 py-2.5 bg-black border border-dark-700/80 rounded-xl text-xs text-white placeholder-dark-500 focus:outline-none focus:border-slime-500/50 resize-none font-mono"
                />
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-dark-800">
                <span className="text-xs text-white font-medium">Stream Responses</span>
                <button
                  onClick={() =>
                    setSettings((prev) => ({
                      ...prev,
                      streamResponses: !prev.streamResponses,
                    }))
                  }
                  className={`w-10 h-5 rounded-full transition-colors cursor-pointer ${
                    settings.streamResponses ? 'bg-slime-600' : 'bg-dark-800'
                  }`}
                >
                  <div
                    className={`w-4 h-4 rounded-full bg-white transition-transform ${
                      settings.streamResponses ? 'translate-x-5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>

              {/* ── Appearance / Theme ─────────────────────────────── */}
              <div className="pt-2 border-t border-dark-800 space-y-4">
                <div>
                  <label className="text-sm text-white font-medium mb-2 block">Accent Color</label>
                  <div className="flex items-center gap-2 flex-wrap">
                    {['#22c55e', '#06b6d4', '#8b5cf6', '#f59e0b', '#ef4444', '#3b82f6', '#ec4899', '#14b8a6'].map((color) => (
                      <button
                        key={color}
                        onClick={() => setSettings((prev) => ({ ...prev, accentColor: color }))}
                        className={`w-7 h-7 rounded-full transition-all cursor-pointer border-2 ${
                          (settings.accentColor || '#22c55e') === color
                            ? 'border-white scale-110 shadow-lg'
                            : 'border-transparent hover:scale-105'
                        }`}
                        style={{ backgroundColor: color }}
                        title={color}
                        aria-label={`Set accent color ${color}`}
                      />
                    ))}
                    <label className="relative w-7 h-7 rounded-full overflow-hidden cursor-pointer border-2 border-dark-600 hover:border-dark-400 transition-colors" title="Custom color">
                      <input
                        type="color"
                        value={settings.accentColor || '#22c55e'}
                        onChange={(e) => setSettings((prev) => ({ ...prev, accentColor: e.target.value }))}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      />
                      <div className="w-full h-full" style={{ background: 'conic-gradient(red, yellow, lime, cyan, blue, magenta, red)' }} />
                    </label>
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-xs text-white font-medium">Theme Mode</span>
                  <div className="flex items-center gap-1 bg-dark-900 border border-dark-700 rounded-lg p-0.5">
                    <button
                      onClick={() => setSettings((prev) => ({ ...prev, themeMode: 'dark' }))}
                      className={`px-3 py-1 text-xs rounded-md transition-colors cursor-pointer ${
                        (settings.themeMode || 'dark') === 'dark'
                          ? 'bg-slime-500/20 text-slime-400 font-semibold'
                          : 'text-dark-400 hover:text-dark-200'
                      }`}
                    >
                      Dark
                    </button>
                    <button
                      onClick={() => setSettings((prev) => ({ ...prev, themeMode: 'light' }))}
                      className={`px-3 py-1 text-xs rounded-md transition-colors cursor-pointer ${
                        (settings.themeMode || 'dark') === 'light'
                          ? 'bg-slime-500/20 text-slime-400 font-semibold'
                          : 'text-dark-400 hover:text-dark-200'
                      }`}
                    >
                      Light
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-xs text-white font-medium">Show Title Bar Brand</span>
                  <button
                    onClick={() =>
                      setSettings((prev) => ({
                        ...prev,
                        showTitleBarBrand: !(prev.showTitleBarBrand ?? true),
                      }))
                    }
                    className={`w-10 h-5 rounded-full transition-colors cursor-pointer ${
                      (settings.showTitleBarBrand ?? true) ? 'bg-slime-600' : 'bg-dark-800'
                    }`}
                  >
                    <div
                      className={`w-4 h-4 rounded-full bg-white transition-transform ${
                        (settings.showTitleBarBrand ?? true) ? 'translate-x-5' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>
              </div>
            </div>

            {/* Danger Zone */}
            <div className="bg-black rounded-2xl border border-red-900/40 p-5 space-y-3 shadow-xl">
              <h5 className="text-xs font-bold text-red-400 uppercase tracking-wider">Danger Zone</h5>
              <button
                onClick={() => {
                  if (confirm('Clear all conversations? This cannot be undone.')) {
                    clearAllConversations();
                  }
                }}
                className="w-full py-2.5 bg-red-500/10 border border-red-500/30 text-red-400 rounded-xl text-xs font-semibold hover:bg-red-500/20 transition-colors cursor-pointer"
              >
                Clear All Conversations
              </button>
            </div>
          </div>
        )}

        {/* SECTION 7: VOICE & AUDIO (TTS) */}
        {activeSection === 'voice' && (
          <div className="space-y-5 animate-fade-in">
            <div className="bg-black rounded-2xl border border-dark-800 p-5 space-y-5 shadow-xl">
              <div className="flex items-center justify-between pb-3 border-b border-dark-800">
                <div className="flex items-center gap-2">
                  <Volume2 size={16} className="text-amber-400" />
                  <span className="text-sm font-semibold text-white">Speech Synthesis (TTS)</span>
                </div>
                <span className="text-xs text-dark-500 font-mono">
                  {typeof window !== 'undefined' && 'speechSynthesis' in window ? 'Supported' : 'Unavailable'}
                </span>
              </div>

              {/* Voice Selection */}
              <div>
                <label className="text-sm text-white font-medium mb-1.5 block">Synthesis Voice</label>
                <select
                  value={settings.ttsVoice || ''}
                  onChange={(e) => setSettings((prev) => ({ ...prev, ttsVoice: e.target.value }))}
                  className="w-full px-3.5 py-2.5 bg-dark-900 border border-dark-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-amber-500/50 cursor-pointer font-sans"
                >
                  <option value="">Default System Voice (Auto-detect)</option>
                  {voices.map((v) => (
                    <option key={`${v.name}-${v.lang}`} value={v.name}>
                      {v.name} ({v.lang}) {v.default ? '★ Default' : ''}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-dark-500 mt-1">
                  Available voices provided by your browser operating system.
                </p>
              </div>

              {/* Speech Rate Slider */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-sm text-white font-medium">Speech Rate</label>
                  <span className="text-xs text-amber-400 font-mono bg-dark-900 border border-dark-800 px-2 py-0.5 rounded-lg">
                    {(settings.ttsRate ?? 1.0).toFixed(1)}x
                  </span>
                </div>
                <input
                  type="range"
                  min="0.5"
                  max="2.0"
                  step="0.05"
                  value={settings.ttsRate ?? 1.0}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      ttsRate: parseFloat(e.target.value),
                    }))
                  }
                  className="w-full h-1.5 bg-dark-800 rounded-full appearance-none cursor-pointer accent-amber-500"
                />
                <div className="flex justify-between text-[10px] text-dark-500 mt-1 font-mono">
                  <span>0.5x (Slow)</span>
                  <span>1.0x (Normal)</span>
                  <span>2.0x (Fast)</span>
                </div>
              </div>

              {/* Speech Pitch Slider */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-sm text-white font-medium">Speech Pitch</label>
                  <span className="text-xs text-amber-400 font-mono bg-dark-900 border border-dark-800 px-2 py-0.5 rounded-lg">
                    {(settings.ttsPitch ?? 1.0).toFixed(1)}x
                  </span>
                </div>
                <input
                  type="range"
                  min="0.5"
                  max="1.5"
                  step="0.05"
                  value={settings.ttsPitch ?? 1.0}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      ttsPitch: parseFloat(e.target.value),
                    }))
                  }
                  className="w-full h-1.5 bg-dark-800 rounded-full appearance-none cursor-pointer accent-amber-500"
                />
                <div className="flex justify-between text-[10px] text-dark-500 mt-1 font-mono">
                  <span>0.5x (Deep)</span>
                  <span>1.0x (Default)</span>
                  <span>1.5x (High)</span>
                </div>
              </div>

              {/* Auto-readback toggle */}
              <div className="flex items-center justify-between pt-3 border-t border-dark-800">
                <div>
                  <div className="text-xs text-white font-medium">Auto-readback Assistant Responses</div>
                  <div className="text-[11px] text-dark-500 mt-0.5">
                    Automatically speak completed assistant answers using selected voice
                  </div>
                </div>
                <button
                  onClick={() =>
                    setSettings((prev) => ({
                      ...prev,
                      ttsAutoReadback: !prev.ttsAutoReadback,
                    }))
                  }
                  className={`w-10 h-5 rounded-full transition-colors cursor-pointer shrink-0 ${
                    settings.ttsAutoReadback ? 'bg-amber-600' : 'bg-dark-800'
                  }`}
                >
                  <div
                    className={`w-4 h-4 rounded-full bg-white transition-transform ${
                      settings.ttsAutoReadback ? 'translate-x-5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>

              {/* Play Test Voice Button */}
              <div className="pt-3 border-t border-dark-800">
                <button
                  onClick={handlePlaySample}
                  className={`w-full py-2.5 px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                    isPlayingSample
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                      : 'bg-dark-800 hover:bg-dark-750 text-white border border-dark-700'
                  }`}
                >
                  {isPlayingSample ? (
                    <>
                      <Pause size={14} className="text-amber-400" />
                      <span>Stop Voice Sample</span>
                    </>
                  ) : (
                    <>
                      <Play size={14} className="text-amber-400" />
                      <span>Play Test Voice Sample</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Speech-to-Text (Whisper) Card */}
            <div className="bg-black rounded-2xl border border-dark-800 p-5 space-y-4 shadow-xl">
              <div className="flex items-center justify-between pb-3 border-b border-dark-800">
                <div className="flex items-center gap-2">
                  <Mic size={16} className="text-cyan-400" />
                  <span className="text-sm font-semibold text-white">Speech-to-Text (Whisper)</span>
                </div>
                <span className="text-xs text-cyan-400 font-mono">Local-first</span>
              </div>

              <div>
                <label className="text-sm text-white font-medium mb-1.5 block">Local Whisper Endpoint</label>
                <input
                  type="text"
                  value={settings.sttEndpoint ?? ''}
                  onChange={(e) => setSettings((prev) => ({ ...prev, sttEndpoint: e.target.value }))}
                  placeholder="http://127.0.0.1:8080/inference"
                  className="w-full px-3.5 py-2.5 bg-dark-900 border border-dark-700/80 rounded-xl text-xs text-white placeholder-dark-600 focus:outline-none focus:border-cyan-500/50 font-mono"
                />
                <p className="text-[11px] text-dark-500 mt-1">
                  Hold the mic button in the chat to dictate. When set, audio is transcribed by
                  your local whisper.cpp server and never leaves the machine; when empty, the
                  browser's built-in dictation is used if available.
                </p>
              </div>
            </div>

            {/* Slime RPG Procedural Synthesizer Audio Card */}
            <div className="bg-black rounded-2xl border border-slime-500/20 p-5 space-y-4 shadow-xl">
              <div className="flex items-center justify-between pb-3 border-b border-dark-800">
                <div className="flex items-center gap-2">
                  <Music size={16} className="text-slime-400" />
                  <span className="text-sm font-semibold text-white">Slime RPG Synthesizer Audio (SFX)</span>
                </div>
                <span className="text-xs text-slime-400 font-mono">Web Audio API</span>
              </div>

              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold text-white">Synthesizer Sound Effects</div>
                  <div className="text-[11px] text-dark-400 mt-0.5">
                    Tactile squish, level-up arpeggios, bubble pops, and sonar pings
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    slimeAudio.toggleMute();
                    setSettings(prev => ({ ...prev }));
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-all cursor-pointer ${
                    !slimeAudio.getMuted()
                      ? 'bg-slime-500/20 text-slime-400 border border-slime-500/40'
                      : 'bg-dark-800 text-dark-500 border border-dark-700'
                  }`}
                >
                  {!slimeAudio.getMuted() ? 'ENABLED' : 'MUTED'}
                </button>
              </div>

              {/* Sound Test Buttons */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-dark-800">
                <button
                  type="button"
                  onClick={() => slimeAudio.playSquish()}
                  className="px-2.5 py-1.5 bg-dark-900 hover:bg-dark-800 text-slime-400 border border-dark-700/80 rounded-lg text-xs font-mono transition-all btn-slime-tactile cursor-pointer"
                >
                  Squish SFX
                </button>
                <button
                  type="button"
                  onClick={() => slimeAudio.playPop()}
                  className="px-2.5 py-1.5 bg-dark-900 hover:bg-dark-800 text-cyan-400 border border-dark-700/80 rounded-lg text-xs font-mono transition-all btn-slime-tactile cursor-pointer"
                >
                  Bubble Pop
                </button>
                <button
                  type="button"
                  onClick={() => slimeAudio.playLevelUp()}
                  className="px-2.5 py-1.5 bg-dark-900 hover:bg-dark-800 text-amber-400 border border-dark-700/80 rounded-lg text-xs font-mono transition-all btn-slime-tactile cursor-pointer"
                >
                  Level Up Chime
                </button>
                <button
                  type="button"
                  onClick={() => slimeAudio.playPing()}
                  className="px-2.5 py-1.5 bg-dark-900 hover:bg-dark-800 text-violet-400 border border-dark-700/80 rounded-lg text-xs font-mono transition-all btn-slime-tactile cursor-pointer"
                >
                  Sonar Ping
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

/**
 * Vault Doctor: read-only diagnostics over the vault. Reports file
 * counts, corrupt files, and storage; a "Re-scan" button refreshes.
 * Repair is left to the Vault Migration Tool — this panel only finds
 * problems, it never mutates (per the Vault terminology in CONTEXT.md).
 */
function VaultDoctor() {
  const [diag, setDiag] = useState<VaultDiagnostics | null>(null);
  const [scanning, setScanning] = useState(false);

  const scan = async () => {
    setScanning(true);
    try {
      setDiag(await diagnoseVault());
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="bg-dark-800/50 border border-dark-700 rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Stethoscope size={15} className="text-purple-400" />
          <h5 className="text-sm font-semibold text-white">Vault Doctor</h5>
        </div>
        <button
          onClick={scan}
          disabled={scanning}
          className="flex items-center gap-2 px-3 py-1.5 bg-dark-700 hover:bg-dark-600 disabled:opacity-50 text-xs text-dark-100 rounded-lg font-medium cursor-pointer"
        >
          <RefreshCw size={12} className={scanning ? 'animate-spin' : ''} />
          {scanning ? 'Scanning…' : diag ? 'Re-scan' : 'Run scan'}
        </button>
      </div>

      {diag && (
        <div className="space-y-2 text-xs">
          <div className="flex items-center gap-2 text-dark-200">
            <CheckCircle size={13} className="text-emerald-400" />
            <span>
              {diag.parseableCount}/{diag.chatFileCount} chat files parse
              {diag.corruptCount > 0 && (
                <span className="text-amber-400"> · {diag.corruptCount} parked as corrupt</span>
              )}
            </span>
          </div>
          <div className="flex items-center gap-2 text-dark-200">
            <FolderOpen size={13} className="text-dark-400" />
            <span>{diag.attachmentCount} attachment files · {diag.trashCount} trashed files</span>
          </div>
          {diag.storageInfo && (
            <div className="flex items-center gap-2 text-dark-200">
              <AlertTriangle size={13} className={diag.storageInfo.isNearLimit ? 'text-amber-400' : 'text-dark-400'} />
              <span>
                {diag.storageInfo.fileCount} files · {formatBytes(diag.storageInfo.used)} used
                {diag.storageInfo.isNearLimit && ' · storage near limit!'}
              </span>
            </div>
          )}
          {diag.corruptCount === 0 && diag.chatFileCount > 0 && (
            <p className="text-emerald-400/80">No corruption detected.</p>
          )}
        </div>
      )}

      {!diag && !scanning && (
        <p className="text-xs text-dark-500">
          Scans the vault for corrupt chats, missing attachments, and storage pressure.
        </p>
      )}
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}