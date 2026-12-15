import { useState } from 'react';
import {
  ChevronRight,
  Eye,
  EyeOff,
  ListChecks,
  MousePointerClick,
  Play,
  RefreshCw,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { JobConfig, PageDetectionSummary } from '../../../lib/types/job';
import type { PickerMode } from '../../../lib/types/messages';
import type { SiteProfile } from '../../../lib/types/profile';
import { AppHeader } from './AppHeader';

interface SetupViewProps {
  siteProfile: string;
  hostname: string;
  summary: PageDetectionSummary | null;
  scanning: boolean;
  isHighlighted: boolean;
  disabled: boolean;
  permissionWarning: boolean;
  config: JobConfig;
  matchedProfile?: SiteProfile;
  existingSavedCount: number;
  onOpenSettings: () => void;
  onScan: () => void;
  onToggleHighlight: () => void;
  onStartPicker: (mode: PickerMode) => void;
  onConfigChange: (next: JobConfig) => void;
  onRequestHostAccess: () => void;
  onStart: () => void;
  onViewCompleted?: () => void;
  onOpenBugReport: () => void;
}

const CONTAINER_LABELS: Record<PageDetectionSummary['containerType'], string> = {
  table: '<table>',
  list: '<ul>/<ol>',
  dl: '<dl>',
  cards: '<cards>',
  aria: 'ARIA grid/list',
  profile: 'Site Profile',
  none: 'none',
};

const SPRING_TRANSITION = {
  type: 'spring' as const,
  stiffness: 230,
  damping: 24,
  mass: 0.85,
};

export function SetupView({
  siteProfile,
  hostname,
  summary,
  scanning,
  isHighlighted,
  disabled,
  permissionWarning,
  config,
  matchedProfile,
  existingSavedCount,
  onOpenSettings,
  onScan,
  onToggleHighlight,
  onStartPicker,
  onConfigChange,
  onRequestHostAccess,
  onStart,
  onViewCompleted,
  onOpenBugReport,
}: SetupViewProps) {
  const [scanSpinKey, setScanSpinKey] = useState(0);
  const [isStartHovered, setIsStartHovered] = useState(false);

  const itemCount = summary?.itemCount ?? 0;
  const containerLabel = summary ? CONTAINER_LABELS[summary.containerType] : 'scanning...';
  const canStart = !disabled && itemCount > 0;
  const overrideCount = Object.values(matchedProfile?.fieldOverrides ?? {}).filter(Boolean).length;

  const handleScanClick = () => {
    setScanSpinKey((prev) => prev + 1);
    onScan();
  };

  return (
    <div className="flex-1 flex flex-col justify-between gap-gutter-lg">
      <AppHeader
        siteProfile={siteProfile}
        rightAction="settings"
        onOpenSettings={onOpenSettings}
      />

      <motion.main
        id="setup-view"
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: [0.2, 0, 0, 1] }}
        className="flex-1 flex flex-col gap-gutter-lg"
      >
        {permissionWarning && (
          <div className="rounded-lg border border-warning/35 bg-warning-container p-gutter-md text-body-sm text-on-warning-container flex flex-col gap-gutter-sm">
            <p className="text-pretty">
              Unable to inspect the active tab. On Firefox MV3, ensure site access is granted or
              reload the page.
            </p>
            <button
              type="button"
              onClick={onRequestHostAccess}
              className="self-start rounded-sm bg-warning px-gutter-md py-1.5 font-label text-label-sm text-on-warning cursor-pointer"
            >
              Grant Site Access
            </button>
          </div>
        )}

        {/* Page Detection & Utility Controls */}
        <section
          aria-label="Page detection"
          className="rounded-lg bg-light-surface-container-lowest/95 border border-light-outline-variant/80 p-gutter-lg flex flex-col gap-gutter-md shadow-[0_6px_20px_-10px_rgba(7,100,83,0.12)]"
        >
          <div className="flex items-start justify-between gap-gutter-sm">
            <div className="flex items-start gap-gutter-sm min-w-0">
              <span
                className={`w-2 h-2 rounded-full shrink-0 mt-1.5 transition-colors ${
                  isHighlighted
                    ? 'bg-accent-blue'
                    : itemCount > 0
                      ? 'bg-light-primary'
                      : 'bg-light-outline'
                }`}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p
                  className="font-body text-body-md text-light-on-surface"
                  data-testid="detection-badge"
                >
                  {summary === null ? (
                    'Scanning active tab...'
                  ) : itemCount > 0 ? (
                    <>
                      <span id="detected-count" className="font-title text-title-md tabular-nums">
                        {itemCount}
                      </span>
                      <span>
                        {' '}
                        {itemCount === 1 ? 'doctor' : 'doctors'} found in {containerLabel}
                      </span>
                    </>
                  ) : (
                    'No doctors detected on page'
                  )}
                </p>
                {summary !== null && itemCount > 0 && (
                  <p className="font-body text-body-sm text-light-on-surface-variant truncate mt-0.5">
                    {summary.matchedProfileName ? `${summary.matchedProfileName} · ` : ''}
                    {summary.hasNext
                      ? summary.detectedTotalPages
                        ? `Pagination: ${summary.nextLabel || 'Next'} · ${summary.detectedTotalPages} pages`
                        : `Pagination: ${summary.nextLabel || 'Next'}`
                      : 'Single page (no Next control)'}
                  </p>
                )}
              </div>
            </div>
            <span
              role="status"
              className={`inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full shrink-0 transition-colors ${
                isHighlighted
                  ? 'bg-accent-blue-soft text-accent-blue-ink'
                  : itemCount > 0
                    ? 'bg-light-secondary-container text-light-on-secondary-container'
                    : 'bg-light-surface-container text-light-on-surface-variant'
              }`}
            >
              <span className="font-label text-label-md">
                {scanning
                  ? 'Scanning...'
                  : isHighlighted
                    ? 'Highlighted'
                    : itemCount > 0
                      ? 'Ready'
                      : 'No list'}
              </span>
            </span>
          </div>

          <div className="grid grid-cols-2 gap-gutter-sm">
            <motion.button
              id="btn-scan"
              data-testid="scan-btn"
              type="button"
              disabled={scanning || disabled}
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.97 }}
              onClick={handleScanClick}
              className="inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-gutter-sm rounded-md bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface font-label text-label-md hover:border-light-primary/60 hover:bg-light-surface-container-low disabled:opacity-50 transition-colors duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer"
            >
              <RefreshCw
                key={scanSpinKey}
                id="scan-icon"
                className={`w-[16px] h-[16px] text-light-primary ${
                  scanning ? 'animate-spin' : scanSpinKey > 0 ? 'animate-spin-once' : ''
                }`}
                aria-hidden="true"
              />
              <span>Scan</span>
            </motion.button>

            <motion.button
              id="btn-highlight"
              data-testid="toggle-highlight-btn"
              type="button"
              disabled={disabled || itemCount === 0}
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.97 }}
              onClick={onToggleHighlight}
              aria-pressed={isHighlighted}
              className={`inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-gutter-sm rounded-md border font-label text-label-md disabled:opacity-50 transition-colors duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-blue cursor-pointer ${
                isHighlighted
                  ? 'bg-accent-blue-soft border-accent-blue text-accent-blue-ink'
                  : 'bg-light-surface-container-lowest border-light-outline-variant text-light-on-surface hover:border-accent-blue/60 hover:bg-accent-blue-soft/45'
              }`}
            >
              {isHighlighted ? (
                <EyeOff className="w-[16px] h-[16px] text-accent-blue" aria-hidden="true" />
              ) : (
                <Eye className="w-[16px] h-[16px] text-accent-blue" aria-hidden="true" />
              )}
              <span>{isHighlighted ? 'Hide' : 'Highlight'}</span>
            </motion.button>
          </div>

          <AnimatePresence initial={false}>
            {isHighlighted && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
                className="overflow-hidden"
              >
                <div className="rounded-md bg-accent-blue-soft/75 border border-accent-blue/30 px-gutter-md py-gutter-xs flex items-center justify-between gap-gutter-sm">
                  <span className="font-body text-body-sm text-accent-blue-ink truncate">
                    Outlined {itemCount} doctor cards on {hostname || siteProfile}
                  </span>
                  <span className="font-mono text-mono-sm text-accent-blue shrink-0">
                    {matchedProfile?.itemSelector ? matchedProfile.itemSelector : containerLabel}
                  </span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {existingSavedCount > 0 && onViewCompleted && (
            <div className="pt-gutter-xs border-t border-light-outline-variant/60 flex items-center justify-between gap-gutter-sm">
              <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
                {existingSavedCount} {existingSavedCount === 1 ? 'doctor' : 'doctors'} already saved
                in session
              </span>
              <button
                type="button"
                data-testid="export-now-link"
                onClick={onViewCompleted}
                className="font-label text-label-md text-accent-blue hover:underline cursor-pointer shrink-0"
              >
                Export now
              </button>
            </div>
          )}
        </section>

        {/* Step-by-Step In-Page Visual Picker Triggers */}
        <section aria-label="Page mapping" className="flex flex-col gap-gutter-sm">
          <h2 className="font-label text-label-md text-light-on-surface-variant px-gutter-xs">
            1. Choose what to collect
          </h2>

          <motion.button
            id="btn-pick-list"
            data-testid="pick-list-btn"
            type="button"
            disabled={disabled}
            aria-label="Select Doctor List: Pick 1st and 2nd result, profile link, and Next"
            whileHover={{ y: -1.5, scale: 1.005 }}
            whileTap={{ scale: 0.985 }}
            onClick={() => onStartPicker('list')}
            className="group w-full text-left rounded-lg bg-light-surface-container-lowest/95 border border-light-outline-variant/80 p-gutter-md flex items-center gap-gutter-md hover:border-light-primary hover:shadow-[0_8px_18px_-10px_rgba(7,100,83,0.22)] disabled:opacity-50 transition-all duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer"
          >
            <span
              className="w-10 h-10 rounded-md bg-light-secondary-container text-light-primary flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform duration-state-change"
              aria-hidden="true"
            >
              <MousePointerClick className="w-[20px] h-[20px]" />
            </span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-gutter-xs">
                <p className="font-title text-title-md text-light-on-surface">
                  Select Doctor List
                </p>
                {matchedProfile?.itemSelector && (
                  <span className="font-label text-label-sm text-light-primary shrink-0">
                    Matched
                  </span>
                )}
              </div>
              <p className="font-body text-body-sm text-light-on-surface-variant text-pretty">
                Pick 1st &amp; 2nd result, profile link, and Next
              </p>
            </div>
            <ChevronRight
              className="w-[18px] h-[18px] text-light-on-surface-variant group-hover:text-light-primary group-hover:translate-x-0.5 transition-all shrink-0"
              aria-hidden="true"
            />
          </motion.button>

          <motion.button
            id="btn-pick-fields"
            data-testid="pick-detail-btn"
            type="button"
            disabled={disabled}
            aria-label="Select Profile Fields: Pick info to save on a doctor's profile page"
            whileHover={{ y: -1.5, scale: 1.005 }}
            whileTap={{ scale: 0.985 }}
            onClick={() => onStartPicker('detail')}
            className="group w-full text-left rounded-lg bg-light-surface-container-lowest/95 border border-light-outline-variant/80 p-gutter-md flex items-center gap-gutter-md hover:border-accent-blue hover:shadow-[0_8px_18px_-10px_rgba(29,111,226,0.24)] disabled:opacity-50 transition-all duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-blue cursor-pointer"
          >
            <span
              className="w-10 h-10 rounded-md bg-accent-blue-soft text-accent-blue flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform duration-state-change"
              aria-hidden="true"
            >
              <ListChecks className="w-[20px] h-[20px]" />
            </span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-gutter-xs">
                <p className="font-title text-title-md text-light-on-surface">
                  Select Profile Fields
                </p>
                <span className="font-label text-label-sm text-accent-blue shrink-0 tabular-nums">
                  {overrideCount > 0 ? `${overrideCount} custom` : 'Auto-detect'}
                </span>
              </div>
              <p className="font-body text-body-sm text-light-on-surface-variant text-pretty">
                Pick info to save on a doctor&apos;s profile page
              </p>
            </div>
            <ChevronRight
              className="w-[18px] h-[18px] text-light-on-surface-variant group-hover:text-accent-blue group-hover:translate-x-0.5 transition-all shrink-0"
              aria-hidden="true"
            />
          </motion.button>
        </section>

        {/* Max Pages & All Pages */}
        <section aria-label="Page limit" className="flex flex-col gap-gutter-sm">
          <h2 className="font-label text-label-md text-light-on-surface-variant px-gutter-xs">
            2. How many pages
          </h2>

          <article className="rounded-lg bg-light-surface-container-lowest/95 border border-light-outline-variant/80 p-gutter-lg flex items-center justify-between gap-gutter-md">
            <label className="flex items-center gap-gutter-sm" htmlFor="max-pages-input">
              <span className="font-label text-label-md text-light-on-surface">Max pages</span>
              <input
                id="max-pages-input"
                data-testid="max-pages-input"
                type="number"
                min={1}
                max={999}
                disabled={config.allPages}
                value={config.allPages ? config.allPagesCap : config.maxPages}
                onChange={(e) => {
                  const parsed = parseInt(e.target.value, 10);
                  if (!Number.isNaN(parsed)) {
                    const clamped = Math.max(1, Math.min(999, parsed));
                    onConfigChange(
                      config.allPages
                        ? { ...config, allPagesCap: clamped }
                        : { ...config, maxPages: clamped }
                    );
                  }
                }}
                className={`w-20 rounded-md border border-light-outline-variant bg-light-surface-container-low px-gutter-md py-gutter-xs font-body text-body-md text-light-on-surface tabular-nums text-center focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none transition-opacity duration-state-change ${
                  config.allPages ? 'opacity-40 cursor-not-allowed' : ''
                }`}
              />
            </label>

            <label className="inline-flex items-center gap-gutter-sm cursor-pointer select-none">
              <input
                id="all-pages-checkbox"
                data-testid="all-pages-checkbox"
                type="checkbox"
                checked={config.allPages}
                onChange={(e) => onConfigChange({ ...config, allPages: e.target.checked })}
                className="w-4 h-4 rounded-sm border-light-outline text-light-primary focus:ring-light-primary accent-[#076453]"
              />
              <span className="font-body text-body-md text-light-on-surface">All pages</span>
            </label>
          </article>
        </section>
      </motion.main>

      {/* Primary Action Footer: AI Rainbow Hover Outline + Shared Layout Morph into Blob */}
      <footer id="setup-footer" className="pt-gutter-sm flex flex-col items-center gap-gutter-sm">
        <motion.div
          layoutId="extractor-core-blob"
          transition={SPRING_TRANSITION}
          style={{ borderRadius: 9999 }}
          data-disabled={canStart ? 'false' : 'true'}
          data-hovered={isStartHovered && canStart ? 'true' : 'false'}
          onMouseEnter={() => canStart && setIsStartHovered(true)}
          onMouseLeave={() => setIsStartHovered(false)}
          className={`rainbow-border-ring w-full ${
            canStart ? 'shadow-[0_12px_26px_-10px_rgba(7,100,83,0.48)]' : 'shadow-none'
          }`}
        >
          <div
            className={`relative w-full overflow-hidden rounded-full p-[3px] ${
              canStart ? 'bg-light-primary' : 'bg-light-primary/50'
            }`}
          >
            {/* Rotating AI-style rainbow outline revealed on hover / focus */}
            {canStart && <span className="rainbow-spinner" aria-hidden="true" />}

            <motion.button
              id="btn-start"
              data-testid="start-btn"
              type="button"
              disabled={!canStart}
              whileTap={canStart ? { scale: 0.985 } : undefined}
              onClick={onStart}
              className="relative z-10 w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-xl py-[11px] rounded-full bg-gradient-to-r from-[#065A4B] via-[#076453] to-[#0B7763] text-light-on-primary font-label text-label-lg enabled:hover:from-[#076453] enabled:hover:via-[#0A7763] enabled:hover:to-[#0F8871] disabled:opacity-50 disabled:cursor-not-allowed transition-colors duration-200 focus-visible:outline-none cursor-pointer"
            >
              <Play className="w-[18px] h-[18px] fill-current" aria-hidden="true" />
              <span>Start</span>
            </motion.button>
          </div>
        </motion.div>

        <button
          type="button"
          data-testid="report-bug-link"
          onClick={onOpenBugReport}
          className="font-label text-label-sm text-light-outline hover:text-light-primary hover:underline transition-colors cursor-pointer py-0.5"
        >
          Report a bug
        </button>
      </footer>
    </div>
  );
}
