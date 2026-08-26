import React, { createContext, useContext, useState, useCallback } from 'react';
import { ToolLevel, ToolRule, TOOL_SETTINGS, ToolExecutionSettings, DEFAULT_TOOL_SETTINGS } from '../types';
import { recordSlimeEvent } from '../utils/slimeProgress';
import {
  createToolLevel,
  updateToolLevelAfterCall,
  updateToolLevelAfterThumb,
} from '../api/toolLeveling';
import {
  handleToolExecution,
  executeToolWithSettings,
  cancelToolExecution,
  executeToolsParallel,
  TOOL_DEFINITIONS,
  AVAILABLE_TOOLS,
  getEnabledTools,
  ToolDispatcherSeams,
} from '../api/tools/toolDispatcher';

export interface ToolSettingsState {
  enabledTools: Record<string, boolean>;
}

export interface ToolLevelsState {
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

  // Execution dispatchers
  executeTool: (name: string, args: Record<string, any>, onStream?: (chunk: string) => void, seams?: ToolDispatcherSeams) => Promise<any>;
  executeToolWithSettings: typeof executeToolWithSettings;
  cancelToolExecution: typeof cancelToolExecution;
  executeToolsParallel: typeof executeToolsParallel;
}

const ToolContext = createContext<ToolContextType | null>(null);

const DEFAULT_TOOL_SETTINGS_STATE: ToolSettingsState = {
  enabledTools: Object.keys(TOOL_SETTINGS).reduce((acc, key) => {
    acc[key] = TOOL_SETTINGS[key as keyof typeof TOOL_SETTINGS]?.enabled ?? true;
    return acc;
  }, {} as Record<string, boolean>),
};

const DEFAULT_TOOL_LEVELS: ToolLevelsState = {
  levels: {},
};

export function ToolProvider({ children }: { children: React.ReactNode }) {
  const [toolSettings, setToolSettings] = useState<ToolSettingsState>(() => {
    try {
      const saved = localStorage.getItem('mm_tool_settings');
      if (saved) return JSON.parse(saved) as ToolSettingsState;
    } catch {
      // fall through to default
    }
    return DEFAULT_TOOL_SETTINGS_STATE;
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
    setToolSettings((prev) => ({
      ...prev,
      enabledTools: { ...prev.enabledTools, [toolName]: !prev.enabledTools[toolName] },
    }));
  }, []);

  const setToolRule = useCallback((toolName: string, rule: ToolRule) => {
    setToolRules((prev) => ({ ...prev, [toolName]: rule }));
  }, []);

  const resetToolSettings = useCallback(() => {
    setToolSettings(DEFAULT_TOOL_SETTINGS_STATE);
  }, []);

  const getToolLevel = useCallback(
    (toolId: string): ToolLevel => {
      return toolLevels.levels[toolId] || createToolLevel(toolId);
    },
    [toolLevels]
  );

  const recordToolCall = useCallback((toolId: string, success: boolean, durationMs: number) => {
    setToolLevels((prev) => {
      const current = prev.levels[toolId] || createToolLevel(toolId);
      const next = updateToolLevelAfterCall(current, success, durationMs);
      return {
        ...prev,
        levels: { ...prev.levels, [toolId]: next },
      };
    });
  }, []);

  const thumbsUpTool = useCallback((toolId: string) => {
    setToolLevels((prev) => {
      const current = prev.levels[toolId] || createToolLevel(toolId);
      return {
        ...prev,
        levels: { ...prev.levels, [toolId]: updateToolLevelAfterThumb(current, 'up') },
      };
    });
    // Positive tool feedback advances the "Mastery Progression" quest.
    recordSlimeEvent('tool_feedback');
  }, []);

  const thumbsDownTool = useCallback((toolId: string) => {
    setToolLevels((prev) => {
      const current = prev.levels[toolId] || createToolLevel(toolId);
      return {
        ...prev,
        levels: { ...prev.levels, [toolId]: updateToolLevelAfterThumb(current, 'down') },
      };
    });
  }, []);

  const setToolApproval = useCallback((toolName: string, state: 'pending' | 'approved' | 'denied') => {
    setToolApprovalState((prev) => ({ ...prev, [toolName]: state }));
  }, []);

  const mergeVaultToolLevels = useCallback((vaultLevels: Record<string, ToolLevel>) => {
    if (!vaultLevels || Object.keys(vaultLevels).length === 0) return;
    setToolLevels((prev) => ({ ...prev, levels: { ...prev.levels, ...vaultLevels } }));
  }, []);

  const executeTool = useCallback(
    async (
      name: string,
      args: Record<string, any>,
      onStream?: (chunk: string) => void,
      seams?: ToolDispatcherSeams
    ): Promise<any> => {
      setIsExecutingTool(true);
      try {
        return await executeToolWithSettings(name, args, DEFAULT_TOOL_SETTINGS, onStream, undefined, seams);
      } finally {
        setIsExecutingTool(false);
      }
    },
    []
  );

  return (
    <ToolContext.Provider
      value={{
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
        executeTool,
        executeToolWithSettings,
        cancelToolExecution,
        executeToolsParallel,
      }}
    >
      {children}
    </ToolContext.Provider>
  );
}

export function useTools() {
  const context = useContext(ToolContext);
  if (!context) throw new Error('useTools must be used within ToolProvider');
  return context;
}

export { TOOL_DEFINITIONS, AVAILABLE_TOOLS, getEnabledTools };