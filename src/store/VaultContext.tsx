import React, { createContext, useContext, useState, useCallback } from 'react';
import {
  UserMemory,
  ModelMemory,
  hasFileSystemAccess as checkFileSystemAccess,
  selectVaultFolder,
  restoreVaultHandle,
  requestVaultPermission,
  isVaultConnected,
  getVaultName,
  saveEnvToVault,
  listVaults,
  switchVault as switchVaultHandle,
} from '../api/vault';

interface VaultState {
  vaultConnected: boolean;
  vaultName: string | null;
  lastSyncTime: number | null;
  isSyncing: boolean;
  isFallbackMode: boolean;
}

export interface VaultContextType {
  vault: VaultState;
  vaultRegistry: string[];
  userMemory: UserMemory | null;
  modelMemories: ModelMemory[];
  connectVault: () => Promise<boolean>;
  disconnectVault: () => void;
  switchVault: (name: string) => Promise<boolean>;
  refreshVaultRegistry: () => Promise<void>;
  syncConversations: () => Promise<void>;
  updateModelMemory: (modelId: string, provider: string, context: string) => Promise<void>;
  updateUserMemory: (memory: UserMemory) => Promise<void>;
  refreshVaultState: () => void;
  hasFileSystemAccess: () => boolean;
  saveApiKeyToVault: (providerId: string, apiKey: string) => Promise<void>;
  loadUserMemory: () => Promise<UserMemory | null>;
  loadModelMemories: () => Promise<ModelMemory[]>;
}

const VaultContext = createContext<VaultContextType | null>(null);

