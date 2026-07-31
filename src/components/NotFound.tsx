import React from 'react';
import { Home, Compass, ArrowLeft, Bot, Sparkles, Terminal } from 'lucide-react';

interface NotFoundProps {
  onGoHome?: () => void;
  onNavigate?: (tab: 'chat' | 'scraper' | 'memory' | 'settings') => void;
}

export const NotFound: React.FC<NotFoundProps> = ({ onGoHome, onNavigate }) => {
  const handleHome = () => {
    if (onGoHome) {
      onGoHome();
    } else if (onNavigate) {
      onNavigate('chat');
    }
  };

  return (
    <div className="flex flex-col items-center justify-center min-h-[calc(100vh-4rem)] p-6 text-center select-none relative overflow-hidden">
      {/* Background Glow Orbs */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-slime-500/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-80 h-80 bg-teal-500/10 rounded-full blur-3xl pointer-events-none" />

      {/* Main 404 Styled Heading */}
      <div className="relative z-10 flex flex-col items-center">
        <h1 className="text-[clamp(5rem,18vw,12rem)] font-black leading-none bg-gradient-to-r from-slime-400 via-teal-400 to-purple-500 bg-clip-text text-transparent drop-shadow-[0_0_35px_rgba(26,243,126,0.3)]">
          404
        </h1>

        <div className="mt-4 flex items-center gap-2 px-3 py-1 rounded-full bg-slime-950/40 border border-slime-500/30 text-slime-400 text-xs font-mono tracking-widest uppercase shadow-[0_0_15px_rgba(26,243,126,0.1)]">
          <Terminal size={14} className="animate-pulse" />
          <span>Signal Lost • Node Disconnected</span>
        </div>
      </div>

      {/* Text Info */}
      <div className="relative z-10 max-w-md mt-6 space-y-3">
        <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
          Page Not Found
        </h2>
        <p className="text-sm text-dark-400 leading-relaxed">
          The quantum node or prompt trajectory you requested does not exist or has been shifted in hyperspace.
        </p>
      </div>

      {/* Navigation Actions */}
      <div className="relative z-10 flex flex-wrap items-center justify-center gap-3 mt-8">
        <button
          onClick={handleHome}
          className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-slime-400 to-teal-400 text-dark-950 font-semibold text-sm hover:brightness-110 active:scale-95 transition-all shadow-[0_0_20px_rgba(26,243,126,0.25)] cursor-pointer"
        >
          <Home size={16} />
          <span>Return to Chat</span>
        </button>

        {onNavigate && (
          <>
            <button
              onClick={() => onNavigate('scraper')}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-dark-800/80 hover:bg-dark-700/80 text-dark-200 border border-dark-700/50 text-sm font-medium transition-all active:scale-95 cursor-pointer"
            >
              <Compass size={16} className="text-teal-400" />
              <span>Web Scraper</span>
            </button>

            <button
              onClick={() => onNavigate('memory')}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-dark-800/80 hover:bg-dark-700/80 text-dark-200 border border-dark-700/50 text-sm font-medium transition-all active:scale-95 cursor-pointer"
            >
              <Sparkles size={16} className="text-purple-400" />
              <span>Memory</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
};

export default NotFound;
