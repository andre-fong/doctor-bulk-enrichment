import { Bug, Globe, Settings, Stethoscope } from 'lucide-react';
import { motion } from 'motion/react';

interface AppHeaderProps {
  siteProfile: string;
  rightAction?: 'settings' | 'debug' | 'none';
  debugMode?: boolean;
  onOpenSettings?: () => void;
  onToggleDebug?: () => void;
}

export function AppHeader({
  siteProfile,
  rightAction = 'none',
  debugMode = false,
  onOpenSettings,
  onToggleDebug,
}: AppHeaderProps) {
  return (
    <header className="flex items-center gap-gutter-md">
      <motion.div
        whileHover={{ rotate: [-2, 4, 0], scale: 1.04 }}
        transition={{ duration: 0.35, ease: 'easeOut' }}
        className="w-10 h-10 rounded-md bg-gradient-to-br from-light-primary via-[#0B7763] to-light-primary-container text-light-on-primary-container flex items-center justify-center shrink-0 shadow-[0_6px_14px_-4px_rgba(7,100,83,0.4)]"
        aria-hidden="true"
      >
        <Stethoscope className="w-[21px] h-[21px]" strokeWidth={2.1} />
      </motion.div>

      <div className="flex-1 min-w-0">
        <h1 className="font-headline text-title-lg text-light-on-surface leading-tight tracking-[-0.01em] truncate">
          Medical Directory Extractor
        </h1>
        <div className="flex items-center gap-gutter-xs mt-0.5 text-light-on-surface-variant">
          <Globe className="w-[14px] h-[14px] text-accent-blue shrink-0" aria-hidden="true" />
          <span className="font-mono text-mono-sm truncate" data-testid="active-host">
            {siteProfile}
          </span>
        </div>
      </div>

      {rightAction === 'settings' && (
        <motion.button
          id="btn-open-settings"
          data-testid="open-settings-btn"
          type="button"
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.94 }}
          onClick={onOpenSettings}
          aria-label="Settings"
          className="inline-flex items-center justify-center w-9 h-9 rounded-md bg-light-surface-container-lowest/90 border border-light-outline-variant text-light-on-surface-variant hover:border-light-primary/60 hover:text-light-primary hover:bg-light-surface-container-lowest transition-colors duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary shrink-0 cursor-pointer shadow-xs"
        >
          <Settings className="w-[18px] h-[18px]" aria-hidden="true" />
        </motion.button>
      )}

      {rightAction === 'debug' && (
        <motion.button
          id="btn-toggle-debug"
          data-testid="toggle-debug-btn"
          type="button"
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.94 }}
          onClick={onToggleDebug}
          aria-label="Toggle Debug Mode"
          aria-pressed={debugMode}
          className={`inline-flex items-center justify-center w-9 h-9 rounded-md border transition-colors duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary shrink-0 cursor-pointer shadow-xs ${
            debugMode
              ? 'bg-accent-blue-soft text-accent-blue border-accent-blue/60'
              : 'bg-light-surface-container-lowest/90 border-light-outline-variant text-light-on-surface-variant hover:border-light-primary/60 hover:text-light-primary'
          }`}
        >
          <Bug className="w-[18px] h-[18px]" aria-hidden="true" />
        </motion.button>
      )}
    </header>
  );
}