export function VaultProvider({ children, initialVaultState }: { children: React.ReactNode; initialVaultState?: Partial<VaultState> }) {
  const [vault, setVault] = useState<VaultState>({
    vaultConnected: false,
    vaultName: null,
    lastSyncTime: null,
    isSyncing: false,
    isFallbackMode: false,
    ...initialVaultState,
  });
  const [userMemory, setUserMemory] = useState<UserMemory | null>(null);
  const [modelMemories, setModelMemories] = useState<ModelMemory[]>([]);
  const [vaultRegistry, setVaultRegistry] = useState<string[]>([]);

  const refreshVaultRegistry = useCallback(async () => {
    setVaultRegistry(await listVaults());
  }, []);

  // Automatically attempt restoring vault connection on app mount / refresh
  React.useEffect(() => {
    async function autoRestoreVault() {
      if (!checkFileSystemAccess()) return;
      try {
        const handle = await restoreVaultHandle();
        if (handle) {
          const connected = isVaultConnected();
          const name = getVaultName() || handle.name;
          setVault(prev => ({
            ...prev,
            vaultConnected: true,
            vaultName: name,
            isFallbackMode: false,
          }));
          console.log('[VaultContext] Auto-restored Obsidian vault handle:', name);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('slime:vault-changed'));
          }
        }
        await refreshVaultRegistry();
      } catch (err) {
        console.warn('[VaultContext] Auto-restore vault handle error:', err);
      }
    }
    autoRestoreVault();
  }, [refreshVaultRegistry]);

  const connectVault = useCallback(async (): Promise<boolean> => {
    if (!checkFileSystemAccess()) {
      console.warn('[VaultContext] File System Access API not available');
      return false;
    }

    setVault(prev => ({ ...prev, isSyncing: true }));

    try {
      // 1. Try restoring a previously granted handle
      let handle = await restoreVaultHandle();
      if (!handle) {
        // 2. No saved handle — show the native directory picker
        const vaultName = await selectVaultFolder();
        if (!vaultName) {
          // User cancelled the picker
          setVault(prev => ({ ...prev, isSyncing: false }));
          return false;
        }
        // 3. After picker, restore the handle
        handle = await restoreVaultHandle();
      }

      // 4. If handle exists but permission was lost, re-request
      if (!handle) {
        const granted = await requestVaultPermission();
        if (!granted) {
          setVault(prev => ({ ...prev, isSyncing: false }));
          console.warn('[VaultContext] Vault permission denied');
          return false;
        }
      }

      const connected = isVaultConnected();
      const name = getVaultName();
      setVault(prev => ({
        ...prev,
        vaultConnected: connected,
        vaultName: name,
        isSyncing: false,
        lastSyncTime: connected ? Date.now() : prev.lastSyncTime,
        isFallbackMode: !checkFileSystemAccess(),
      }));
      await refreshVaultRegistry();

      if (connected && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('slime:vault-changed'));
      }

      return connected;
    } catch (err) {
      console.error('[VaultContext] connectVault failed:', err);
      setVault(prev => ({ ...prev, isSyncing: false }));
      return false;
    }
  }, [refreshVaultRegistry]);

  const switchVault = useCallback(async (name: string): Promise<boolean> => {
    const ok = await switchVaultHandle(name);
    if (ok) {
      setVault(prev => ({
        ...prev,
        vaultConnected: true,
        vaultName: getVaultName(),
        lastSyncTime: Date.now(),
      }));
      await refreshVaultRegistry();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('slime:vault-changed'));
      }
    }
    return ok;
  }, [refreshVaultRegistry]);

  const disconnectVault = useCallback(() => {
    setVault(prev => ({ ...prev, vaultConnected: false, vaultName: null, lastSyncTime: null }));
  }, []);

  const syncConversations = useCallback(async () => {
    if (!vault.vaultConnected) return;
    setVault(prev => ({ ...prev, isSyncing: true }));
    // Sync logic would go here
    setVault(prev => ({ ...prev, isSyncing: false, lastSyncTime: Date.now() }));
  }, [vault.vaultConnected]);

  const updateModelMemory = useCallback(async (modelId: string, provider: string, context: string) => {
    const existing = modelMemories.find(m => m.modelId === modelId && m.provider === provider);
    if (existing) {
      setModelMemories(prev => prev.map(m => 
        m.modelId === modelId && m.provider === provider 
          ? { ...m, context, lastUpdated: Date.now() } 
          : m
      ));
    } else {
      setModelMemories(prev => [...prev, { modelId, provider, context, lastUpdated: Date.now() }]);
    }
  }, [modelMemories]);

  const updateUserMemory = useCallback(async (memory: UserMemory) => {
    setUserMemory(memory);
  }, []);

  const refreshVaultState = useCallback(() => {
    // Refresh vault state logic
  }, []);

  const hasFileSystemAccess = useCallback((): boolean => {
    return checkFileSystemAccess();
  }, []);

  const saveApiKeyToVault = useCallback(async (providerId: string, apiKey: string) => {
    if (!apiKey) return;
    // Map provider IDs to VaultEnv keys
    const PROVIDER_TO_ENV_KEY: Record<string, string> = {
      openrouter: 'OPENROUTER_API_KEY',
      openai: 'OPENAI_API_KEY',
      anthropic: 'ANTHROPIC_API_KEY',
      gemini: 'GEMINI_API_KEY',
      grok: 'GROK_API_KEY',
      omniroute: 'OMNIROUTE_API_KEY',
      nvidia: 'NVIDIA_API_KEY',
      tavily: 'VITE_TAVILY_API_KEY',
      brave: 'VITE_BRAVE_API_KEY',
      serper: 'VITE_SERPER_API_KEY',
      searxng: 'VITE_SEARXNG_API_KEY',
      firecrawl: 'FIRECRAWL_API_KEY',
      jina: 'JINA_API_KEY',
      crawl4ai: 'CRAWL4AI_API_KEY',
    };
    const envKey = PROVIDER_TO_ENV_KEY[providerId];
    if (!envKey) return;
    await saveEnvToVault({ [envKey]: apiKey });
  }, []);

  const loadUserMemory = useCallback(async (): Promise<UserMemory | null> => {
    return userMemory;
  }, [userMemory]);

  const loadModelMemories = useCallback(async (): Promise<ModelMemory[]> => {
    return modelMemories;
  }, [modelMemories]);

  return (
    <VaultContext.Provider value={{
      vault,
      vaultRegistry,
      userMemory,
      modelMemories,
      connectVault,
      disconnectVault,
      switchVault,
      refreshVaultRegistry,
      syncConversations,
      updateModelMemory,
      updateUserMemory,
      refreshVaultState,
      hasFileSystemAccess,
      saveApiKeyToVault,
      loadUserMemory,
      loadModelMemories,
    }}>
      {children}
    </VaultContext.Provider>
  );
}

export function useVault() {
  const context = useContext(VaultContext);
  if (!context) throw new Error('useVault must be used within VaultProvider');
  return context;
}