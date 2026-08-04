import React, { createContext, useContext, useState, useCallback } from 'react';
import { ToolLevel, ToolRule, TOOL_SETTINGS } from '../types';
import {
  createToolLevel,
  updateToolLevelAfterCall,
  updateToolLevelAfterThumb,
} from '../api/toolLeveling';

interface ToolSettingsState {
  enabledTools: Record<string, boolean>;
}

interface ToolLevelsState {
  levels: Record<string, ToolLevel>;
}

export interface ToolContextType {
  toolSettings: ToolSettingsState;
  toolLevels: ToolLevelsState;
  toolRules: Record<string, ToolRule>;
  isExecutingTool: boolean;
  activeTools: string[];
  toolApprovalState: Record<string, 'pending' | 'approved' | 'denied'>;
  toggleTool: (toolName: string) => void;
  setToolRule: (toolName: string, rule: ToolRule) => void;
  resetToolSettings: () => void;
  getToolLevel: (toolId: string) => ToolLevel;
  recordToolCall: (toolId: string, success: boolean, durationMs: number) => void;
  thumbsUpTool: (toolId: string) => void;
  thumbsDownTool: (toolId: string) => void;
  setToolApproval: (toolName: string, state: 'pending' | 'approved' | 'denied') => void;
  setIsExecutingTool: (executing: boolean) => void;
  mergeVaultToolLevels: (vaultLevels: Record<string, ToolLevel>) => void;
}

const ToolContext = createContext<ToolContextType | null>(null);

const DEFAULT_TOOL_SETTINGS: ToolSettingsState = {
  enabledTools: Object.keys(TOOL_SETTINGS).reduce((acc, key) => {
    acc[key] = TOOL_SETTINGS[key as keyof typeof TOOL_SETTINGS]?.enabled ?? true;
    return acc;
  }, {} as Record<string, boolean>),
};

const DEFAULT_TOOL_LEVELS: ToolLevelsState = {
  levels: {},
};

export function ToolProvider({ children }: { children: React.ReactNode }) {
  // Initialize tool settings from localStorage (was previously done
  // in the legacy AppContext). Keys mirror the legacy 'mm_*' shape.
  const [toolSettings, setToolSettings] = useState<ToolSettingsState>(() => {
    try {
      const saved = localStorage.getItem('mm_tool_settings');
      if (saved) return JSON.parse(saved) as ToolSettingsState;
    } catch {
      // fall through to default
    }
    return DEFAULT_TOOL_SETTINGS;
  });
  const [toolLevels, setToolLevels] = useState<ToolLevelsState>(() => {
    try {
      const saved = localStorage.getItem('mm_tool_levels');
      if (saved) return JSON.parse(saved) as ToolLevelsState;
    } catch {
      // fall through to default
    }
    return DEFAULT_TOOL_LEVELS;
  });
  // Per-tool approval rules (`ask` | `allow` | `deny`). Consumed by the
  // Agent Orchestrator via `applyToolRules` in the AppContext adapter.
  const [toolRules, setToolRules] = useState<Record<string, ToolRule>>(() => {
    try {
      const saved = localStorage.getItem('mm_tool_rules');
      if (saved) return JSON.parse(saved) as Record<string, ToolRule>;
    } catch {
      // fall through to empty
    }
    return {};
  });
  const [isExecutingTool, setIsExecutingTool] = useState(false);
  const [activeTools] = useState<string[]>([]);
  const [toolApprovalState, setToolApprovalState] = useState<Record<string, 'pending' | 'approved' | 'denied'>>({});

  // Persist tool settings/levels to localStorage so the focused
  // context is a drop-in replacement for the legacy AppContext's
  // per-field localStorage writes.
  React.useEffect(() => {
    try {
      localStorage.setItem('mm_tool_settings', JSON.stringify(toolSettings));
    } catch {
      // storage may be full or unavailable; ignore
    }
  }, [toolSettings]);
  React.useEffect(() => {
    try {
      localStorage.setItem('mm_tool_levels', JSON.stringify(toolLevels));
    } catch {
      // storage may be full or unavailable; ignore
    }
  }, [toolLevels]);
  React.useEffect(() => {
    try {
      localStorage.setItem('mm_tool_rules', JSON.stringify(toolRules));
    } catch {
      // storage may be full or unavailable; ignore
    }
  }, [toolRules]);

  const toggleTool = useCallback((toolName: string) => {
    setToolSettings(prev => ({
      ...prev,
      enabledTools: { ...prev.enabledTools, [toolName]: !prev.enabledTools[toolName] },
    }));
  }, []);

  const setToolRule = useCallback((toolName: string, rule: ToolRule) => {
    setToolRules(prev => ({ ...prev, [toolName]: rule }));
  }, []);

  const resetToolSettings = useCallback(() => {
    setToolSettings(DEFAULT_TOOL_SETTINGS);
  }, []);

  const getToolLevel = useCallback((toolId: string): ToolLevel => {
    return toolLevels.levels[toolId] || createToolLevel(toolId);
  }, [toolLevels]);

  const recordToolCall = useCallback((toolId: string, success: boolean, durationMs: number) => {
    setToolLevels(prev => {
      const current = prev.levels[toolId] || createToolLevel(toolId);
      const next = updateToolLevelAfterCall(current, success, durationMs);
      return {
        ...prev,
        levels: { ...prev.levels, [toolId]: next },
      };
    });
  }, []);

  const thumbsUpTool = useCallback((toolId: string) => {
    setToolLevels(prev => {
      const current = prev.levels[toolId] || createToolLevel(toolId);
      return {
        ...prev,
        levels: { ...prev.levels, [toolId]: updateToolLevelAfterThumb(current, 'up') },
      };
    });
  }, []);

  const thumbsDownTool = useCallback((toolId: string) => {
    setToolLevels(prev => {
      const current = prev.levels[toolId] || createToolLevel(toolId);
      return {
        ...prev,
        levels: { ...prev.levels, [toolId]: updateToolLevelAfterThumb(current, 'down') },
      };
    });
  }, []);

  const setToolApproval = useCallback((toolName: string, state: 'pending' | 'approved' | 'denied') => {
    setToolApprovalState(prev => ({ ...prev, [toolName]: state }));
  }, []);

  // Merge tool levels loaded from the on-disk Vault. Used by the
  // legacy AppContext's mount-time vault sync. Future code should
  // use the focused `useTools()` hook directly.
  const mergeVaultToolLevels = useCallback((vaultLevels: Record<string, ToolLevel>) => {
    if (!vaultLevels || Object.keys(vaultLevels).length === 0) return;
    setToolLevels(prev => ({ ...prev, levels: { ...prev.levels, ...vaultLevels } }));
  }, []);

  return (
    <ToolContext.Provider value={{
      toolSettings,
      toolLevels,
      toolRules,
      isExecutingTool,
      activeTools,
      toolApprovalState,
      toggleTool,
      setToolRule,
      resetToolSettings,
      getToolLevel,
      recordToolCall,
      thumbsUpTool,
      thumbsDownTool,
      setToolApproval,
      setIsExecutingTool,
      mergeVaultToolLevels,
    }}>
      {children}
    </ToolContext.Provider>
  );
}

export function useTools() {
  const context = useContext(ToolContext);
  if (!context) throw new Error('useTools must be used within ToolProvider');
  return context;
}