import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { AppSettings, DEFAULT_SETTINGS, QuickPrompt } from '../types';
import { createQuickPrompt } from '../api/prompts/promptLibrary';

/** localStorage key used to persist AppSettings across sessions */
const STORAGE_KEY = 'slime_ai_settings';

function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      // Merge with defaults so any new fields are populated
      return { ...DEFAULT_SETTINGS, ...parsed };
    }
  } catch {
    // Ignore parse errors — fall through to defaults
  }
  return DEFAULT_SETTINGS;
}

function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // localStorage quota exceeded or disabled — silently ignore
  }
}

export interface SettingsContextType {
  settings: AppSettings;
  setSettings: React.Dispatch<React.SetStateAction<AppSettings>>;
  isSidebarOpen: boolean;
  setIsSidebarOpen: React.Dispatch<React.SetStateAction<boolean>>;
  showSettings: boolean;
  setShowSettings: React.Dispatch<React.SetStateAction<boolean>>;
  /** Reusable prompt templates, persisted inside AppSettings. */
  quickPrompts: QuickPrompt[];
  addQuickPrompt: (name: string, content: string) => void;
  removeQuickPrompt: (id: string) => void;
  error: string | null;
  setError: (error: string | null) => void;
  isLoading: boolean;
  setIsLoading: (loading: boolean) => void;
  /**
   * Cross-component routing flag. When non-null, the WebScraper
   * tab should pick up this query and run a search against it. Used
   * by the chat panel to hand a search intent off to the scraper.
   */
  pendingWebSearch: string | null;
  setPendingWebSearch: (query: string | null) => void;
  /**
   * Per-session prompt history. The most-recent prompt is at the
   * head. `inputHistoryIndex` tracks the user's current position
   * when arrow-keying through prior prompts (-1 = "editing fresh").
   * `addToInputHistory` deduplicates and caps the buffer at 50.
   */
  inputHistory: string[];
  inputHistoryIndex: number;
  addToInputHistory: (content: string) => void;
  /** When true, the chat runs the same prompt against several models at once. */
  isCompareMode: boolean;
  setIsCompareMode: React.Dispatch<React.SetStateAction<boolean>>;
  compareModels: string[];
  setCompareModels: React.Dispatch<React.SetStateAction<string[]>>;
}

const SettingsContext = createContext<SettingsContextType | null>(null);

export function SettingsProvider({ children, initialSettings }: { children: React.ReactNode; initialSettings?: AppSettings }) {
  const [settings, setSettings] = useState<AppSettings>(initialSettings || loadSettings());
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [pendingWebSearch, setPendingWebSearch] = useState<string | null>(null);
  const [inputHistory, setInputHistory] = useState<string[]>([]);
  const [inputHistoryIndex, setInputHistoryIndex] = useState(-1);
  const [isCompareMode, setIsCompareMode] = useState(false);
  const [compareModels, setCompareModels] = useState<string[]>([]);

  // Persist settings to localStorage whenever they change
  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  // QuickPrompts live inside AppSettings so they persist with the
  // rest of the settings. addQuickPrompt ignores empty input and
  // returns void; the ChatPanel UI disables its save button instead.
  const addQuickPrompt = useCallback((name: string, content: string) => {
    const prompt = createQuickPrompt(name, content);
    if (!prompt) return;
    setSettings(prev => ({
      ...prev,
      quickPrompts: [...prev.quickPrompts, prompt],
    }));
  }, []);

  const removeQuickPrompt = useCallback((id: string) => {
    setSettings(prev => ({
      ...prev,
      quickPrompts: prev.quickPrompts.filter(q => q.id !== id),
    }));
  }, []);

  const addToInputHistory = useCallback((content: string) => {
    if (!content.trim()) return;
    setInputHistory(prev => {
      const filtered = prev.filter(item => item !== content);
      return [content, ...filtered].slice(0, 50);
    });
    setInputHistoryIndex(-1);
  }, []);

  return (
    <SettingsContext.Provider value={{
      settings,
      setSettings,
      isSidebarOpen,
      setIsSidebarOpen,
      showSettings,
      setShowSettings,
      quickPrompts: settings.quickPrompts,
      addQuickPrompt,
      removeQuickPrompt,
      error,
      setError,
      isLoading,
      setIsLoading,
      pendingWebSearch,
      setPendingWebSearch,
      inputHistory,
      inputHistoryIndex,
      addToInputHistory,
      isCompareMode,
      setIsCompareMode,
      compareModels,
      setCompareModels,
    }}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const context = useContext(SettingsContext);
  if (!context) throw new Error('useSettings must be used within SettingsProvider');
  return context;
}