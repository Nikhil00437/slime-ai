import React, { useEffect, useState } from 'react';
import { Minus, Square, Copy, X, Volume2, VolumeX, ShieldCheck, Zap } from 'lucide-react';
import logoUrl from '../assets/logo.jpg';
import { useSettings } from '../store/SettingsContext';
import { slimeAudio } from '../utils/slimeAudio';

import { useVault } from '../store/VaultContext';
import { useConversations } from '../store/ConversationContext';

/**
 * Custom title bar for the frameless Electron window & web status bar.
 *
 * - Drag region for frameless desktop mode.
 * - Dynamic Bio-Vault telemetry status pill.
 * - Interactive Sound FX toggle.
 * - Window controls (min / max-restore / close).
 */
export const TitleBar: React.FC = () => {
  const { settings, setShowSettings } = useSettings();
  const { vault, connectVault } = useVault();
  const { reloadVaultConversations, isVaultSyncing } = useConversations();
  const [isMaximized, setIsMaximized] = useState(false);
  const [isMuted, setIsMuted] = useState(slimeAudio.getMuted());
  const isElectron = typeof window !== 'undefined' && !!window.slime;

  useEffect(() => {
    if (!isElectron) return;
    window.slime!.isWindowMaximized().then(setIsMaximized).catch(() => undefined);
    return window.slime!.onWindowMaximizedChanged(setIsMaximized);
  }, [isElectron]);

  const accent = settings.accentColor || '#22c55e';

  const handleToggleSound = () => {
    const nextMuted = slimeAudio.toggleMute();
    setIsMuted(nextMuted);
  };

  const handleVaultClick = async () => {
    slimeAudio.playPop();
    if (vault.vaultConnected) {
      await reloadVaultConversations();
    } else {
      setShowSettings(true);
    }
  };

  return (
    <div
      className="titlebar titlebar-drag flex items-center h-9 w-full shrink-0 select-none z-50 px-2"
      style={{
        background: 'linear-gradient(180deg, rgba(8,8,8,0.96), rgba(8,8,8,0.88))',
        borderBottom: `1px solid ${accent}22`,
        boxShadow: `0 1px 0 ${accent}0d inset`,
      }}
    >
      {/* Brand / app title */}
      {settings.showTitleBarBrand !== false && (
        <div className="titlebar-no-drag flex items-center gap-2 px-1 min-w-0">
          <img
            src={logoUrl}
            alt="Slime AI"
            className="w-4.5 h-4.5 rounded object-cover shrink-0"
            style={{ boxShadow: `0 0 8px ${accent}33` }}
          />
          <span
            className="text-[11px] font-bold tracking-wide truncate font-display"
            style={{ color: '#e2e8f0' }}
          >
            Slime AI
          </span>

          {/* Cyber Bio-Vault Status Telemetry */}
          <button
            type="button"
            onClick={handleVaultClick}
            className={`hidden sm:flex items-center gap-1.5 ml-2 px-2 py-0.5 rounded-full border text-[10px] font-mono transition-all cursor-pointer ${
              vault.vaultConnected
                ? 'bg-slime-500/10 border-slime-500/30 text-slime-400 hover:bg-slime-500/20'
                : 'bg-dark-900/80 border-dark-800 text-dark-400 hover:text-dark-200'
            }`}
            title={vault.vaultConnected ? `Vault: ${vault.vaultName || 'Connected'} (Click to sync)` : 'Click to connect Obsidian Vault'}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                vault.vaultConnected
                  ? 'bg-slime-400 animate-pulse'
                  : 'bg-dark-500'
              }`}
            />
            <span className="font-semibold truncate max-w-[120px]">
              {isVaultSyncing
                ? 'SYNCING...'
                : vault.vaultConnected
                ? `VAULT: ${vault.vaultName || 'FUSED'}`
                : 'VAULT: LOCAL'}
            </span>
          </button>
        </div>
      )}

      {/* Spacer keeps the drag region wide */}
      <div className="flex-1" />

      {/* Interactive Sound FX Toggle */}
      <div className="titlebar-no-drag flex items-center gap-1 mr-2">
        <button
          type="button"
          onClick={handleToggleSound}
          className={`p-1 rounded-md text-xs transition-all cursor-pointer ${
            isMuted
              ? 'text-dark-500 hover:text-dark-300'
              : 'text-slime-400 hover:text-slime-300 bg-slime-500/10 border border-slime-500/20'
          }`}
          title={isMuted ? 'Unmute Slime SFX' : 'Mute Slime SFX'}
          aria-label={isMuted ? 'Unmute Sound' : 'Mute Sound'}
        >
          {isMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
        </button>
      </div>

      {/* Window controls — only in Electron */}
      {isElectron && (
        <div className="titlebar-no-drag flex items-center h-full">
          <button
            onClick={() => window.slime!.minimizeWindow()}
            className="w-11 h-full flex items-center justify-center text-dark-400 hover:text-white transition-colors cursor-pointer"
            onMouseEnter={(e) => (e.currentTarget.style.background = `${accent}1a`)}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
            title="Minimize"
            aria-label="Minimize window"
          >
            <Minus size={14} />
          </button>
          <button
            onClick={() => window.slime!.toggleMaximizeWindow()}
            className="w-11 h-full flex items-center justify-center text-dark-400 hover:text-white transition-colors cursor-pointer"
            onMouseEnter={(e) => (e.currentTarget.style.background = `${accent}1a`)}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
            title={isMaximized ? 'Restore' : 'Maximize'}
            aria-label={isMaximized ? 'Restore window' : 'Maximize window'}
          >
            {isMaximized ? <Copy size={12} /> : <Square size={12} />}
          </button>
          <button
            onClick={() => window.slime!.closeWindow()}
            className="w-11 h-full flex items-center justify-center text-dark-400 hover:text-white transition-colors cursor-pointer"
            onMouseEnter={(e) => (e.currentTarget.style.background = '#ef4444cc')}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
            title="Close"
            aria-label="Close window"
          >
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
};

export default TitleBar;